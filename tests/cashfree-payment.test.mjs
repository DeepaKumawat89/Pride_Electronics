import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import Module from 'node:module'
import { test } from 'node:test'
import {
  getCashfreePaymentOutcome,
  recoverPendingCashfreePayments,
  runCashfreeCheckout,
} from '../src/user/utils/cashfreeCheckout.js'

const require = createRequire(import.meta.url)
const testWebhookSecret = 'cashfree-webhook-test-secret'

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

function createMemoryFirestore(seed = {}) {
  const documents = new Map(Object.entries(seed))
  const snapshotFor = (reference) => {
    const value = documents.get(reference.path)
    return {
      id: reference.id,
      ref: reference,
      exists: value !== undefined,
      data: () => value === undefined ? undefined : structuredClone(value),
    }
  }
  const referenceFor = (path) => {
    const reference = { path, id: path.split('/').at(-1) }
    reference.get = async () => snapshotFor(reference)
    return reference
  }
  const db = {
    doc: referenceFor,
    collection(name) {
      return {
        doc: (id = 'generated') => referenceFor(`${name}/${id}`),
        where() {
          return { get: async () => ({ docs: [] }) }
        },
      }
    },
    async runTransaction(callback) {
      const writes = []
      const transaction = {
        get: async (reference) => snapshotFor(reference),
        create: (reference, value) => writes.push({ type: 'create', reference, value }),
        update: (reference, value) => writes.push({ type: 'update', reference, value }),
        set: (reference, value) => writes.push({ type: 'set', reference, value }),
      }
      const result = await callback(transaction)
      for (const write of writes) {
        const previous = documents.get(write.reference.path) || {}
        if (write.type === 'create' && documents.has(write.reference.path)) {
          throw new Error('document already exists')
        }
        documents.set(write.reference.path, { ...previous, ...structuredClone(write.value) })
      }
      return result
    },
  }
  return { db, documents }
}

function loadRefundService(memory) {
  return loadWithMocks('../functions/payments/cashfree-refund-service.js', {
    '../shared/core': {
      db: memory.db,
      cleanObject: (value) => structuredClone(value || {}),
      indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }),
      normalizeOrderItems: (items) => items.map((item) => ({
        productId: String(item.productId),
        ...(item.variantId ? { variantId: String(item.variantId) } : {}),
        qty: Number(item.qty || item.quantity),
      })),
      inventoryForItem: (product, item) => item.variantId
        ? product.variants?.find((variant) => String(variant.id) === String(item.variantId)) || null
        : product,
      syncVariantReservedStock: (product) => {
        if (Array.isArray(product.variants) && product.variants.length) {
          product.reservedStock = product.variants.reduce(
            (sum, variant) => sum + Number(variant.reservedStock || 0),
            0,
          )
        }
        return product
      },
      inventoryUpdateFor: (product, updatedAt) => (
        Array.isArray(product.variants) && product.variants.length
          ? { variants: product.variants, reservedStock: product.reservedStock, updatedAt }
          : { reservedStock: product.reservedStock, updatedAt }
      ),
    },
    './cashfree-secrets': {},
    './cashfree-api': {},
    './coupon-reservations': {
      loadCouponReservation: async (transaction, orderId) => {
        const reference = memory.db.doc(`couponReservations/${orderId}`)
        const snapshot = await transaction.get(reference)
        const reservation = snapshot.data() || {}
        return {
          active: snapshot.exists && reservation.status === 'reserved',
          reference,
          reservation,
        }
      },
      releaseCouponReservation: (transaction, state, now) => {
        if (!state.active) return false
        transaction.update(state.reference, { status: 'released', releasedAt: now, updatedAt: now })
        return true
      },
    },
  })
}

function makeWebhookRequest(payload, { validSignature = true } = {}) {
  const rawBody = Buffer.from(JSON.stringify(payload))
  const timestamp = '1760000000'
  const signature = createHmac('sha256', testWebhookSecret)
    .update(timestamp)
    .update(rawBody)
    .digest('base64')
  const headers = {
    'x-webhook-signature': validSignature ? signature : 'invalid',
    'x-webhook-timestamp': timestamp,
    'content-type': 'application/json',
  }
  return {
    method: 'POST',
    rawBody,
    get: (name) => headers[String(name).toLowerCase()],
  }
}

function makeResponse() {
  return {
    code: null,
    body: null,
    status(code) { this.code = code; return this },
    send(body) { this.body = body; return this },
  }
}

function loadWebhook({ payments = [] } = {}) {
  let reconciledPayment = null
  let providerLookups = 0
  const orderReference = { id: 'order-1', path: 'orders/order-1' }
  const { cashfreePaymentWebhookHandler } = loadWithMocks(
    '../functions/payments/cashfree-webhook.js',
    {
      '../shared/core': {
        db: {
          collection: () => ({
            where() { return this },
            limit() { return this },
            get: async () => ({ empty: false, docs: [{ ref: orderReference }] }),
          }),
          doc: (path) => ({ path, id: path.split('/').at(-1) }),
        },
        onRequest: (_options, handler) => handler,
        region: 'asia-south1',
      },
      './cashfree-secrets': {
        cashfreeClientId: { value: () => 'test-client-id' },
        cashfreeClientSecret: { value: () => testWebhookSecret },
      },
      './cashfree-api': {
        getCashfreePayments: async () => { providerLookups += 1; return payments },
      },
      './cashfree-settlement': {
        reconcileVerifiedCashfreePayment: async (args) => { reconciledPayment = args.payment },
      },
      './cashfree-refund-service': {
        SUPPORTED_REFUND_STATUSES: new Set([
          'PENDING', 'PENDING_APPROVAL', 'ONHOLD', 'PROCESSING', 'SUCCESS',
          'FAILED', 'CANCELLED', 'REJECTED', 'REQUEST_FAILED',
        ]),
        reconcileCashfreeRefundWebhook: async () => ({}),
      },
    },
  )
  return {
    cashfreePaymentWebhookHandler,
    get reconciledPayment() { return reconciledPayment },
    get providerLookups() { return providerLookups },
  }
}

