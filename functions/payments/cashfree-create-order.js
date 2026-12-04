const { createHash } = require('node:crypto')
const { HttpsError } = require('firebase-functions/v2/https')
const { db } = require('../shared/core')
const {
  cashfreeClientId,
  cashfreeClientSecret,
  cashfreeWebhookUrl,
} = require('./cashfree-secrets')
const {
  CASHFREE_API,
  CASHFREE_API_VERSION,
  CASHFREE_PROVIDER_TTL_MS,
  getCashfreePayments,
} = require('./cashfree-api')
const { reconcileVerifiedCashfreePayment } = require('./cashfree-settlement')
const { resolveAbandonedCashfreeOrder } = require('./cashfree-abandonment')
const CASHFREE_RETURN_URL = 'https://pridecircuit.in/order-success?order_id={order_id}'
const CASHFREE_IDEMPOTENCY_VERSION = 'provider-expiry-v3'
const retryablePaymentStatuses = new Set(['FAILED', 'USER_DROPPED', 'CANCELLED'])
const boundedDiagnosticValue = (value, maxLength = 160) =>
  String(value || '').slice(0, maxLength)

const checkoutError = (code, message, details) => new HttpsError(code, message, details)

async function resolvePaymentSafely({ orderReference, order, uid, expired = false }) {
  try {
    return await resolveAbandonedCashfreeOrder({
      orderReference,
      order,
      expectedUserId: uid,
      terminateActive: true,
      expired,
    })
  } catch (error) {
    console.error('Cashfree order could not be closed safely', {
      orderId: orderReference.id,
      reason: boundedDiagnosticValue(error?.message),
    })
    throw checkoutError(
      'unavailable',
      'The payment could not be verified safely. Check its status before trying again.',
      { paymentState: 'unknown' },
    )
  }
}

function cashfreePaymentsAllowRetry(payments) {
  return Array.isArray(payments) && payments.every((payment) =>
    retryablePaymentStatuses.has(String(payment.payment_status || '').toUpperCase()),
  )
}

const cashfreeIdsFor = (orderId) => {
  const hex = createHash('sha256').update(orderId).digest('hex')
  const idempotencyHex = createHash('sha256')
    .update(`${orderId}:${CASHFREE_IDEMPOTENCY_VERSION}`)
    .digest('hex')
  return {
    orderId: `pc_${hex.slice(0, 32)}`,
    idempotencyKey: `${idempotencyHex.slice(0, 8)}-${idempotencyHex.slice(8, 12)}-4${idempotencyHex.slice(13, 16)}-a${idempotencyHex.slice(17, 20)}-${idempotencyHex.slice(20, 32)}`,
    idempotencyVersion: CASHFREE_IDEMPOTENCY_VERSION,
  }
}

