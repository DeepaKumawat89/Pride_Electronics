const {
  db,
  cleanObject,
  normalizeOrderItems,
  inventoryForItem,
  inventoryUpdateFor,
  syncVariantReservedStock,
  indiaOrderMoment,
} = require('../shared/core')
const {
  cashfreeClientId,
  cashfreeClientSecret,
} = require('./cashfree-secrets')
const {
  getCashfreeOrder,
  getCashfreePayments,
  terminateCashfreeOrder,
} = require('./cashfree-api')
const { reconcileVerifiedCashfreePayment } = require('./cashfree-settlement')
const {
  cashfreePaymentResolution,
  cashfreePaymentsForReconciliation,
} = require('./payment-resolution')
const {
  loadCouponReservation,
  releaseCouponReservation,
} = require('./coupon-reservations')

const terminalProviderOrderStatuses = new Set(['TERMINATED', 'EXPIRED'])
const paidPaymentStatuses = new Set(['paid', 'successful', 'captured'])
const credentials = { cashfreeClientId, cashfreeClientSecret }

async function cancelVerifiedUnpaidCashfreeOrder(
  orderReference,
  expectedUserId,
  { expired = false, providerOrderStatus = '' } = {},
) {
  return db.runTransaction(async (transaction) => {
    const orderDocument = await transaction.get(orderReference)
    if (!orderDocument.exists) return null
    const order = orderDocument.data()
    if (expectedUserId && order.userId !== expectedUserId) return null
    if (
      order.paymentMethod !== 'Cashfree' ||
      order.status !== 'Pending' ||
      order.inventoryState !== 'reserved' ||
      paidPaymentStatuses.has(String(order.paymentStatus || '').toLowerCase())
    ) {
      return { ...order, id: orderDocument.id }
    }

    const items = normalizeOrderItems(order.items)
    const productReferences = [
      ...new Map(
        items.map((item) => [item.productId, db.doc(`products/${item.productId}`)]),
      ).values(),
    ]
    const productDocuments = []
    for (const productReference of productReferences) {
      productDocuments.push(await transaction.get(productReference))
    }
    const couponReservation = await loadCouponReservation(
      transaction,
      orderDocument.id,
    )
    const updates = new Map()
    const now = new Date().toISOString()

    items.forEach((item) => {
      const productDocument = productDocuments.find(
        (document) => document.id === item.productId,
      )
      if (!productDocument?.exists) return
      const product = updates.get(productDocument.id) ||
        cleanObject(productDocument.data())
      const inventory = inventoryForItem(product, item)
      if (!inventory) return
      const reservedBefore = Number(inventory.reservedStock || 0)
      const reservedAfter = Math.max(0, reservedBefore - item.qty)
      inventory.reservedStock = reservedAfter
      syncVariantReservedStock(product)
      updates.set(productDocument.id, product)
      transaction.create(db.collection('inventoryHistory').doc(), {
        productId: productDocument.id,
        variantId: item.variantId || '',
        variantName: item.variant || '',
        productName: product.name || item.productName || '',
        sku: item.sku || product.sku || '',
        action: 'Reservation released',
        quantity: item.qty,
        stockBefore: Number(inventory.stock || 0),
        stockAfter: Number(inventory.stock || 0),
        reservedBefore,
        reservedAfter,
        availableBefore: Math.max(
          0,
          Number(inventory.stock || 0) - reservedBefore,
        ),
        availableAfter: Math.max(
          0,
          Number(inventory.stock || 0) - reservedAfter,
        ),
        reference: orderDocument.id,
        note: expired
          ? 'Expired Cashfree payment safely cancelled'
          : 'Abandoned Cashfree payment safely cancelled',
        timestamp: now,
        createdAt: now,
        updatedAt: now,
      })
    })
    updates.forEach((product, productId) => {
      transaction.update(
        db.doc(`products/${productId}`),
        inventoryUpdateFor(product, now),
      )
    })

    const next = {
      ...order,
      status: 'Cancelled',
      paymentStatus: expired ? 'Expired' : 'Cancelled',
      paymentException: '',
      inventoryState: 'released',
      ...(providerOrderStatus ? { cashfreeOrderStatus: providerOrderStatus } : {}),
      updatedAt: now,
      statusHistory: [
        ...(order.statusHistory || []),
        { status: 'Cancelled', ...indiaOrderMoment(now) },
      ],
    }
    transaction.update(orderReference, cleanObject(next))
    releaseCouponReservation(transaction, couponReservation, now)
    return { ...next, id: orderDocument.id }
  })
}