test('Cashfree checkout confirms only the server-reconciled paid state', async () => {
  const result = await runCashfreeCheckout({
    order: { clientRequestId: 'req-a' },
    createOrder: async () => ({
      order: { id: 'order-a', status: 'Pending', paymentStatus: 'Pending' },
      paymentSessionId: 'session-a',
    }),
    openCheckout: async () => ({ paymentOutcome: 'SUCCESS' }),
    verifyPayment: async () => ({
      verified: true,
      order: { id: 'order-a', status: 'Confirmed', paymentStatus: 'Paid' },
    }),
  })
  assert.equal(result.outcome, 'paid')
  assert.equal(result.order.status, 'Confirmed')
})

test('interrupted pending payments are recovered through backend verification once per state', async () => {
  const attempts = new Set()
  let calls = 0
  const orders = [{
    id: 'order-recovery',
    status: 'Pending',
    paymentStatus: 'Pending',
    paymentMethod: 'Cashfree',
    cashfreeOrderId: 'provider-recovery',
    updatedAt: '2026-11-30T10:00:00.000Z',
  }]
  const verifyPayment = async (orderId) => {
    calls += 1
    return { order: { ...orders[0], id: orderId, status: 'Confirmed', paymentStatus: 'Paid' } }
  }
  const first = await recoverPendingCashfreePayments({
    orders,
    verifyPayment,
    attemptedKeys: attempts,
  })
  const repeated = await recoverPendingCashfreePayments({
    orders,
    verifyPayment,
    attemptedKeys: attempts,
  })
  assert.equal(calls, 1)
  assert.equal(first[0].paymentStatus, 'Paid')
  assert.deepEqual(repeated, [])
})

test('Cashfree modal failure still reconciles a payment that may have been charged', async () => {
  let verificationCalls = 0
  const result = await runCashfreeCheckout({
    order: { clientRequestId: 'req-b' },
    createOrder: async () => ({ order: { id: 'order-b', paymentStatus: 'Pending' }, paymentSessionId: 'session-b' }),
    openCheckout: async () => { throw new Error('browser response lost') },
    verifyPayment: async () => {
      verificationCalls += 1
      return { order: { id: 'order-b', status: 'Confirmed', paymentStatus: 'Paid' } }
    },
  })
  assert.equal(verificationCalls, 1)
  assert.equal(result.outcome, 'paid')
  assert.ok(result.checkoutError)
})

test('Cashfree verification outage leaves the order pending after an interrupted checkout', async () => {
  const result = await runCashfreeCheckout({
    order: { clientRequestId: 'req-c' },
    createOrder: async () => ({ order: { id: 'order-c', paymentStatus: 'Pending' }, paymentSessionId: 'session-c' }),
    openCheckout: async () => { throw new Error('modal timed out') },
    verifyPayment: async () => { throw new Error('network unavailable') },
  })
  assert.equal(result.outcome, 'pending')
  assert.equal(result.order.paymentStatus, 'Pending')
  assert.ok(result.verificationError)
})

test('a verification timeout leaves a recoverable pending order', async () => {
  const result = await runCashfreeCheckout({
    order: { clientRequestId: 'req-timeout' },
    createOrder: async () => ({ order: { id: 'order-timeout', paymentStatus: 'Pending' }, paymentSessionId: 'session-timeout' }),
    openCheckout: async () => undefined,
    verifyPayment: () => new Promise(() => {}),
    verificationTimeoutMs: 5,
  })
  assert.equal(result.outcome, 'pending')
  assert.match(result.verificationError.message, /timed out/)
})

test('Cashfree failed and user-dropped payments are never presented as successful', async () => {
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Failed' }), 'failed')
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Cancelled' }), 'failed')
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Pending' }), 'pending')
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Refunded', status: 'Refunded' }), 'refunded')
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Partially Refunded' }), 'partially_refunded')
  assert.equal(getCashfreePaymentOutcome({ paymentStatus: 'Paid', status: 'Cancelled' }), 'refund_pending')
})

test('a verified generic Cashfree dashboard probe is acknowledged without processing a payment', async () => {
  const webhook = loadWebhook()
  const request = makeWebhookRequest({ type: 'WEBHOOK', data: { order: {}, payment: {} } })
  const response = makeResponse()
  await webhook.cashfreePaymentWebhookHandler(request, response)
  assert.equal(response.code, 200)
  assert.equal(webhook.providerLookups, 0)
  assert.equal(webhook.reconciledPayment, null)
})