async function createCashfreePaymentOrder({ order, uid, authUser }) {
  if (order.paymentMethod !== 'Cashfree' || order.status !== 'Pending') {
    throw checkoutError('failed-precondition', 'This Cashfree order is no longer available for payment.')
  }
  const orderReference = db.doc(`orders/${order.id}`)
  const {
    orderId: cashfreeOrderId,
    idempotencyKey,
    idempotencyVersion,
  } = cashfreeIdsFor(order.id)

  const userDocument = await db.doc(`users/${uid}`).get()
  const phone = String(order.shippingAddress?.phone || userDocument.data()?.phone || '')
    .replace(/\D/g, '')
    .slice(-10)
  if (!/^[6-9]\d{9}$/.test(phone)) {
    throw checkoutError('invalid-argument', 'Add a valid 10-digit phone number to your account before paying online.')
  }

  const amountPaise = Number(order.totalPaise)
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw checkoutError('failed-precondition', 'The verified order amount is invalid.')
  }
  let notifyUrl
  try {
    notifyUrl = new URL(cashfreeWebhookUrl.value())
    if (notifyUrl.protocol !== 'https:' || !notifyUrl.hostname) throw new Error('Invalid URL')
  } catch {
    throw checkoutError('failed-precondition', 'Cashfree webhook URL is not configured. Online payments are unavailable.')
  }

  const savedExpiry = Date.parse(order.paymentExpiresAt || '')
  if (!Number.isFinite(savedExpiry)) {
    throw checkoutError('failed-precondition', 'This Cashfree order has an invalid payment expiry.')
  }
  if (savedExpiry <= Date.now()) {
    const resolution = await resolvePaymentSafely({
      orderReference,
      order,
      uid,
      expired: true,
    })
    return { order: resolution.order || { ...order, id: orderReference.id } }
  }
  const providerReservation = await db.runTransaction(async (transaction) => {
    const currentOrder = await transaction.get(orderReference)
    if (!currentOrder.exists || currentOrder.data().status !== 'Pending' ||
        currentOrder.data().paymentMethod !== 'Cashfree') {
      throw checkoutError('failed-precondition', 'This order is no longer available for payment.')
    }
    const current = currentOrder.data()
    const applicationExpiry = Date.parse(current.paymentExpiresAt || '')
    if (!Number.isFinite(applicationExpiry)) {
      throw checkoutError('failed-precondition', 'This Cashfree order has an invalid payment expiry.')
    }
    if (applicationExpiry <= Date.now()) {
      return { expiredOrder: { ...current, id: currentOrder.id } }
    }

    const currentProviderOrderId = current.cashfreeOrderId
    if (currentProviderOrderId && currentProviderOrderId !== cashfreeOrderId) {
      throw checkoutError('failed-precondition', 'This order has a different Cashfree payment attempt.')
    }
    if (
      currentProviderOrderId &&
      (
        current.cashfreeIdempotencyVersion !== idempotencyVersion ||
        current.cashfreeIdempotencyKey !== idempotencyKey
      )
    ) {
      return { incompatibleOrder: { ...current, id: currentOrder.id } }
    }
    const savedProviderExpiry = Date.parse(current.cashfreeOrderExpiresAt || '')
    if (currentProviderOrderId && !Number.isFinite(savedProviderExpiry)) {
      return { incompatibleOrder: { ...current, id: currentOrder.id } }
    }
    const requestedProviderExpiry = currentProviderOrderId
      ? savedProviderExpiry
      : Date.now() + CASHFREE_PROVIDER_TTL_MS
    if (requestedProviderExpiry <= applicationExpiry) {
      throw checkoutError('failed-precondition', 'The Cashfree provider expiry is invalid.')
    }

    transaction.update(orderReference, {
      cashfreeOrderId,
      cashfreeOrderExpiresAt: new Date(requestedProviderExpiry).toISOString(),
      cashfreeIdempotencyKey: idempotencyKey,
      cashfreeIdempotencyVersion: idempotencyVersion,
      updatedAt: new Date().toISOString(),
    })

    return {
      applicationExpiry,
      existingProviderOrderId: currentProviderOrderId || '',
      requestedProviderExpiry,
    }
  })

  if (providerReservation.expiredOrder) {
    const resolution = await resolvePaymentSafely({
      orderReference,
      order: providerReservation.expiredOrder,
      uid,
      expired: true,
    })
    return { order: resolution.order || providerReservation.expiredOrder }
  }

  if (providerReservation.incompatibleOrder) {
    const legacyExpiry = Date.parse(providerReservation.incompatibleOrder.paymentExpiresAt || '')
    const resolution = await resolvePaymentSafely({
      orderReference,
      order: providerReservation.incompatibleOrder,
      uid,
      expired: Number.isFinite(legacyExpiry) && legacyExpiry <= Date.now(),
    })
    return { order: resolution.order || providerReservation.incompatibleOrder }
  }

  const {
    applicationExpiry,
    existingProviderOrderId,
    requestedProviderExpiry,
  } = providerReservation

  if (existingProviderOrderId) {
    let existingPayments
    try {
      existingPayments = await getCashfreePayments(existingProviderOrderId, {
        cashfreeClientId,
        cashfreeClientSecret,
      })
    } catch (error) {
      console.error('Existing Cashfree payment attempt could not be verified', {
        orderId: order.id,
        reason: boundedDiagnosticValue(error?.message),
      })
      throw checkoutError(
        'unavailable',
        'Cashfree could not verify the previous payment attempt. Check its status before trying again.',
      )
    }
    const successfulPayments = existingPayments.filter(
      (payment) => String(payment.payment_status || '').toUpperCase() === 'SUCCESS',
    )
    for (const payment of successfulPayments) {
      await reconcileVerifiedCashfreePayment({
        orderReference,
        providerOrderId: existingProviderOrderId,
        payment,
      })
    }
    if (successfulPayments.length) {
      throw checkoutError('failed-precondition', 'Cashfree confirms a successful payment. Check its status; do not start another attempt.')
    }
    if (!cashfreePaymentsAllowRetry(existingPayments)) {
      throw checkoutError('failed-precondition', 'Cashfree is still resolving the previous attempt. Check payment status before retrying.')
    }
  }

  if (applicationExpiry <= Date.now()) {
    const latestOrder = await orderReference.get()
    const resolution = await resolvePaymentSafely({
      orderReference,
      order: { ...latestOrder.data(), id: latestOrder.id },
      uid,
      expired: true,
    })
    return { order: resolution.order || { ...latestOrder.data(), id: latestOrder.id } }
  }

  const orderExpiryTime = new Date(requestedProviderExpiry).toISOString()
  let response
  try {
    response = await fetch(`${CASHFREE_API}/orders`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': cashfreeClientId.value(),
        'x-client-secret': cashfreeClientSecret.value(),
        'x-idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({
        order_id: cashfreeOrderId,
        order_amount: amountPaise / 100,
        order_currency: 'INR',
        order_expiry_time: orderExpiryTime,
        customer_details: {
          customer_id: uid,
          customer_name: String(authUser.displayName || order.customer || 'Pride customer').slice(0, 100),
          customer_email: String(authUser.email || order.email || '').toLowerCase(),
          customer_phone: phone,
        },
        order_note: `Pride Circuit ${order.orderNumber}`.slice(0, 250),
        order_meta: {
          return_url: CASHFREE_RETURN_URL,
          notify_url: notifyUrl.toString(),
        },
      }),
    })
  } catch (error) {
    console.error('Cashfree order creation request failed', {
      orderId: order.id,
      reason: boundedDiagnosticValue(error?.message),
    })
    throw checkoutError(
      'unavailable',
      'Cashfree could not be reached. Your order is saved as pending; retry checkout or contact support.',
      { paymentState: 'unknown' },
    )
  }
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.payment_session_id || result.order_id !== cashfreeOrderId) {
    console.error('Cashfree order creation failed', {
      orderId: order.id,
      status: response.status,
      code: boundedDiagnosticValue(result.code),
      type: boundedDiagnosticValue(result.type),
      message: boundedDiagnosticValue(result.message),
      requestId: boundedDiagnosticValue(response.headers?.get?.('x-request-id'), 64),
    })
    if (String(result.code || '').toLowerCase() === 'order_expiry_time_invalid') {
      const latestOrder = await orderReference.get()
      const latest = { ...latestOrder.data(), id: latestOrder.id }
      const latestExpiry = Date.parse(latest.paymentExpiresAt || '')
      const resolution = await resolvePaymentSafely({
        orderReference,
        order: latest,
        uid,
        expired: Number.isFinite(latestExpiry) && latestExpiry <= Date.now(),
      })
      return { order: resolution.order || latest }
    }
    throw checkoutError(
      'unavailable',
      'Cashfree could not start this payment. Its status must be checked before retrying.',
      { paymentState: 'unknown' },
    )
  }
  const confirmedExpiry = Date.parse(result.order_expiry_time || '')
  if (
    !Number.isFinite(confirmedExpiry) ||
    confirmedExpiry <= applicationExpiry ||
    Math.abs(confirmedExpiry - requestedProviderExpiry) > 5 * 1000
  ) {
    console.error('Cashfree returned an unsafe payment expiry', {
      orderId: order.id,
      hasExpiry: Number.isFinite(confirmedExpiry),
    })
    const latestOrder = await orderReference.get()
    await resolvePaymentSafely({
      orderReference,
      order: { ...latestOrder.data(), id: latestOrder.id },
      uid,
    })
    throw checkoutError('failed-precondition', 'Cashfree returned an unsafe payment expiry. Please restart checkout.')
  }
  // The requested expiry was persisted before the first provider call and is
  // reused verbatim with the idempotency key. Do not replace it on a retry.
  const cashfreeOrderExpiresAt = new Date(requestedProviderExpiry).toISOString()

  const paymentSessionAvailable = await db.runTransaction(async (transaction) => {
    const currentOrder = await transaction.get(orderReference)
    const currentApplicationExpiry = Date.parse(currentOrder.data()?.paymentExpiresAt || '')
    if (!currentOrder.exists || currentOrder.data().status !== 'Pending' ||
        currentOrder.data().cashfreeOrderId !== cashfreeOrderId ||
        !Number.isFinite(currentApplicationExpiry) ||
        currentApplicationExpiry <= Date.now()) {
      return false
    }
    transaction.update(orderReference, {
      cashfreeOrderStatus: result.order_status || 'ACTIVE',
      cashfreeOrderExpiresAt,
      updatedAt: new Date().toISOString(),
    })
    return true
  })

  if (!paymentSessionAvailable) {
    const resolution = await resolvePaymentSafely({
      orderReference,
      order: {
        ...order,
        cashfreeOrderId,
        cashfreeOrderExpiresAt,
      },
      uid,
      expired: true,
    })
    return { order: resolution.order || { ...order, id: orderReference.id } }
  }

  return {
    order: {
      ...order,
      cashfreeOrderId,
      cashfreeOrderStatus: result.order_status || 'ACTIVE',
      paymentExpiresAt: new Date(applicationExpiry).toISOString(),
      cashfreeOrderExpiresAt,
      paymentEnvironment: 'Cashfree Production',
    },
    paymentSessionId: result.payment_session_id,
    cashfreeMode: 'production',
  }
}

module.exports = { createCashfreePaymentOrder, cashfreePaymentsAllowRetry }
