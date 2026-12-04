const { onCall, HttpsError } = require('firebase-functions/v2/https')
const {
  db,
  callableOptions,
  requireActiveCustomer,
} = require('../shared/core')
const {
  cashfreeClientId,
  cashfreeClientSecret,
} = require('./cashfree-secrets')
const { resolveAbandonedCashfreeOrder } = require('./cashfree-abandonment')

async function verifyCashfreePaymentHandler(request) {
  const uid = await requireActiveCustomer(request)
  const orderId = String(request.data?.orderId || '').trim()
  if (!orderId || orderId.length > 180) {
    throw new HttpsError('invalid-argument', 'A valid order is required.')
  }
  const orderReference = db.doc(`orders/${orderId}`)
  const orderDocument = await orderReference.get()
  if (!orderDocument.exists || orderDocument.data().userId !== uid) {
    throw new HttpsError('not-found', 'The requested order was not found.')
  }
  const order = orderDocument.data()
  if (order.paymentMethod !== 'Cashfree' || !order.cashfreeOrderId) {
    throw new HttpsError('failed-precondition', 'This order has no Cashfree payment.')
  }
  const applicationExpiry = Date.parse(order.paymentExpiresAt || '')
  const applicationExpired = Number.isFinite(applicationExpiry) && applicationExpiry <= Date.now()
  let result
  try {
    result = await resolveAbandonedCashfreeOrder({
      orderReference,
      order,
      expectedUserId: uid,
      terminateActive: request.data?.abandon === true || applicationExpired,
      expired: applicationExpired,
    })
  } catch (error) {
    console.error('Cashfree payment verification failed', {
      orderId: orderDocument.id,
      reason: String(error?.message || 'provider_verification_failed').slice(0, 160),
    })
    throw new HttpsError(
      'unavailable',
      'Cashfree could not verify this payment yet. Check its status again before retrying.',
    )
  }
  const latestOrder = result.order || { ...order, id: orderDocument.id }
  return {
    order: latestOrder,
    verified: ['paid', 'successful', 'captured'].includes(
      String(latestOrder.paymentStatus || '').toLowerCase(),
    ),
  }
}

const verifyCashfreePayment = onCall({
  ...callableOptions,
  enforceAppCheck: true,
  secrets: [cashfreeClientId, cashfreeClientSecret],
}, verifyCashfreePaymentHandler)

module.exports = { verifyCashfreePayment, verifyCashfreePaymentHandler }
