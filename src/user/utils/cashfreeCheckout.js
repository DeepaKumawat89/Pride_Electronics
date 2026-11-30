const paidStatuses = new Set(['paid', 'successful', 'captured'])
const failedStatuses = new Set(['failed', 'cancelled', 'user_dropped'])
const refundedStatuses = new Set(['refunded'])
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
  if (paidStatuses.has(paymentStatus)) {
    return orderStatus === 'cancelled' || order.inventoryState === 'released'
      ? 'refund_pending'
      : 'paid'
  }
  if (failedStatuses.has(paymentStatus)) return 'failed'
  return 'pending'
}

export async function runCashfreeCheckout({
  order,
  createOrder,
  openCheckout,
  verifyPayment,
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

  let checkoutError = null
  if (created?.paymentSessionId) {
    try {
      await openCheckout(created.paymentSessionId)
    } catch (error) {
      // A checkout close or lost browser response is ambiguous; always ask the
      // authenticated server to reconcile the provider state before deciding.
      checkoutError = error
    }
  } else {
    checkoutError = new Error('Cashfree did not return a payment session.')
  }

  let verificationError = null
  let verification = null
  try {
    verification = await withTimeout(
      () => verifyPayment(savedOrder.id),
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
