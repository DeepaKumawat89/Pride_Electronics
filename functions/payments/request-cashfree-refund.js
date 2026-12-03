const { onCall, HttpsError } = require('firebase-functions/v2/https')
const { db, callableOptions, requireAdmin } = require('../shared/core')
const {
  cashfreeClientId,
  cashfreeClientSecret,
} = require('./cashfree-secrets')
const { getCashfreePayments } = require('./cashfree-api')
const { requestVerifiedCashfreeRefund } = require('./cashfree-refund-service')

async function requestCashfreeRefundHandler(request) {
  requireAdmin(request)
  const orderId = String(request.data?.orderId || '').trim()
  const returnRequestId = String(request.data?.returnRequestId || '').trim()
  const orderReference = db.doc(`orders/${orderId}`)
  const returnReference = returnRequestId ? db.doc(`returns/${returnRequestId}`) : null
  const [orderDocument, returnDocument] = await Promise.all([
    orderReference.get(),
    returnReference ? returnReference.get() : Promise.resolve(null),
  ])
  if (!orderDocument.exists) throw new HttpsError('not-found', 'Order not found.')

  const order = orderDocument.data()
  const paymentStatus = String(order.paymentStatus || '').toLowerCase()
  const retryableStatuses = [
    'paid', 'successful', 'captured', 'partially refunded', 'refund pending',
    'refund action required', 'refund failed',
  ]
  if (
    order.paymentMethod !== 'Cashfree' || !order.cashfreeOrderId ||
    !retryableStatuses.includes(paymentStatus)
  ) {
    throw new HttpsError('failed-precondition', 'Only paid Cashfree orders can be refunded.')
  }

  const paymentId = String(request.data?.paymentId || order.transactionId || '')
  if (!paymentId) throw new HttpsError('failed-precondition', 'A verified Cashfree payment is required.')
  let refundAmountPaise = Number(order.totalPaise)
  if (returnReference) {
    if (!returnDocument?.exists) throw new HttpsError('not-found', 'Return request not found.')
    const savedReturn = returnDocument.data()
    if (
      savedReturn.orderId !== orderId || String(savedReturn.requestType || 'return') !== 'return' ||
      !['Inspected', 'Refund Requested', 'Refund Processing', 'Refund Action Required'].includes(savedReturn.status) ||
      !savedReturn.inspectionResult
    ) {
      throw new HttpsError('failed-precondition', 'Complete return receipt and inspection before refunding.')
    }
    refundAmountPaise = Number.isSafeInteger(Number(savedReturn.refundAmountPaise))
      ? Number(savedReturn.refundAmountPaise)
      : Math.round(Number(savedReturn.amount || 0) * 100)
    if (!Number.isSafeInteger(refundAmountPaise) || refundAmountPaise < 1) {
      throw new HttpsError('data-loss', 'The stored return amount is invalid.')
    }
  }
  if (
    paymentId === order.transactionId &&
    order.inventoryState === 'fulfilled' && !returnReference &&
    order.status !== 'Returned'
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Complete the return inspection before refunding a shipped order.',
    )
  }

  let verifiedPayments
  try {
    verifiedPayments = await getCashfreePayments(order.cashfreeOrderId, {
      cashfreeClientId,
      cashfreeClientSecret,
    })
  } catch {
    throw new HttpsError('unavailable', 'Cashfree payment status could not be verified.')
  }
  const verifiedCharge = verifiedPayments.find((payment) =>
    String(payment.payment_status || '').toUpperCase() === 'SUCCESS' &&
    String(payment.cf_payment_id || '') === paymentId &&
    Math.round(Number(payment.payment_amount) * 100) === Number(order.totalPaise) &&
    String(payment.payment_currency || '').toUpperCase() === 'INR',
  )
  if (!verifiedCharge) {
    throw new HttpsError('failed-precondition', 'Cashfree does not confirm this payment as refundable.')
  }

  if (returnReference) {
    const now = new Date().toISOString()
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(returnReference)
      if (!snapshot.exists) throw new HttpsError('not-found', 'Return request not found.')
      const saved = snapshot.data()
      if (saved.orderId !== orderId || String(saved.requestType || 'return') !== 'return' ||
          !['Inspected', 'Refund Requested', 'Refund Processing', 'Refund Action Required'].includes(saved.status)) {
        throw new HttpsError('failed-precondition', 'This refund action is no longer available.')
      }
      if (saved.status !== 'Refund Processing') {
        transaction.update(returnReference, {
          status: 'Refund Processing',
          refundStatus: 'Processing',
          updatedAt: now,
          history: [...(saved.history || []), {
            status: 'Refund Processing',
            note: 'Cashfree refund submitted after final approval',
            timestamp: now,
          }],
        })
      }
    })
  }

  try {
    return await requestVerifiedCashfreeRefund(orderReference, order, verifiedCharge, {
      amountPaise: refundAmountPaise,
      returnRequestId,
    })
  } catch (error) {
    if (returnReference) {
      const now = new Date().toISOString()
      await db.runTransaction(async (transaction) => {
        const snapshot = await transaction.get(returnReference)
        if (!snapshot.exists || snapshot.data().status === 'Completed') return
        const saved = snapshot.data()
        transaction.update(returnReference, {
          status: 'Refund Action Required',
          refundStatus: 'Action Required',
          updatedAt: now,
          history: [...(saved.history || []), {
            status: 'Refund Action Required',
            note: 'Cashfree refund requires reconciliation before retrying',
            timestamp: now,
          }],
        })
      })
    }
    if (error.code === 'refund-return-required') {
      throw new HttpsError(
        'failed-precondition',
        'Complete the return inspection before refunding a shipped order.',
      )
    }
    if (error.code === 'refund-amount-exceeded') {
      throw new HttpsError('failed-precondition', error.message)
    }
    console.error('Cashfree admin refund requires reconciliation', {
      orderId: orderDocument.id,
      reason: String(error.message || 'refund_reconciliation_failed').slice(0, 120),
    })
    throw new HttpsError(
      'unavailable',
      'The refund status could not be confirmed. Review Cashfree before retrying.',
    )
  }
}

const requestCashfreeRefund = onCall({
  ...callableOptions,
  enforceAppCheck: true,
  secrets: [cashfreeClientId, cashfreeClientSecret],
}, requestCashfreeRefundHandler)

module.exports = { requestCashfreeRefund, requestCashfreeRefundHandler }