test('an unsigned generic probe is rejected before the probe acknowledgement', async () => {
  const webhook = loadWebhook()
  const response = makeResponse()
  await webhook.cashfreePaymentWebhookHandler(
    makeWebhookRequest({ type: 'WEBHOOK' }, { validSignature: false }),
    response,
  )
  assert.equal(response.code, 401)
  assert.equal(webhook.providerLookups, 0)
})

test('a signed real payment event is confirmed only after provider status lookup', async () => {
  const verifiedPayment = {
    cf_payment_id: 'cf-pay-test',
    payment_status: 'SUCCESS',
    payment_amount: 100,
    payment_currency: 'INR',
  }
  const webhook = loadWebhook({ payments: [verifiedPayment] })
  const response = makeResponse()
  await webhook.cashfreePaymentWebhookHandler(
    makeWebhookRequest({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: 'provider-order' },
        payment: { cf_payment_id: 'cf-pay-test', payment_status: 'SUCCESS' },
      },
    }),
    response,
  )
  assert.equal(response.code, 200)
  assert.equal(webhook.providerLookups, 1)
  assert.equal(webhook.reconciledPayment, verifiedPayment)
})

test('a failed Cashfree webhook is reconciled from provider status without confirming the order', async () => {
  const failedPayment = {
    cf_payment_id: 'cf-pay-failed',
    payment_status: 'FAILED',
    payment_amount: 100,
    payment_currency: 'INR',
  }
  const webhook = loadWebhook({ payments: [failedPayment] })
  const response = makeResponse()
  await webhook.cashfreePaymentWebhookHandler(
    makeWebhookRequest({
      type: 'PAYMENT_FAILED_WEBHOOK',
      data: {
        order: { order_id: 'provider-order' },
        payment: { cf_payment_id: 'cf-pay-failed', payment_status: 'FAILED' },
      },
    }),
    response,
  )
  assert.equal(response.code, 200)
  assert.equal(webhook.reconciledPayment, failedPayment)
})

test('duplicate verified payment events settle the order only once', async () => {
  const memory = createMemoryFirestore({
    'orders/order-1': {
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order',
      userId: 'user-1',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [],
    },
  })
  const settlement = loadWithMocks('../functions/payments/cashfree-settlement.js', {
    '../shared/core': {
      db: memory.db,
      FieldValue: { increment: (amount) => ({ increment: amount }) },
      cleanObject: (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)),
      indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }),
      removePurchasedCartItems: (items) => items,
    },
    './coupon-reservations': {
      loadCouponReservation: async () => ({ active: false }),
      confirmCouponReservation: () => true,
    },
  })
  const args = {
    orderReference: memory.db.doc('orders/order-1'),
    providerOrderId: 'provider-order',
    payment: {
      cf_payment_id: 'cf-pay-1',
      payment_status: 'SUCCESS',
      payment_amount: 100,
      payment_currency: 'INR',
      payment_time: '2026-01-01T12:00:00Z',
    },
  }
  const first = await settlement.applyVerifiedCashfreePayment(args)
  const duplicate = await settlement.applyVerifiedCashfreePayment(args)
  assert.equal(first.duplicateEvent, false)
  assert.equal(duplicate.duplicateEvent, true)
  assert.equal(memory.documents.get('orders/order-1').status, 'Confirmed')
  assert.equal(memory.documents.get('orders/order-1').paymentStatus, 'Paid')
  assert.equal([...memory.documents.keys()].filter((key) => key.startsWith('cashfreeWebhookEvents/')).length, 1)
})

test('payment initiated after the application deadline is not fulfilled and requires refund', async () => {
  const memory = createMemoryFirestore({
    'orders/order-late': {
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order-late',
      paymentExpiresAt: '2026-01-01T12:15:00.000Z',
      cashfreeOrderExpiresAt: '2026-01-01T12:16:00.000Z',
      userId: 'user-1',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [],
    },
  })
  let couponConfirmed = false
  const settlement = loadWithMocks('../functions/payments/cashfree-settlement.js', {
    '../shared/core': {
      db: memory.db,
      FieldValue: { increment: (amount) => ({ increment: amount }) },
      cleanObject: (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)),
      indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:15' }),
      removePurchasedCartItems: (items) => items,
    },
    './coupon-reservations': {
      loadCouponReservation: async () => ({ active: true }),
      confirmCouponReservation: () => { couponConfirmed = true },
    },
  })
  const args = {
    orderReference: memory.db.doc('orders/order-late'),
    providerOrderId: 'provider-order-late',
    payment: {
      cf_payment_id: 'cf-pay-late',
      payment_status: 'SUCCESS',
      payment_amount: 100,
      payment_currency: 'INR',
      payment_time: '2026-01-01T12:15:00.000Z',
    },
  }
  const first = await settlement.applyVerifiedCashfreePayment(args)
  const duplicate = await settlement.applyVerifiedCashfreePayment(args)
  const savedOrder = memory.documents.get('orders/order-late')
  assert.equal(first.requiresRefund, true)
  assert.equal(duplicate.requiresRefund, true)
  assert.equal(savedOrder.status, 'Pending')
  assert.equal(savedOrder.inventoryState, 'reserved')
  assert.equal(savedOrder.paymentExpiresAt, '2026-01-01T12:15:00.000Z')
  assert.equal(couponConfirmed, false)
  assert.match(savedOrder.paymentException, /after the application deadline/)
})

