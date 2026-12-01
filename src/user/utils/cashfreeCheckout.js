const paidStatuses = new Set(['paid', 'successful', 'captured'])
const failedStatuses = new Set(['failed', 'cancelled', 'user_dropped', 'expired'])
const refundedStatuses = new Set(['refunded'])
const partiallyRefundedStatuses = new Set(['partially refunded'])
const refundPendingStatuses = new Set(['refund pending', 'refund processing'])
const refundActionStatuses = new Set(['refund action required', 'refund failed'])

function withTimeout(operation, timeoutMs, message) {
  let timer
  return Promise.race([
    Promise.resolve().then(operation),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), timeoutMs)
    }),
  ]).finally(() => clearTimeout(timer))
}

export function getCashfreePaymentOutcome(order = {}) {
  const paymentStatus = String(order.paymentStatus || 'pending').trim().toLowerCase()
  const orderStatus = String(order.status || '').trim().toLowerCase()

  if (refundActionStatuses.has(paymentStatus)) return 'refund_action_required'
  if (refundPendingStatuses.has(paymentStatus)) return 'refund_pending'
  if (refundedStatuses.has(paymentStatus)) return 'refunded'
  if (partiallyRefundedStatuses.has(paymentStatus)) return 'partially_refunded'
  if (paidStatuses.has(paymentStatus)) {
    return orderStatus === 'cancelled' || order.inventoryState === 'released'
      ? 'refund_pending'
      : 'paid'
  }
  if (failedStatuses.has(paymentStatus)) return 'failed'
  return 'pending'
}

export async function recoverPendingCashfreePayments({
  orders = [],
  verifyPayment,
  attemptedKeys = new Set(),
  limit = 10,
}) {
  const candidates = orders.filter((order) =>
    order?.id &&
    order.paymentMethod === 'Cashfree' &&
    order.cashfreeOrderId &&
    String(order.paymentStatus || '').trim().toLowerCase() === 'pending' &&
    String(order.status || '').trim().toLowerCase() === 'pending'
  ).slice(0, limit)
  const recovered = []
  for (const order of candidates) {
    const attemptKey = [
      order.id,
      order.cashfreeOrderId,
      order.paymentStatus,
      order.updatedAt || order.paymentExpiresAt || '',
    ].join(':')
    if (attemptedKeys.has(attemptKey)) continue
    attemptedKeys.add(attemptKey)
    try {
      const result = await verifyPayment(order.id)
      if (result?.order) recovered.push(result.order)
    } catch {
      // Recovery is best-effort. The scheduled backend reconciliation and the
      // explicit status action remain available when the network is offline.
    }
  }
  return recovered
}

export async function runCashfreeCheckout({
  order,
  createOrder,
  openCheckout,
  verifyPayment,
  onOrderCreated,
  orderCreationTimeoutMs = 30000,
  verificationTimeoutMs = 30000,
}) {
  const created = await withTimeout(
    () => createOrder(order),
    orderCreationTimeoutMs,
    'Order creation timed out. Retry using the same checkout; it will not create a duplicate order.',
  )
  const savedOrder = created?.order || created
  if (!savedOrder?.id) throw new Error('The pending Cashfree order could not be recovered.')
  await onOrderCreated?.(savedOrder)

  let checkoutError = null
  let checkoutClosed = false
  if (created?.paymentSessionId) {
    try {
      await openCheckout(created.paymentSessionId)
      checkoutClosed = true
    } catch (error) {
      // A checkout close or lost browser response is ambiguous; always ask the
      // authenticated server to reconcile the provider state before deciding.
      checkoutError = error
      checkoutClosed = true
    }
  } else {
    checkoutError = new Error('Cashfree did not return a payment session.')
  }

  let verificationError = null
  let verification = null
  try {
    verification = await withTimeout(
      () => verifyPayment(savedOrder.id, { abandon: checkoutClosed }),
      verificationTimeoutMs,
      'Payment status check timed out. Your payment is not confirmed yet; check again shortly.',
    )
  } catch (error) {
    verificationError = error
  }

  const reconciledOrder = {
    ...savedOrder,
    ...(verification?.order || {}),
  }
  return {
    order: reconciledOrder,
    outcome: getCashfreePaymentOutcome(reconciledOrder),
    checkoutError,
    verificationError,
  }
}
