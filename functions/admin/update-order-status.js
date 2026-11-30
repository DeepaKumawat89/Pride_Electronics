const { createHash } = require('node:crypto')
const {
  db,
  HttpsError,
  onCall,
  callableOptions,
  requireAdmin,
  cleanObject,
  normalizeOrderItems,
  inventoryForItem,
  syncVariantReservedStock,
  indiaOrderMoment,
} = require('../shared/core')
const {
  cashfreeClientId,
  cashfreeClientSecret,
} = require('../payments/cashfree-secrets')
const { getCashfreePayments } = require('../payments/cashfree-api')
const { reconcileVerifiedCashfreePayment } = require('../payments/cashfree-settlement')
const { cashfreePaymentResolution } = require('../payments/payment-resolution')
const {
  loadCouponReservation,
  releaseCouponReservation,
} = require('../payments/coupon-reservations')

const ORDER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,180}$/
const PAID_PAYMENT_STATUSES = new Set(['paid', 'successful', 'captured'])
const FULFILLMENT_STATUSES = new Set([
  'Confirmed', 'Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered',
])
const INVENTORY_FULFILLMENT_STATUSES = new Set([
  'Shipped', 'Out for Delivery', 'Delivered',
])
const ALLOWED_TRANSITIONS = new Map([
  ['Pending', new Set(['Confirmed', 'Cancelled'])],
  ['Confirmed', new Set(['Processing', 'Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'])],
  ['Processing', new Set(['Packed', 'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'])],
  ['Packed', new Set(['Shipped', 'Out for Delivery', 'Delivered', 'Cancelled'])],
  ['Shipped', new Set(['Out for Delivery', 'Delivered'])],
  ['Out for Delivery', new Set(['Delivered'])],
  ['Delivered', new Set(['Returned'])],
  ['Returned', new Set(['Refunded'])],
  ['Cancelled', new Set()],
  ['Refunded', new Set()],
])

const normalizedPaymentStatus = (order) =>
  String(order.paymentStatus || '').trim().toLowerCase()

const inventoryHistoryReference = ({ orderId, productId, variantId, transition }) =>
  db.doc(`inventoryHistory/${createHash('sha256')
    .update(`admin-order:${orderId}:${productId}:${variantId || ''}:${transition}`)
    .digest('hex')}`)

const inventoryUpdate = (product, now) => {
  const variants = Array.isArray(product.variants) ? product.variants : []
  if (variants.length) {
    product.stock = variants.reduce(
      (total, variant) => total + Number(variant.stock || 0),
      0,
    )
    syncVariantReservedStock(product)
  }
  return {
    stock: Number(product.stock || 0),
    reservedStock: Number(product.reservedStock || 0),
    ...(variants.length ? { variants } : {}),
    updatedAt: now,
  }
}

function assertAllowedTransition(order, nextStatus) {
  if (!ALLOWED_TRANSITIONS.has(order.status) ||
      !ALLOWED_TRANSITIONS.get(order.status).has(nextStatus)) {
    throw new HttpsError(
      'failed-precondition',
      `Order status cannot move from ${order.status || 'unknown'} to ${nextStatus}.`,
    )
  }
}

function assertFulfillmentPayment(order, nextStatus) {
  if (!FULFILLMENT_STATUSES.has(nextStatus) && nextStatus !== 'Returned') return
  if (!PAID_PAYMENT_STATUSES.has(normalizedPaymentStatus(order))) {
    throw new HttpsError(
      'failed-precondition',
      'Only a fully paid order can move into fulfillment or return processing.',
    )
  }
}

async function verifyCashfreeCancellation(orderReference, order) {
  if (order.paymentMethod !== 'Cashfree') return
  const paymentStatus = normalizedPaymentStatus(order)
  if (PAID_PAYMENT_STATUSES.has(paymentStatus)) {
    throw new HttpsError(
      'failed-precondition',
      'A paid Cashfree order must be refunded instead of cancelled.',
    )
  }
  if (paymentStatus.startsWith('refund') || paymentStatus === 'refunded' ||
      paymentStatus === 'partially refunded') {
    throw new HttpsError(
      'failed-precondition',
      'This Cashfree order has an active or completed refund and cannot be cancelled.',
    )
  }
  if (!order.cashfreeOrderId) return

  const providerPayments = await getCashfreePayments(order.cashfreeOrderId, {
    cashfreeClientId,
    cashfreeClientSecret,
  })
  const successfulPayments = providerPayments.filter(
    (payment) => String(payment.payment_status || '').toUpperCase() === 'SUCCESS',
  )
  if (successfulPayments.length) {
    for (const payment of successfulPayments) {
      await reconcileVerifiedCashfreePayment({
        orderReference,
        providerOrderId: order.cashfreeOrderId,
        payment,
      })
    }
    throw new HttpsError(
      'failed-precondition',
      'Cashfree confirms payment for this order. Use the refund workflow.',
    )
  }
  if (cashfreePaymentResolution(providerPayments) === 'unresolved') {
    throw new HttpsError(
      'failed-precondition',
      'Cashfree is still resolving this payment. Inventory remains reserved.',
    )
  }
}