test('Cashfree application and provider deadlines are fixed at 15 and 16 minutes', () => {
  const {
    CASHFREE_APPLICATION_TTL_MS,
    CASHFREE_PROVIDER_TTL_MS,
  } = require('../functions/payments/cashfree-api.js')
  assert.equal(CASHFREE_APPLICATION_TTL_MS, 15 * 60 * 1000)
  assert.equal(CASHFREE_PROVIDER_TTL_MS, 16 * 60 * 1000)
})

test('failed verified payment does not confirm the order', async () => {
  const memory = createMemoryFirestore({
    'orders/order-failed': {
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order-failed',
      userId: 'user-missing',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [],
    },
  })
  const settlement = loadWithMocks('../functions/payments/cashfree-settlement.js', {
    '../shared/core': {
      db: memory.db,
      FieldValue: { increment: (amount) => ({ increment: amount }) },
      cleanObject: (value) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)),
      indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }),
      removePurchasedCartItems: (items) => items,
    },
    './coupon-reservations': {
      loadCouponReservation: async () => ({ active: false }),
      confirmCouponReservation: () => true,
    },
  })
  await settlement.applyVerifiedCashfreePayment({
    orderReference: memory.db.doc('orders/order-failed'),
    providerOrderId: 'provider-order-failed',
    payment: {
      cf_payment_id: 'cf-pay-failed',
      payment_status: 'FAILED',
      payment_amount: 100,
      payment_currency: 'INR',
    },
  })
  assert.equal(memory.documents.get('orders/order-failed').status, 'Pending')
  assert.equal(memory.documents.get('orders/order-failed').paymentStatus, 'Failed')
})

test('customer cancellation refuses to release a pending or unknown Cashfree payment', async () => {
  for (const status of ['PENDING', 'PROCESSING', 'UNRECOGNIZED']) {
    let transactionCalls = 0
    const order = {
      id: 'order-cancel',
      userId: 'user-1',
      status: 'Pending',
      paymentStatus: 'Pending',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order',
      inventoryState: 'reserved',
      items: [],
    }
    const orderReference = {
      id: order.id,
      get: async () => ({ exists: true, data: () => order }),
    }
    const handler = loadWithMocks('../functions/orders/cancel-order.js', {
      '../shared/core': {
        db: {
          doc: () => orderReference,
          runTransaction: async () => { transactionCalls += 1 },
        },
        HttpsError: class HttpsError extends Error {
          constructor(code, message) { super(message); this.code = code }
        },
        onCall: (_options, callback) => callback,
        callableOptions: {},
        requireActiveCustomer: async () => 'user-1',
        assertOwnedOrder: (snapshot) => snapshot.data(),
      },
      '../payments/cashfree-secrets': {
        cashfreeClientId: {}, cashfreeClientSecret: {},
      },
      '../payments/cashfree-api': {
        getCashfreePayments: async () => [{ cf_payment_id: 'payment-1', payment_status: status }],
      },
      '../payments/cashfree-settlement': {
        reconcileVerifiedCashfreePayment: async () => ({}),
      },
      '../payments/coupon-reservations': {
        loadCouponReservation: async () => ({ active: false }),
        releaseCouponReservation: () => true,
      },
      '../payments/payment-resolution': require('../functions/payments/payment-resolution.js'),
    }).cancelOrderHandler

    await assert.rejects(
      handler({ data: { orderId: order.id } }),
      /still resolving this payment/,
    )
    assert.equal(transactionCalls, 0)
  }
})

