import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import Module from 'node:module'
import { test } from 'node:test'
import {
  getCashfreePaymentOutcome,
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
  const orderDocument = {
    status: 'Pending',
    paymentMethod: 'Cashfree',
    cashfreeOrderId: '',
    paymentExpiresAt: '2099-01-01T00:00:00.000Z',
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
      getCashfreePayments: async () => [],
    },
    './cashfree-settlement': {
      reconcileVerifiedCashfreePayment: async () => ({}),
    },
  })
  const requests = []
  const originalFetch = globalThis.fetch
  let call = 0
  globalThis.fetch = async (_url, options) => {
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
    await assert.rejects(createCashfreePaymentOrder(args), /fetch failed|mocked response loss/)
    const retry = await createCashfreePaymentOrder(args)
    assert.equal(retry.paymentSessionId, 'mock-session')
    assert.equal(requests.length, 2)
    assert.equal(requests[0].headers['x-idempotency-key'], requests[1].headers['x-idempotency-key'])
    assert.deepEqual(requests[0].body, requests[1].body)
    assert.equal(cashfreePaymentsAllowRetry([]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'FAILED' }]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'USER_DROPPED' }]), true)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'PENDING' }]), false)
    assert.equal(cashfreePaymentsAllowRetry([{ payment_status: 'UNKNOWN' }]), false)
  } finally {
    globalThis.fetch = originalFetch
  }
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

test('Cashfree refund reconciliation cannot regress a successful refund to failed', async () => {
  const memory = createMemoryFirestore({
    'refunds/refund-1': {
      orderId: 'order-refund',
      paymentId: 'cf-pay-refund',
      refundId: 'merchant-refund-1',
      providerRefundId: 'cf-refund-1',
      providerStatus: 'PENDING_APPROVAL',
      status: 'Processing',
    },
    'orders/order-refund': {
      status: 'Confirmed',
      paymentStatus: 'Refund Pending',
      transactionId: 'cf-pay-refund',
    },
  })
  const refunds = loadWithMocks('../functions/payments/cashfree-refund-service.js', {
    '../shared/core': { db: memory.db, indiaOrderMoment: () => ({ date: '2026-01-01', time: '12:00' }) },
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