async function reconcilePayments(orderReference, providerOrderId, payments) {
  for (const payment of cashfreePaymentsForReconciliation(payments)) {
    await reconcileVerifiedCashfreePayment({
      orderReference,
      providerOrderId,
      payment,
    })
  }
}

async function resolveAbandonedCashfreeOrder({
  orderReference,
  order,
  expectedUserId,
  terminateActive = false,
  expired = false,
}) {
  if (order.paymentMethod !== 'Cashfree' || order.status !== 'Pending') {
    return { order: { ...order, id: orderReference.id }, resolved: true }
  }
  if (!order.cashfreeOrderId) {
    const cancelled = await cancelVerifiedUnpaidCashfreeOrder(
      orderReference,
      expectedUserId,
      { expired },
    )
    return { order: cancelled, resolved: true }
  }

  const providerOrderId = order.cashfreeOrderId
  let payments = await getCashfreePayments(providerOrderId, credentials)
  await reconcilePayments(orderReference, providerOrderId, payments)
  let resolution = cashfreePaymentResolution(payments)
  if (resolution === 'paid') {
    const latest = await orderReference.get()
    return { order: { ...latest.data(), id: latest.id }, resolved: true }
  }
  if (resolution === 'unresolved') {
    const latest = await orderReference.get()
    return { order: { ...latest.data(), id: latest.id }, resolved: false }
  }

  let providerOrder = await getCashfreeOrder(providerOrderId, credentials)
  let providerOrderStatus = String(providerOrder?.order_status || '').toUpperCase()
  if (!providerOrder) {
    const cancelled = await cancelVerifiedUnpaidCashfreeOrder(
      orderReference,
      expectedUserId,
      { expired, providerOrderStatus: 'NOT_FOUND' },
    )
    return { order: cancelled, resolved: true }
  }
  if (providerOrderStatus === 'ACTIVE' && terminateActive) {
    try {
      await terminateCashfreeOrder(providerOrderId, credentials)
    } catch (error) {
      providerOrder = await getCashfreeOrder(providerOrderId, credentials)
      providerOrderStatus = String(providerOrder?.order_status || '').toUpperCase()
      if (!terminalProviderOrderStatuses.has(providerOrderStatus)) throw error
    }
    providerOrder = await getCashfreeOrder(providerOrderId, credentials)
    providerOrderStatus = String(providerOrder?.order_status || '').toUpperCase()
  }

  if (!terminalProviderOrderStatuses.has(providerOrderStatus)) {
    const latest = await orderReference.get()
    return { order: { ...latest.data(), id: latest.id }, resolved: false }
  }
  payments = await getCashfreePayments(providerOrderId, credentials)
  await reconcilePayments(orderReference, providerOrderId, payments)
  resolution = cashfreePaymentResolution(payments)
  if (resolution !== 'unpaid') {
    const latest = await orderReference.get()
    return {
      order: { ...latest.data(), id: latest.id },
      resolved: resolution === 'paid',
    }
  }
  const cancelled = await cancelVerifiedUnpaidCashfreeOrder(
    orderReference,
    expectedUserId,
    { expired, providerOrderStatus },
  )
  return { order: cancelled, resolved: true }
}

module.exports = {
  cancelVerifiedUnpaidCashfreeOrder,
  resolveAbandonedCashfreeOrder,
}