test('Cashfree create-order retries reuse the exact idempotent request after a lost response', async () => {
  const orderReference = { id: 'user-1_req-order', path: 'orders/user-1_req-order' }
  const applicationExpiry = new Date(Date.now() + 15 * 60 * 1000).toISOString()
  const orderDocument = {
    status: 'Pending',
    paymentMethod: 'Cashfree',
    cashfreeOrderId: '',
    paymentExpiresAt: applicationExpiry,
  }
  const orderDb = {
    doc(path) {
      const ref = { id: path.split('/').at(-1), path }
      if (path === orderReference.path) return orderReference
      if (path === 'users/user-1') {
        return { ...ref, get: async () => ({ exists: true, data: () => ({ phone: '9876543210' }) }) }
      }
      return ref
    },
    async runTransaction(callback) {
      const updates = []
      const result = await callback({
        get: async (reference) => ({
          exists: reference.path === orderReference.path,
          data: () => ({ ...orderDocument }),
        }),
        update: (_reference, value) => updates.push(value),
      })
      updates.forEach((value) => Object.assign(orderDocument, value))
      return result
    },
  }
  const { createCashfreePaymentOrder, cashfreePaymentsAllowRetry } = loadWithMocks('../functions/payments/cashfree-create-order.js', {
    '../shared/core': { db: orderDb },
    './cashfree-secrets': {
      cashfreeClientId: { value: () => 'mock-id' },
      cashfreeClientSecret: { value: () => 'mock-secret' },
      cashfreeWebhookUrl: { value: () => 'https://example.test/cashfree-webhook' },
    },
    './cashfree-api': {
      CASHFREE_API: 'https://api.cashfree.com/pg',
      CASHFREE_API_VERSION: '2026-01-01',
      CASHFREE_PROVIDER_TTL_MS: 16 * 60 * 1000,
      getCashfreePayments: async () => [],
    },
    './cashfree-settlement': {
      reconcileVerifiedCashfreePayment: async () => ({}),
    },
  })
  const requests = []
  const originalFetch = globalThis.fetch
  let call = 0
  let firstRequestStartedAt = 0
  globalThis.fetch = async (_url, options) => {
    if (!firstRequestStartedAt) firstRequestStartedAt = Date.now()
    requests.push({ headers: { ...options.headers }, body: JSON.parse(options.body) })
    call += 1
    if (call === 1) throw new Error('mocked response loss')
    return {
      ok: true,
      status: 200,
      json: async () => ({
        order_id: JSON.parse(options.body).order_id,
        order_status: 'ACTIVE',
        payment_session_id: 'mock-session',
        order_expiry_time: JSON.parse(options.body).order_expiry_time,
      }),
    }
  }
  const order = {
    id: orderReference.id,
    status: 'Pending',
    paymentStatus: 'Pending',
    paymentMethod: 'Cashfree',
    paymentExpiresAt: orderDocument.paymentExpiresAt,
    totalPaise: 10000,
    orderNumber: 'PC-TEST-1',
    customer: 'Test customer',
    email: 'test@example.test',
    shippingAddress: { phone: '9876543210' },
  }
  const args = {
    order,
    uid: 'user-1',
    authUser: { displayName: 'Test customer', email: 'test@example.test' },
  }
  try {
    await assert.rejects(createCashfreePaymentOrder(args), /could not be reached/)
    const retry = await createCashfreePaymentOrder(args)
    assert.equal(retry.paymentSessionId, 'mock-session')
    assert.equal(requests.length, 2)
    assert.equal(requests[0].headers['x-idempotency-key'], requests[1].headers['x-idempotency-key'])
    assert.deepEqual(requests[0].body, requests[1].body)
    assert.equal(orderDocument.paymentExpiresAt, applicationExpiry)
    assert.equal(orderDocument.cashfreeOrderExpiresAt, requests[0].body.order_expiry_time)
    assert.ok(Date.parse(orderDocument.cashfreeOrderExpiresAt) > Date.parse(applicationExpiry))
    assert.ok(Date.parse(orderDocument.cashfreeOrderExpiresAt) >= firstRequestStartedAt + 16 * 60 * 1000 - 1000)
    assert.ok(Date.parse(orderDocument.cashfreeOrderExpiresAt) <= firstRequestStartedAt + 16 * 60 * 1000 + 1000)
    assert.equal(orderDocument.cashfreeIdempotencyVersion, 'provider-expiry-v3')
    assert.equal(orderDocument.cashfreeIdempotencyKey, requests[0].headers['x-idempotency-key'])
    assert.equal(cashfreePaymentsAllowRetry([]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'FAILED' }]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'USER_DROPPED' }]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'PENDING' }]), false)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'UNKNOWN' }]), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('Cashfree create-order reconciles a pre-v3 attempt before allowing a fresh checkout', async () => {
  const orderReference = { id: 'user-1_legacy-order', path: 'orders/user-1_legacy-order' }
  const legacyProviderOrderId = `pc_${createHash('sha256').update(orderReference.id).digest('hex').slice(0, 32)}`
  const orderDocument = {
    id: orderReference.id,
    userId: 'user-1',
    status: 'Pending',
    paymentStatus: 'Pending',
    inventoryState: 'reserved',
    paymentMethod: 'Cashfree',
    cashfreeOrderId: legacyProviderOrderId,
    cashfreeIdempotencyVersion: 'provider-expiry-v2',
    cashfreeOrderExpiresAt: new Date(Date.now() + 60 * 1000).toISOString(),
    paymentExpiresAt: new Date(Date.now() + 14 * 60 * 1000).toISOString(),
    totalPaise: 10000,
    shippingAddress: { phone: '9876543210' },
  }
  let reconciliation = null
  const db = {
    doc(path) {
      if (path === orderReference.path) return orderReference
      if (path === 'users/user-1') {
        return { get: async () => ({ data: () => ({ phone: '9876543210' }) }) }
      }
      return { id: path.split('/').at(-1), path }
    },
    runTransaction: async (callback) => callback({
      get: async () => ({ exists: true, id: orderReference.id, data: () => ({ ...orderDocument }) }),
      update: () => {},
    }),
  }
  const { createCashfreePaymentOrder } = loadWithMocks('../functions/payments/cashfree-create-order.js', {
    '../shared/core': { db },
    './cashfree-secrets': {
      cashfreeClientId: {},
      cashfreeClientSecret: {},
      cashfreeWebhookUrl: { value: () => 'https://example.test/cashfree-webhook' },
    },
    './cashfree-api': {
      CASHFREE_API: 'https://api.cashfree.com/pg',
      CASHFREE_API_VERSION: '2026-01-01',
      CASHFREE_PROVIDER_TTL_MS: 16 * 60 * 1000,
    },
    './cashfree-settlement': { reconcileVerifiedCashfreePayment: async () => ({}) },
    './cashfree-abandonment': {
      resolveAbandonedCashfreeOrder: async (args) => {
        reconciliation = args
        return {
          resolved: true,
          order: {
            ...orderDocument,
            status: 'Cancelled',
            paymentStatus: 'Cancelled',
            inventoryState: 'released',
          },
        }
      },
    },
  })
  const result = await createCashfreePaymentOrder({
    order: orderDocument,
    uid: 'user-1',
    authUser: { displayName: 'Test customer', email: 'test@example.test' },
  })
  assert.equal(reconciliation.terminateActive, true)
  assert.equal(result.order.status, 'Cancelled')
  assert.equal(result.order.inventoryState, 'released')
})

