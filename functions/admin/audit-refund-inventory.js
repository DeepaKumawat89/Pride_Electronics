const {
  db,
  HttpsError,
  onCall,
  callableOptions,
  requireAdmin,
} = require('../shared/core')

async function auditRefundInventoryHandler(request) {
  requireAdmin(request)
  const requestedLimit = Number(request.data?.limit || 100)
  if (!Number.isSafeInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 200) {
    throw new HttpsError('invalid-argument', 'Audit limit must be between 1 and 200.')
  }
  const [refundDocuments, refundedOrderDocuments] = await Promise.all([
    db.collection('refunds')
      .where('providerStatus', '==', 'SUCCESS')
      .limit(requestedLimit)
      .get(),
    db.collection('orders')
      .where('paymentStatus', '==', 'Refunded')
      .limit(requestedLimit)
      .get(),
  ])
  const orderReferences = [...new Map(refundDocuments.docs.map((document) => {
    const orderId = String(document.data().orderId || '')
    return [orderId, orderId ? db.doc(`orders/${orderId}`) : null]
  }).filter(([, reference]) => reference).concat(
    refundedOrderDocuments.docs.map((document) => [document.id, document.ref]),
  )).values()]
  const orderDocuments = await Promise.all(orderReferences.map((reference) => reference.get()))
  const orders = new Map(orderDocuments.map((document) => [document.id, document]))
  const issues = []

  refundDocuments.docs.forEach((refundDocument) => {
    const refund = refundDocument.data()
    if (refund.refundScope !== 'full-primary-payment') return
    const orderId = String(refund.orderId || '')
    const orderDocument = orders.get(orderId)
    if (!orderDocument?.exists) {
      issues.push({ refundId: refundDocument.id, orderId, issue: 'missing-order' })
      return
    }
    const order = orderDocument.data()
    if (order.inventoryState === 'reserved') {
      issues.push({
        refundId: refundDocument.id,
        orderId,
        issue: 'reservation-not-released',
        inventoryState: order.inventoryState,
      })
    }
    if (order.status === 'Refunded' && order.inventoryState === 'fulfilled') {
      issues.push({
        refundId: refundDocument.id,
        orderId,
        issue: 'post-shipment-return-not-reconciled',
        inventoryState: order.inventoryState,
      })
    }
    if (String(refund.inventoryReconciliation || '').includes('issues') ||
        String(order.refundInventoryIssue || '').trim()) {
      issues.push({
        refundId: refundDocument.id,
        orderId,
        issue: 'recorded-inventory-reconciliation-issue',
        inventoryState: order.inventoryState || '',
      })
    }
  })
  const issueKeys = new Set(issues.map((issue) => `${issue.orderId}:${issue.issue}`))
  refundedOrderDocuments.docs.forEach((orderDocument) => {
    const order = orderDocument.data()
    const issue = order.inventoryState === 'reserved'
      ? 'reservation-not-released'
      : order.inventoryState === 'fulfilled'
        ? 'post-shipment-return-not-reconciled'
        : ''
    const key = `${orderDocument.id}:${issue}`
    if (issue && !issueKeys.has(key)) {
      issues.push({
        refundId: '',
        orderId: orderDocument.id,
        issue,
        inventoryState: order.inventoryState,
      })
      issueKeys.add(key)
    }
  })

  return {
    checked: refundDocuments.size,
    checkedOrders: refundedOrderDocuments.size,
    issueCount: issues.length,
    issues,
    readOnly: true,
    auditedAt: new Date().toISOString(),
  }
}

const auditRefundInventory = onCall({
  ...callableOptions,
  enforceAppCheck: true,
}, auditRefundInventoryHandler)

module.exports = { auditRefundInventory, auditRefundInventoryHandler }
