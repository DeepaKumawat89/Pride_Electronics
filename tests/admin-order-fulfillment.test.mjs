import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import Module from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)

function loadWithMocks(modulePath, mocks) {
  const resolvedPath = require.resolve(modulePath)
  delete require.cache[resolvedPath]
  const originalLoad = Module._load
  Module._load = function load(request, parent, isMain) {
    if (parent?.filename === resolvedPath && Object.hasOwn(mocks, request)) {
      return mocks[request]
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    return require(resolvedPath)
  } finally {
    Module._load = originalLoad
  }
}

function memoryFirestore(seed = {}) {
  const documents = new Map(Object.entries(seed))
  const reference = (path) => {
    const value = { path, id: path.split('/').at(-1) }
    value.get = async () => snapshot(value)
    return value
  }
  const snapshot = (ref) => {
    const value = documents.get(ref.path)
    return {
      id: ref.id,
      ref,
      exists: value !== undefined,
      data: () => value === undefined ? undefined : structuredClone(value),
    }
  }
  const db = {
    doc: reference,
    collection(name) {
      const filters = []
      let maximum = Infinity
      const query = {
        where(field, operator, value) {
          filters.push({ field, operator, value })
          return query
        },
        limit(value) {
          maximum = value
          return query
        },
        async get() {
          const docs = [...documents.entries()]
            .filter(([path]) => path.startsWith(`${name}/`) && path.split('/').length === 2)
            .filter(([, value]) => filters.every((filter) =>
              filter.operator === '==' && value?.[filter.field] === filter.value,
            ))
            .slice(0, maximum)
            .map(([path]) => snapshot(reference(path)))
          return { docs, size: docs.length, empty: docs.length === 0 }
        },
      }
      return query
    },
    async runTransaction(callback) {
      const writes = []
      const transaction = {
        get: async (ref) => snapshot(ref),
        create: (ref, value) => writes.push({ type: 'create', ref, value }),
        update: (ref, value) => writes.push({ type: 'update', ref, value }),
      }
      const result = await callback(transaction)
      writes.forEach(({ type, ref, value }) => {
        if (type === 'create' && documents.has(ref.path)) {
          throw new Error('document already exists')
        }
        documents.set(ref.path, {
          ...(documents.get(ref.path) || {}),
          ...structuredClone(value),
        })
      })
      return result
    },
  }
  return { db, documents }
}

class HttpsError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

function fulfillmentService(memory) {
  return loadWithMocks('../functions/admin/update-order-status.js', {
    '../shared/core': {
      db: memory.db,
      HttpsError,
      onCall: (_options, handler) => handler,
      callableOptions: {},
      requireAdmin: (request) => {
        if (request.auth?.token?.admin !== true) {
          throw new HttpsError('permission-denied', 'Administrator access is required.')
        }
        return request.auth.uid
      },
      cleanObject: (value) => structuredClone(value || {}),
      normalizeOrderItems: (items) => items.map((item) => ({
        productId: String(item.productId),
        ...(item.variantId ? { variantId: String(item.variantId) } : {}),
        qty: Number(item.qty || item.quantity),
      })),
      inventoryForItem: (product, item) => item.variantId
        ? product.variants?.find((variant) => String(variant.id) === String(item.variantId)) || null
        : product,
      syncVariantReservedStock: (product) => {
        product.reservedStock = (product.variants || []).reduce(
          (sum, variant) => sum + Number(variant.reservedStock || 0),
          0,
        )
        return product
      },
      indiaOrderMoment: () => ({
        timestamp: '2026-11-30T12:00:00.000Z',
        date: '2026-11-30',
        time: '5:30 PM',
      }),
    },
    '../payments/cashfree-secrets': {
      cashfreeClientId: {},
      cashfreeClientSecret: {},
    },
    '../payments/cashfree-api': { getCashfreePayments: async () => [] },
    '../payments/cashfree-settlement': { reconcileVerifiedCashfreePayment: async () => ({}) },
    '../payments/payment-resolution': { cashfreePaymentResolution: () => 'unpaid' },
    '../payments/coupon-reservations': {
      loadCouponReservation: async () => ({ active: false }),
      releaseCouponReservation: () => false,
    },
  }).updateOrderStatusHandler
}

function inventoryAdjustmentService(memory) {
  return loadWithMocks('../functions/admin/adjust-inventory.js', {
    '../shared/core': {
      db: memory.db,
      HttpsError,
      onCall: (_options, handler) => handler,
      callableOptions: {},
      requireAdmin: (request) => {
        if (request.auth?.token?.admin !== true) {
          throw new HttpsError('permission-denied', 'Administrator access is required.')
        }
        return request.auth.uid
      },
      cleanObject: (value) => structuredClone(value || {}),
    },
  }).adjustInventoryHandler
}

function refundInventoryAuditService(memory) {
  return loadWithMocks('../functions/admin/audit-refund-inventory.js', {
    '../shared/core': {
      db: memory.db,
      HttpsError,
      onCall: (_options, handler) => handler,
      callableOptions: {},
      requireAdmin: (request) => {
        if (request.auth?.token?.admin !== true) {
          throw new HttpsError('permission-denied', 'Administrator access is required.')
        }
        return request.auth.uid
      },
    },
  }).auditRefundInventoryHandler
}

const adminRequest = (data) => ({
  auth: { uid: 'admin-1', token: { admin: true } },
  data,
})

test('paid variant inventory is fulfilled atomically and only once', async () => {
  const memory = memoryFirestore({
    'orders/order-1': {
      status: 'Confirmed',
      paymentStatus: 'Paid',
      paymentMethod: 'Cashfree',
      inventoryState: 'reserved',
      items: [{ productId: 'product-1', variantId: 'variant-a', qty: 2 }],
      statusHistory: [],
    },
    'products/product-1': {
      name: 'Variant product',
      stock: 8,
      reservedStock: 2,
      variants: [
        { id: 'variant-a', name: 'A', sku: 'A', stock: 5, reservedStock: 2 },
        { id: 'variant-b', name: 'B', sku: 'B', stock: 3, reservedStock: 0 },
      ],
    },
  })
  const handler = fulfillmentService(memory)
  await handler(adminRequest({ orderId: 'order-1', status: 'Shipped' }))
  await handler(adminRequest({ orderId: 'order-1', status: 'Shipped' }))

  const product = memory.documents.get('products/product-1')
  assert.equal(product.variants[0].stock, 3)
  assert.equal(product.variants[0].reservedStock, 0)
  assert.equal(product.variants[1].stock, 3)
  assert.equal(product.stock, 6)
  assert.equal(product.reservedStock, 0)
  assert.equal(memory.documents.get('orders/order-1').inventoryState, 'fulfilled')
  assert.equal(
    [...memory.documents.keys()].filter((path) => path.startsWith('inventoryHistory/')).length,
    1,
  )
})

test('unpaid and refund-pending orders cannot enter shipment', async () => {
  for (const paymentStatus of ['Pending', 'Refund Pending', 'Refunded']) {
    const memory = memoryFirestore({
      'orders/order-blocked': {
        status: 'Confirmed',
        paymentStatus,
        paymentMethod: 'Cashfree',
        inventoryState: 'reserved',
        items: [{ productId: 'product-1', qty: 1 }],
      },
      'products/product-1': { stock: 5, reservedStock: 1 },
    })
    await assert.rejects(
      fulfillmentService(memory)(adminRequest({ orderId: 'order-blocked', status: 'Shipped' })),
      (error) => error.code === 'failed-precondition',
    )
    assert.equal(memory.documents.get('products/product-1').stock, 5)
    assert.equal(memory.documents.get('products/product-1').reservedStock, 1)
  }
})

test('missing products and insufficient reservations abort the whole transition', async () => {
  const missing = memoryFirestore({
    'orders/order-missing': {
      status: 'Confirmed', paymentStatus: 'Paid', inventoryState: 'reserved',
      items: [{ productId: 'missing-product', qty: 1 }],
    },
  })
  await assert.rejects(
    fulfillmentService(missing)(adminRequest({ orderId: 'order-missing', status: 'Shipped' })),
    (error) => error.code === 'data-loss',
  )
  assert.equal(missing.documents.get('orders/order-missing').status, 'Confirmed')

  const insufficient = memoryFirestore({
    'orders/order-insufficient': {
      status: 'Confirmed', paymentStatus: 'Paid', inventoryState: 'reserved',
      items: [{ productId: 'product-1', qty: 2 }],
    },
    'products/product-1': { stock: 5, reservedStock: 1 },
  })
  await assert.rejects(
    fulfillmentService(insufficient)(adminRequest({ orderId: 'order-insufficient', status: 'Shipped' })),
    (error) => error.code === 'failed-precondition',
  )
  assert.equal(insufficient.documents.get('products/product-1').stock, 5)
  assert.equal(insufficient.documents.get('orders/order-insufficient').status, 'Confirmed')

  const missingVariant = memoryFirestore({
    'orders/order-missing-variant': {
      status: 'Confirmed', paymentStatus: 'Paid', inventoryState: 'reserved',
      items: [{ productId: 'product-variant', variantId: 'variant-missing', qty: 1 }],
    },
    'products/product-variant': {
      stock: 5,
      reservedStock: 1,
      variants: [{ id: 'variant-present', stock: 5, reservedStock: 1 }],
    },
  })
  await assert.rejects(
    fulfillmentService(missingVariant)(adminRequest({
      orderId: 'order-missing-variant',
      status: 'Shipped',
    })),
    (error) => error.code === 'data-loss',
  )
  assert.equal(missingVariant.documents.get('products/product-variant').stock, 5)
  assert.equal(missingVariant.documents.get('orders/order-missing-variant').status, 'Confirmed')
})

test('delivered returns restock sellable items and do not restore damaged items', async () => {
  for (const [disposition, expectedStock, expectedState] of [
    ['restock', 5, 'returned_restocked'],
    ['damaged', 4, 'returned_damaged'],
  ]) {
    const memory = memoryFirestore({
      'orders/order-return': {
        status: 'Delivered',
        paymentStatus: 'Paid',
        inventoryState: 'fulfilled',
        items: [{ productId: 'product-1', qty: 1 }],
        statusHistory: [],
      },
      'products/product-1': { stock: 4, reservedStock: 0 },
    })
    await fulfillmentService(memory)(adminRequest({
      orderId: 'order-return',
      status: 'Returned',
      options: { returnDisposition: disposition },
    }))
    assert.equal(memory.documents.get('products/product-1').stock, expectedStock)
    assert.equal(memory.documents.get('orders/order-return').inventoryState, expectedState)
  }
})

test('the callable rejects callers without the admin custom claim', async () => {
  const memory = memoryFirestore({})
  await assert.rejects(
    fulfillmentService(memory)({ auth: { uid: 'user-1', token: {} }, data: {} }),
    (error) => error.code === 'permission-denied',
  )
})

test('manual inventory adjustment is atomic, idempotent, and preserves reservations', async () => {
  const memory = memoryFirestore({
    'products/product-adjust': {
      name: 'Adjusted product',
      sku: 'ADJUST-1',
      stock: 8,
      reservedStock: 3,
    },
  })
  const handler = inventoryAdjustmentService(memory)
  const request = adminRequest({
    productId: 'product-adjust',
    requestId: 'adjustment-request-1',
    adjustment: { type: 'remove', quantity: 4, note: 'Damaged stock' },
  })

  await handler(request)
  await handler(request)

  assert.equal(memory.documents.get('products/product-adjust').stock, 4)
  assert.equal(memory.documents.get('products/product-adjust').reservedStock, 3)
  assert.equal(
    [...memory.documents.keys()].filter((path) => path.startsWith('inventoryHistory/')).length,
    1,
  )
  await assert.rejects(
    handler(adminRequest({
      productId: 'product-adjust',
      requestId: 'adjustment-request-2',
      adjustment: { type: 'remove', quantity: 2 },
    })),
    (error) => error.code === 'failed-precondition',
  )
  assert.equal(memory.documents.get('products/product-adjust').stock, 4)
})

test('historical refund inventory audit reports inconsistencies without writing', async () => {
  const memory = memoryFirestore({
    'refunds/refund-audit': {
      orderId: 'order-audit',
      providerStatus: 'SUCCESS',
      refundScope: 'full-primary-payment',
      inventoryReconciliation: 'released-with-issues',
    },
    'orders/order-audit': {
      status: 'Refunded',
      paymentStatus: 'Refunded',
      inventoryState: 'reserved',
    },
  })
  const before = structuredClone([...memory.documents.entries()])
  const result = await refundInventoryAuditService(memory)(adminRequest({ limit: 50 }))
  assert.equal(result.readOnly, true)
  assert.equal(result.issueCount, 2)
  assert.deepEqual([...memory.documents.entries()], before)
})