test('scheduled reconciliation terminates an expired Cashfree order without a browser', async () => {
  const order = {
    userId: 'user-1',
    status: 'Pending',
    paymentStatus: 'Pending',
    paymentMethod: 'Cashfree',
    cashfreeOrderId: 'provider-expired',
    paymentExpiresAt: '2020-01-01T00:15:00.000Z',
  }
  const orderReference = { id: 'order-expired', path: 'orders/order-expired' }
  const orderDocument = { id: orderReference.id, ref: orderReference, data: () => order }
  const query = {
    where() { return this },
    orderBy() { return this },
    limit() { return this },
    startAfter() { return this },
    get: async () => ({ empty: false, size: 1, docs: [orderDocument] }),
  }
  let reconciliation = null
  const cleanup = loadWithMocks('../functions/payments/reservation-cleanup.js', {
    'firebase-admin/firestore': { FieldPath: { documentId: () => '__name__' } },
    '../shared/core': { db: { collection: () => query } },
    './cashfree-secrets': {},
    './cashfree-api': {},
    './cashfree-settlement': {},
    './cashfree-refund-service': { reconcilePendingCashfreeRefunds: async () => {} },
    './payment-resolution': { cashfreePaymentsForReconciliation: () => [] },
    './cashfree-abandonment': {
      resolveAbandonedCashfreeOrder: async (args) => { reconciliation = args },
    },
  })
  await cleanup.reconcilePendingCashfreeOrders()
  assert.equal(reconciliation.orderReference, orderReference)
  assert.equal(reconciliation.terminateActive, true)
  assert.equal(reconciliation.expired, true)
})

test('failed or unknown payment statuses keep stock and coupon reservations held', () => {
  const { cashfreePaymentResolution: resolution } = require('../functions/payments/payment-resolution.js')
  assert.equal(resolution([]), 'unpaid')
  assert.equal(resolution([{ payment_status: 'FAILED' }]), 'unpaid')
  assert.equal(resolution([{ payment_status: 'USER_DROPPED' }]), 'unpaid')
  assert.equal(resolution([{ payment_status: 'PENDING' }]), 'unresolved')
  assert.equal(resolution([{ payment_status: 'PROCESSING' }]), 'unresolved')
  assert.equal(resolution([{ payment_status: 'UNRECOGNIZED' }]), 'unresolved')
  assert.equal(resolution([{ payment_status: 'SUCCESS' }]), 'paid')
})

test('coupon reservation release is one-time and does not double decrement usage', async () => {
  const memory = createMemoryFirestore({
    'couponReservations/order-1': { status: 'reserved', couponId: 'coupon-1', userId: 'user-1', code: 'SAVE' },
    'coupons/coupon-1': { reservedUsageCount: 1 },
    'couponUsages/coupon-1_user-1': { count: 0, reservedCount: 1 },
  })
  const coupons = loadWithMocks('../functions/payments/coupon-reservations.js', {
    '../shared/core': { db: memory.db },
  })
  let firstRelease = false
  await memory.db.runTransaction(async (transaction) => {
    const state = await coupons.loadCouponReservation(transaction, 'order-1')
    firstRelease = coupons.releaseCouponReservation(transaction, state, '2026-01-01T00:00:00Z')
  })
  let secondRelease = false
  await memory.db.runTransaction(async (transaction) => {
    const state = await coupons.loadCouponReservation(transaction, 'order-1')
    secondRelease = coupons.releaseCouponReservation(transaction, state, '2026-01-01T00:01:00Z')
  })
  assert.equal(firstRelease, true)
  assert.equal(secondRelease, false)
  assert.equal(memory.documents.get('coupons/coupon-1').reservedUsageCount, 0)
  assert.equal(memory.documents.get('couponUsages/coupon-1_user-1').reservedCount, 0)
})

test('Cashfree refund retries reconcile provider state before creating a second refund', async () => {
  const memory = createMemoryFirestore({
    'orders/order-refund': {
      status: 'Confirmed',
      paymentStatus: 'Paid',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order-refund',
      transactionId: 'cf-pay-refund',
      totalPaise: 10000,
    },
  })
  let providerLookups = 0
  let createCalls = 0
  let providerRefund = null
  let createRequest = null
  const refunds = loadWithMocks('../functions/payments/cashfree-refund-service.js', {
    '../shared/core': { db: memory.db, indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }) },
    './coupon-reservations': {
      loadCouponReservation: async () => ({ active: false }),
      releaseCouponReservation: () => false,
    },
    './cashfree-secrets': {
      cashfreeClientId: { value: () => 'mock-id' },
      cashfreeClientSecret: { value: () => 'mock-secret' },
    },
    './cashfree-api': {
      getCashfreeRefund: async () => {
        providerLookups += 1
        return providerLookups === 1 ? null : providerRefund
      },
      createCashfreeRefund: async (_providerOrderId, request) => {
        createCalls += 1
        createRequest = request
        providerRefund = {
          refund_id: request.refundId,
          cf_refund_id: 'cf-refund-1',
          refund_status: 'PENDING',
        }
        return providerRefund
      },
    },
  })
  const orderReference = memory.db.doc('orders/order-refund')
  const order = memory.documents.get('orders/order-refund')
  const payment = {
    cf_payment_id: 'cf-pay-refund',
    payment_status: 'SUCCESS',
    payment_amount: 100,
    payment_currency: 'INR',
  }
  await refunds.requestVerifiedCashfreeRefund(orderReference, order, payment)
  const secondAttempt = await refunds.requestVerifiedCashfreeRefund(orderReference, order, payment)
  assert.equal(secondAttempt.providerStatus, 'PENDING')
  assert.equal(createCalls, 1)
  assert.equal(providerLookups, 2)
  assert.match(createRequest.refundId, /^pcrf[a-f0-9]{24}$/)
  assert.match(createRequest.idempotencyKey, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/)
})

