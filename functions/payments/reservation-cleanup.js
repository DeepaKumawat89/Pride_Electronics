const { FieldPath } = require('firebase-admin/firestore')
const { db } = require('../shared/core')
const { cashfreeClientId, cashfreeClientSecret } = require('./cashfree-secrets')
const { getCashfreePayments } = require('./cashfree-api')
const { reconcileVerifiedCashfreePayment } = require('./cashfree-settlement')
const { reconcilePendingCashfreeRefunds } = require('./cashfree-refund-service')
const { cashfreePaymentsForReconciliation } = require('./payment-resolution')
const { resolveAbandonedCashfreeOrder } = require('./cashfree-abandonment')

const reconcilablePaymentStatuses = new Set(['pending', 'failed', 'cancelled'])

async function reconcilePendingCashfreeOrders() {
  const now = Date.now()
  const expiryCutoff = new Date(now).toISOString()
  let expiryCursor = null

  // Process expired application reservations first so active orders cannot
  // delay automatic stock and coupon release.
  for (let batch = 0; batch < 5; batch += 1) {
    let query = db.collection('orders')
      .where('status', '==', 'Pending')
      .where('paymentExpiresAt', '<=', expiryCutoff)
      .orderBy('paymentExpiresAt')
      .limit(100)

    if (expiryCursor) query = query.startAfter(expiryCursor)

    const expiredOrders = await query.get()
    if (expiredOrders.empty) break

    for (const orderDocument of expiredOrders.docs) {
      const order = orderDocument.data()
      if (order.paymentMethod !== 'Cashfree') continue

      try {
        await resolveAbandonedCashfreeOrder({
          orderReference: orderDocument.ref,
          order,
          expectedUserId: order.userId,
          terminateActive: true,
          expired: true,
        })
      } catch (error) {
        console.error('Expired Cashfree order reconciliation failed', {
          orderId: orderDocument.id,
          reason: String(error.message || 'provider_lookup_failed').slice(0, 120),
        })
      }
    }

    expiryCursor = expiredOrders.docs[expiredOrders.docs.length - 1]
    if (expiredOrders.size < 100) break
  }

  let cursor = null

  for (let batch = 0; batch < 5; batch += 1) {
    let query = db.collection('orders')
      .where('status', '==', 'Pending')
      .orderBy(FieldPath.documentId())
      .limit(100)

    if (cursor) query = query.startAfter(cursor)

    const pendingOrders = await query.get()
    if (pendingOrders.empty) break

    for (const orderDocument of pendingOrders.docs) {
      const order = orderDocument.data()
      if (order.paymentMethod !== 'Cashfree') continue

      try {
        const paymentExpiry = Date.parse(order.paymentExpiresAt || '')

        if (Number.isFinite(paymentExpiry) && paymentExpiry <= now) continue

        if (
          !order.cashfreeOrderId ||
          !reconcilablePaymentStatuses.has(
            String(order.paymentStatus || '').toLowerCase(),
          )
        ) continue

        const payments = await getCashfreePayments(order.cashfreeOrderId, {
          cashfreeClientId,
          cashfreeClientSecret,
        })

        for (const payment of cashfreePaymentsForReconciliation(payments)) {
          const status = String(payment.payment_status || '').toUpperCase()

          if (!['SUCCESS', 'FAILED', 'PENDING', 'USER_DROPPED', 'CANCELLED'].includes(status)) continue

          await reconcileVerifiedCashfreePayment({
            orderReference: orderDocument.ref,
            providerOrderId: order.cashfreeOrderId,
            payment,
          })
        }
      } catch (error) {
        console.error('Pending Cashfree order reconciliation failed', {
          orderId: orderDocument.id,
          reason: String(error.message || 'provider_lookup_failed').slice(0, 120),
        })
      }
    }

    cursor = pendingOrders.docs[pendingOrders.docs.length - 1]
    if (pendingOrders.size < 100) break
  }
}

async function releaseExpiredStockReservationsHandler() {
  await reconcilePendingCashfreeOrders()
  await reconcilePendingCashfreeRefunds()
}

module.exports = {
  reconcilePendingCashfreeOrders,
  releaseExpiredStockReservationsHandler,
}