async function updateOrderStatusHandler(request) {
  requireAdmin(request)
  const orderId = String(request.data?.orderId || '').trim()
  const nextStatus = String(request.data?.status || '').trim()
  const options = cleanObject(request.data?.options)
  if (!ORDER_ID_PATTERN.test(orderId) ||
      ![...ALLOWED_TRANSITIONS.keys()].includes(nextStatus)) {
    throw new HttpsError('invalid-argument', 'A valid order and status are required.')
  }
  const returnDisposition = String(options.returnDisposition || '').trim()
  if (nextStatus === 'Returned' && !['restock', 'damaged'].includes(returnDisposition)) {
    throw new HttpsError(
      'invalid-argument',
      'Choose whether the returned product is sellable or damaged.',
    )
  }

  const orderReference = db.doc(`orders/${orderId}`)
  const initialOrderDocument = await orderReference.get()
  if (!initialOrderDocument.exists) {
    throw new HttpsError('not-found', 'Order not found.')
  }
  const initialOrder = initialOrderDocument.data()
  if (initialOrder.status === nextStatus) {
    return { order: { ...initialOrder, id: orderId }, products: [], repeated: true }
  }
  assertAllowedTransition(initialOrder, nextStatus)
  if (nextStatus === 'Cancelled') {
    await verifyCashfreeCancellation(orderReference, initialOrder)
  }

  const now = new Date().toISOString()
  return db.runTransaction(async (transaction) => {
    const orderDocument = await transaction.get(orderReference)
    if (!orderDocument.exists) throw new HttpsError('not-found', 'Order not found.')
    const order = orderDocument.data()
    if (order.status === nextStatus) {
      return { order: { ...order, id: orderId }, products: [], repeated: true }
    }
    assertAllowedTransition(order, nextStatus)
    assertFulfillmentPayment(order, nextStatus)

    if (nextStatus === 'Refunded' && order.paymentMethod === 'Cashfree') {
      throw new HttpsError(
        'failed-precondition',
        'Cashfree orders must use the verified Cashfree refund workflow.',
      )
    }
    if (nextStatus === 'Cancelled') {
      const paymentStatus = normalizedPaymentStatus(order)
      if (PAID_PAYMENT_STATUSES.has(paymentStatus) || paymentStatus.startsWith('refund') ||
          paymentStatus === 'refunded' || paymentStatus === 'partially refunded') {
        throw new HttpsError(
          'failed-precondition',
          'Paid or refunding orders cannot be cancelled through fulfillment.',
        )
      }
      if (order.inventoryState !== 'reserved') {
        throw new HttpsError(
          'failed-precondition',
          'This order no longer has an active inventory reservation.',
        )
      }
    }

    const startsFulfillment = INVENTORY_FULFILLMENT_STATUSES.has(nextStatus) &&
      order.inventoryState === 'reserved'
    const cancelsReservation = nextStatus === 'Cancelled'
    const processesReturn = nextStatus === 'Returned'
    if (INVENTORY_FULFILLMENT_STATUSES.has(nextStatus) &&
        !['reserved', 'fulfilled'].includes(order.inventoryState)) {
      throw new HttpsError(
        'failed-precondition',
        'This order inventory cannot move into fulfillment.',
      )
    }
    if (processesReturn && order.inventoryState !== 'fulfilled') {
      throw new HttpsError(
        'failed-precondition',
        'Only fulfilled inventory can enter the return workflow.',
      )
    }

    const changesInventory = startsFulfillment || cancelsReservation || processesReturn
    const items = changesInventory ? normalizeOrderItems(order.items) : []
    const productReferences = [
      ...new Map(items.map((item) => [
        item.productId,
        db.doc(`products/${item.productId}`),
      ])).values(),
    ]
    const productDocuments = await Promise.all(
      productReferences.map((reference) => transaction.get(reference)),
    )
    const productsById = new Map(
      productDocuments.map((document) => [document.id, document]),
    )
    const productUpdates = new Map()

    let couponReservation = null
    if (cancelsReservation) {
      couponReservation = await loadCouponReservation(transaction, orderId)
    }

    const nextInventoryState = startsFulfillment
      ? 'fulfilled'
      : cancelsReservation
        ? 'cancelled'
        : processesReturn
          ? returnDisposition === 'restock' ? 'returned_restocked' : 'returned_damaged'
          : order.inventoryState
    const inventoryTransition = `${order.inventoryState || 'none'}-to-${nextInventoryState}`

    items.forEach((item) => {
      const productDocument = productsById.get(item.productId)
      if (!productDocument?.exists) {
        throw new HttpsError(
          'data-loss',
          `Product ${item.productId} is missing; inventory was not changed.`,
        )
      }
      const product = productUpdates.get(item.productId) ||
        cleanObject(productDocument.data())
      const inventory = inventoryForItem(product, item)
      if (!inventory) {
        throw new HttpsError(
          'data-loss',
          `The ordered variant for product ${item.productId} is missing.`,
        )
      }
      const stockBefore = Number(inventory.stock)
      const reservedBefore = Number(inventory.reservedStock || 0)
      if (!Number.isSafeInteger(stockBefore) || stockBefore < 0 ||
          !Number.isSafeInteger(reservedBefore) || reservedBefore < 0) {
        throw new HttpsError('data-loss', 'Stored inventory values are invalid.')
      }

      let stockAfter = stockBefore
      let reservedAfter = reservedBefore
      let action
      let note
      if (startsFulfillment) {
        if (reservedBefore < item.qty || stockBefore < item.qty) {
          throw new HttpsError(
            'failed-precondition',
            'Reserved or physical stock is insufficient to fulfill this order.',
          )
        }
        stockAfter -= item.qty
        reservedAfter -= item.qty
        action = 'Order fulfilled'
        note = `Stock deducted when order moved to ${nextStatus}`
      } else if (cancelsReservation) {
        if (reservedBefore < item.qty) {
          throw new HttpsError(
            'data-loss',
            'Reserved stock is lower than the order reservation; cancellation was stopped.',
          )
        }
        reservedAfter -= item.qty
        action = 'Reservation released'
        note = 'Order cancelled before fulfillment'
      } else if (returnDisposition === 'restock') {
        if (!Number.isSafeInteger(stockBefore + item.qty)) {
          throw new HttpsError('resource-exhausted', 'Product stock is too large to update.')
        }
        stockAfter += item.qty
        action = 'Return restocked'
        note = 'Returned product accepted back into sellable stock'
      } else {
        action = 'Return damaged'
        note = "Returned product marked damaged and wasn't restocked"
      }

      inventory.stock = stockAfter
      inventory.reservedStock = reservedAfter
      productUpdates.set(item.productId, product)
      transaction.create(
        inventoryHistoryReference({
          orderId,
          productId: item.productId,
          variantId: item.variantId,
          transition: inventoryTransition,
        }),
        {
          productId: item.productId,
          productName: product.name || item.productName || '',
          variantId: item.variantId || '',
          variantName: item.variantId ? String(inventory.name || '') : '',
          sku: inventory.sku || product.sku || '',
          action,
          quantity: item.qty,
          stockBefore,
          stockAfter,
          reservedBefore,
          reservedAfter,
          availableBefore: Math.max(0, stockBefore - reservedBefore),
          availableAfter: Math.max(0, stockAfter - reservedAfter),
          reference: orderId,
          note,
          timestamp: now,
          createdAt: now,
          updatedAt: now,
        },
      )
    })

    const savedProducts = []
    productUpdates.forEach((product, productId) => {
      const update = inventoryUpdate(product, now)
      transaction.update(db.doc(`products/${productId}`), update)
      savedProducts.push({ ...product, ...update, id: productId })
    })

    const statusMoment = indiaOrderMoment(now)
    const orderUpdate = {
      status: nextStatus,
      inventoryState: nextInventoryState,
      ...(returnDisposition ? { returnDisposition } : {}),
      ...(options.trackingId !== undefined
        ? { trackingId: String(options.trackingId || '').trim().slice(0, 150) }
        : {}),
      ...(options.courier !== undefined
        ? { courier: String(options.courier || '').trim().slice(0, 100) }
        : {}),
      ...(nextStatus === 'Cancelled' ? { paymentStatus: 'Cancelled' } : {}),
      ...(nextStatus === 'Refunded' ? { paymentStatus: 'Refunded' } : {}),
      updatedAt: now,
      statusHistory: [...(order.statusHistory || []), {
        status: nextStatus,
        ...statusMoment,
      }],
    }
    transaction.update(orderReference, orderUpdate)
    if (cancelsReservation) {
      releaseCouponReservation(transaction, couponReservation, now)
    }
    if (nextStatus === 'Refunded') {
      transaction.create(db.doc(`refunds/admin_${orderId}`), {
        orderId,
        paymentId: order.transactionId || order.paymentId || '',
        customer: order.customer || '',
        amount: order.totalValue || order.total || 0,
        status: 'Refunded',
        provider: 'manual',
        createdAt: now,
        updatedAt: now,
      })
    }

    return {
      order: { ...order, ...orderUpdate, id: orderId },
      products: savedProducts,
      repeated: false,
    }
  })
}

const updateOrderStatus = onCall({
  ...callableOptions,
  enforceAppCheck: true,
  secrets: [cashfreeClientId, cashfreeClientSecret],
}, updateOrderStatusHandler)

module.exports = { updateOrderStatus, updateOrderStatusHandler }