test('a primary refund cannot race past shipment before return inspection', async () => {
  const memory = createMemoryFirestore({
    'orders/order-shipped-refund': {
      status: 'Shipped',
      paymentStatus: 'Paid',
      paymentMethod: 'Cashfree',
      cashfreeOrderId: 'provider-order-shipped',
      transactionId: 'cf-pay-shipped',
      totalPaise: 10000,
      inventoryState: 'fulfilled',
    },
  })
  const refunds = loadRefundService(memory)
  const orderReference = memory.db.doc('orders/order-shipped-refund')
  await assert.rejects(
    refunds.requestVerifiedCashfreeRefund(
      orderReference,
      memory.documents.get('orders/order-shipped-refund'),
      {
        cf_payment_id: 'cf-pay-shipped',
        payment_status: 'SUCCESS',
        payment_amount: 100,
        payment_currency: 'INR',
      },
    ),
    (error) => error.code === 'refund-return-required',
  )
  assert.equal(
    [...memory.documents.keys()].some((path) => path.startsWith('refunds/')),
    false,
  )
  assert.equal(memory.documents.get('orders/order-shipped-refund').paymentStatus, 'Paid')
})

test('a full pre-shipment refund releases reserved inventory exactly once', async () => {
  const memory = createMemoryFirestore({
    'refunds/refund-inventory': {
      orderId: 'order-inventory',
      paymentId: 'cf-pay-inventory',
      amountPaise: 10000,
      providerStatus: 'PROCESSING',
      status: 'Processing',
    },
    'orders/order-inventory': {
      status: 'Pending',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-inventory',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [{ productId: 'product-1', qty: 2 }],
    },
    'products/product-1': {
      name: 'Test product',
      sku: 'PC-TEST',
      stock: 10,
      reservedStock: 2,
    },
    'couponReservations/order-inventory': {
      status: 'reserved',
      couponId: 'coupon-1',
      userId: 'user-1',
    },
    'couponUsages/coupon-1_user-1': { count: 1, reservedCount: 0 },
  })
  const refunds = loadRefundService(memory)
  const refundReference = memory.db.doc('refunds/refund-inventory')
  const args = {
    refundReference,
    providerRefundId: 'cf-refund-inventory',
    providerStatus: 'SUCCESS',
  }

  await refunds.applyCashfreeRefundStatus(args)
  await refunds.applyCashfreeRefundStatus(args)

  assert.equal(memory.documents.get('products/product-1').stock, 10)
  assert.equal(memory.documents.get('products/product-1').reservedStock, 0)
  assert.equal(memory.documents.get('orders/order-inventory').inventoryState, 'released')
  assert.equal(memory.documents.get('orders/order-inventory').paymentStatus, 'Refunded')
  assert.equal(memory.documents.get('refunds/refund-inventory').inventoryReconciliation, 'released')
  assert.equal(memory.documents.get('couponUsages/coupon-1_user-1').count, 1)
  assert.equal(
    [...memory.documents.keys()].filter((key) => key.startsWith('inventoryHistory/')).length,
    1,
  )
  assert.equal(memory.documents.get('couponReservations/order-inventory').status, 'released')
})

test('partial and post-shipment refunds do not release or restore inventory', async () => {
  const partialMemory = createMemoryFirestore({
    'refunds/refund-partial': {
      orderId: 'order-partial',
      paymentId: 'cf-pay-partial',
      amountPaise: 5000,
      providerStatus: 'PROCESSING',
    },
    'orders/order-partial': {
      status: 'Confirmed',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-partial',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [{ productId: 'product-partial', qty: 1 }],
    },
    'products/product-partial': { stock: 10, reservedStock: 1 },
  })
  await loadRefundService(partialMemory).applyCashfreeRefundStatus({
    refundReference: partialMemory.db.doc('refunds/refund-partial'),
    providerRefundId: 'cf-refund-partial',
    providerStatus: 'SUCCESS',
  })
  assert.equal(partialMemory.documents.get('products/product-partial').reservedStock, 1)
  assert.equal(partialMemory.documents.get('orders/order-partial').inventoryState, 'reserved')
  assert.equal(partialMemory.documents.get('orders/order-partial').status, 'Confirmed')
  assert.equal(partialMemory.documents.get('orders/order-partial').paymentStatus, 'Partially Refunded')

  const shippedMemory = createMemoryFirestore({
    'refunds/refund-shipped': {
      orderId: 'order-shipped',
      paymentId: 'cf-pay-shipped',
      amountPaise: 10000,
      providerStatus: 'PROCESSING',
    },
    'orders/order-shipped': {
      status: 'Shipped',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-shipped',
      totalPaise: 10000,
      inventoryState: 'fulfilled',
      items: [{ productId: 'product-shipped', qty: 2 }],
    },
    'products/product-shipped': { stock: 8, reservedStock: 0 },
  })
  await loadRefundService(shippedMemory).applyCashfreeRefundStatus({
    refundReference: shippedMemory.db.doc('refunds/refund-shipped'),
    providerRefundId: 'cf-refund-shipped',
    providerStatus: 'SUCCESS',
  })
  assert.equal(shippedMemory.documents.get('products/product-shipped').stock, 8)
  assert.equal(shippedMemory.documents.get('products/product-shipped').reservedStock, 0)
  assert.equal(shippedMemory.documents.get('orders/order-shipped').inventoryState, 'fulfilled')
  assert.equal(
    [...shippedMemory.documents.keys()].filter((key) => key.startsWith('inventoryHistory/')).length,
    0,
  )
})

test('pending and failed refunds keep pre-shipment inventory reserved', async () => {
  const memory = createMemoryFirestore({
    'refunds/refund-failed': {
      orderId: 'order-failed-refund',
      paymentId: 'cf-pay-failed-refund',
      amountPaise: 10000,
      providerStatus: 'PROCESSING',
    },
    'orders/order-failed-refund': {
      status: 'Confirmed',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-failed-refund',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [{ productId: 'product-failed-refund', qty: 1 }],
    },
    'products/product-failed-refund': { stock: 10, reservedStock: 1 },
  })
  const refunds = loadRefundService(memory)
  const refundReference = memory.db.doc('refunds/refund-failed')
  await refunds.applyCashfreeRefundStatus({
    refundReference,
    providerRefundId: 'cf-refund-failed',
    providerStatus: 'PENDING',
  })
  assert.equal(memory.documents.get('products/product-failed-refund').reservedStock, 1)
  assert.equal(memory.documents.get('refunds/refund-failed').inventoryReconciliation, 'pending')

  await refunds.applyCashfreeRefundStatus({
    refundReference,
    providerRefundId: 'cf-refund-failed',
    providerStatus: 'FAILED',
  })
  assert.equal(memory.documents.get('products/product-failed-refund').reservedStock, 1)
  assert.equal(memory.documents.get('orders/order-failed-refund').inventoryState, 'reserved')
  assert.equal(memory.documents.get('orders/order-failed-refund').paymentStatus, 'Refund Action Required')
  assert.equal(memory.documents.get('refunds/refund-failed').inventoryReconciliation, 'not-released')
})

test('a duplicate-payment refund does not change the primary order inventory', async () => {
  const memory = createMemoryFirestore({
    'refunds/refund-duplicate-payment': {
      orderId: 'order-duplicate-payment',
      paymentId: 'cf-pay-extra',
      amountPaise: 10000,
      providerStatus: 'PROCESSING',
    },
    'orders/order-duplicate-payment': {
      status: 'Confirmed',
      paymentStatus: 'Paid',
      transactionId: 'cf-pay-primary',
      totalPaise: 10000,
      inventoryState: 'reserved',
      items: [{ productId: 'product-duplicate-payment', qty: 1 }],
    },
    'products/product-duplicate-payment': { stock: 10, reservedStock: 1 },
  })
  await loadRefundService(memory).applyCashfreeRefundStatus({
    refundReference: memory.db.doc('refunds/refund-duplicate-payment'),
    providerRefundId: 'cf-refund-duplicate-payment',
    providerStatus: 'SUCCESS',
  })
  assert.equal(memory.documents.get('orders/order-duplicate-payment').paymentStatus, 'Paid')
  assert.equal(memory.documents.get('orders/order-duplicate-payment').inventoryState, 'reserved')
  assert.equal(memory.documents.get('products/product-duplicate-payment').reservedStock, 1)
  assert.equal(memory.documents.get('refunds/refund-duplicate-payment').refundScope, 'secondary-payment')
})

test('Cashfree refund reconciliation cannot regress a successful refund to failed', async () => {
  const memory = createMemoryFirestore({
    'refunds/refund-1': {
      orderId: 'order-refund',
      paymentId: 'cf-pay-refund',
      refundId: 'merchant-refund-1',
      providerRefundId: 'cf-refund-1',
      amountPaise: 10000,
      providerStatus: 'PENDING_APPROVAL',
      status: 'Processing',
    },
    'orders/order-refund': {
      status: 'Confirmed',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-refund',
      totalPaise: 10000,
    },
  })
  const refunds = loadWithMocks('../functions/payments/cashfree-refund-service.js', {
    '../shared/core': { db: memory.db, indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }) },
    './coupon-reservations': {
      loadCouponReservation: async () => ({ active: false }),
      releaseCouponReservation: () => false,
    },
    './cashfree-secrets': {},
    './cashfree-api': {},
  })
  const refundReference = memory.db.doc('refunds/refund-1')
  await refunds.applyCashfreeRefundStatus({
    refundReference,
    providerRefundId: 'cf-refund-1',
    providerStatus: 'SUCCESS',
  })
  await refunds.applyCashfreeRefundStatus({
    refundReference,
    providerRefundId: 'cf-refund-1',
    providerStatus: 'REJECTED',
  })
  assert.equal(memory.documents.get('refunds/refund-1').providerStatus, 'SUCCESS')
  assert.equal(memory.documents.get('orders/order-refund').paymentStatus, 'Refunded')
  assert.equal(memory.documents.get('orders/order-refund').status, 'Refunded')
})
