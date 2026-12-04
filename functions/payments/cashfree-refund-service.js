const { createHash } = require('node:crypto')
const {
  db,
  cleanObject,
  indiaOrderMoment,
  normalizeOrderItems,
  inventoryForItem,
  syncVariantReservedStock,
  inventoryUpdateFor,
} = require('../shared/core')
const { cashfreeClientId, cashfreeClientSecret } = require('./cashfree-secrets')
const {
  createCashfreeRefund,
  getCashfreeRefund,
} = require('./cashfree-api')
const {
  loadCouponReservation,
  releaseCouponReservation,
} = require('./coupon-reservations')

const NONTERMINAL_REFUND_STATUSES = new Set([
  'PENDING', 'PENDING_APPROVAL', 'ONHOLD', 'PROCESSING', 'REQUEST_FAILED',
])
const TERMINAL_REFUND_FAILURES = new Set([
  'FAILED', 'CANCELLED', 'REJECTED',
])
const SUPPORTED_REFUND_STATUSES = new Set([
  'SUCCESS', ...NONTERMINAL_REFUND_STATUSES, ...TERMINAL_REFUND_FAILURES,
])
const PRE_FULFILLMENT_ORDER_STATUSES = new Set([
  'Pending', 'Confirmed', 'Processing', 'Packed',
])

const amountPaiseForRefund = (refund = {}, providerRefund = {}) => {
  const savedAmountPaise = Number(
    refund.amountPaise ?? refund.refundAmountPaise,
  )
  if (Number.isSafeInteger(savedAmountPaise) && savedAmountPaise > 0) {
    return savedAmountPaise
  }
  const providerAmount = Number(providerRefund.refund_amount)
  if (Number.isFinite(providerAmount) && providerAmount > 0) {
    return Math.round(providerAmount * 100)
  }
  const savedAmount = Number(refund.amount)
  return Number.isFinite(savedAmount) && savedAmount > 0
    ? Math.round(savedAmount * 100)
    : 0
}

const inventoryHistoryReferenceForRefund = (
  refundId,
  productId,
  variantId,
) => db.doc(`inventoryHistory/${createHash('sha256')
  .update(`cashfree-refund:${refundId}:${productId}:${variantId || ''}`)
  .digest('hex')}`)

function refundIdentity(providerOrderId, paymentId, amountPaise, reference = '') {
  const refundHash = createHash('sha256')
    .update(reference
      ? `${providerOrderId}:${paymentId}:${amountPaise}:${reference}`
      : `${providerOrderId}:${paymentId}:${amountPaise}`)
    .digest('hex')
  // Deterministic UUID v4-shaped key: all retries of this logical refund reuse it.
  const idempotencyKey = `${refundHash.slice(0, 8)}-${refundHash.slice(8, 12)}-4${refundHash.slice(13, 16)}-a${refundHash.slice(17, 20)}-${refundHash.slice(20, 32)}`
  return {
    refundHash,
    refundId: `pcrf${refundHash.slice(0, 24)}`,
    idempotencyKey,
  }
}

function displayStatus(providerStatus) {
  if (providerStatus === 'SUCCESS') return 'Refunded'
  if (TERMINAL_REFUND_FAILURES.has(providerStatus) || providerStatus === 'REQUEST_FAILED') {
    return 'Action Required'
  }
  return 'Processing'
}

function statusRank(providerStatus) {
  if (providerStatus === 'SUCCESS') return 3
  if (TERMINAL_REFUND_FAILURES.has(providerStatus)) return 2
  return 1
}

async function applyCashfreeRefundStatus({
  refundReference,
  providerRefund,
  providerStatus: suppliedStatus,
  providerRefundId,
  eventReference = null,
}) {
  const providerStatus = String(
    suppliedStatus || providerRefund?.refund_status || '',
  ).toUpperCase()
  if (!SUPPORTED_REFUND_STATUSES.has(providerStatus) || providerStatus === 'REQUEST_FAILED') {
    throw new Error('Cashfree returned an unsupported refund status.')
  }

  const refundSnapshot = await refundReference.get()
  if (!refundSnapshot.exists) return null
  const refundBefore = refundSnapshot.data()
  const orderReference = db.doc(`orders/${refundBefore.orderId}`)
  const invoiceReference = db.doc(`invoices/${refundBefore.orderId}`)
  const returnReference = refundBefore.returnRequestId
    ? db.doc(`returns/${refundBefore.returnRequestId}`)
    : null
  const successfulRefundsQuery = providerStatus === 'SUCCESS'
    ? db.collection('refunds').where('orderId', '==', refundBefore.orderId)
    : null
  const now = new Date().toISOString()

  return db.runTransaction(async (transaction) => {
    const references = [refundReference, orderReference, invoiceReference]
    if (eventReference) references.push(eventReference)
    if (returnReference) references.push(returnReference)
    const snapshots = await Promise.all(references.map((reference) => transaction.get(reference)))
    const successfulRefunds = successfulRefundsQuery
      ? await transaction.get(successfulRefundsQuery)
      : { docs: [] }
    const refundDocument = snapshots[0]
    const orderDocument = snapshots[1]
    const invoiceDocument = snapshots[2]
    const eventDocument = eventReference ? snapshots[3] : null
    const returnDocument = returnReference
      ? snapshots[eventReference ? 4 : 3]
      : null
    if (!refundDocument.exists) return null
    if (eventDocument?.exists) return refundDocument.data()

    const current = refundDocument.data()
    const currentStatus = String(current.providerStatus || '').toUpperCase()
    const incomingRank = statusRank(providerStatus)
    const currentRank = statusRank(currentStatus)
    const shouldAdvance = incomingRank >= currentRank
    const webhookEvent = {
      provider: 'cashfree',
      providerRefundId: String(
        providerRefundId || providerRefund?.cf_refund_id || current.providerRefundId || '',
      ),
      providerStatus,
      createdAt: now,
    }
    if (!shouldAdvance) {
      if (eventReference) transaction.create(eventReference, webhookEvent)
      return current
    }

    const order = orderDocument?.exists ? orderDocument.data() : null
    const refundAmountPaise = amountPaiseForRefund(current, providerRefund)
    const orderAmountPaise = Number(order?.totalPaise)
    const isPrimaryPayment = Boolean(
      order && current.paymentId === order.transactionId,
    )
    const isFullRefund = Number.isSafeInteger(refundAmountPaise) &&
      refundAmountPaise > 0 &&
      Number.isSafeInteger(orderAmountPaise) &&
      refundAmountPaise === orderAmountPaise
    const otherSuccessfulRefundPaise = successfulRefunds.docs.reduce((total, document) => {
      if (document.ref.path === refundReference.path) return total
      const saved = document.data()
      return saved.paymentId === current.paymentId &&
        String(saved.providerStatus || '').toUpperCase() === 'SUCCESS'
        ? total + amountPaiseForRefund(saved)
        : total
    }, 0)
    const cumulativeSuccessfulRefundPaise = providerStatus === 'SUCCESS'
      ? otherSuccessfulRefundPaise + refundAmountPaise
      : Number(order?.refundedAmountPaise || 0)
    const isPaymentFullyRefunded = Number.isSafeInteger(orderAmountPaise) &&
      cumulativeSuccessfulRefundPaise >= orderAmountPaise
    const isSuccessfulFullPrimaryRefund = providerStatus === 'SUCCESS' &&
      isPrimaryPayment && isFullRefund
    const shouldReleaseReservedInventory = isSuccessfulFullPrimaryRefund &&
      order.inventoryState === 'reserved' &&
      PRE_FULFILLMENT_ORDER_STATUSES.has(order.status)
    const couponReservation = isSuccessfulFullPrimaryRefund
      ? await loadCouponReservation(transaction, orderDocument.id)
      : { active: false }

    let normalizedItems = []
    let productDocuments = []
    if (shouldReleaseReservedInventory) {
      normalizedItems = normalizeOrderItems(order.items)
      const productReferences = [
        ...new Map(normalizedItems.map((item) => [
          item.productId,
          db.doc(`products/${item.productId}`),
        ])).values(),
      ]
      productDocuments = await Promise.all(
        productReferences.map((reference) => transaction.get(reference)),
      )
    }

    const resolvedProviderRefundId = String(
      providerRefundId || providerRefund?.cf_refund_id || current.providerRefundId || current.refundId || '',
    )
    if (eventReference) transaction.create(eventReference, webhookEvent)

    const inventoryUpdates = new Map()
    const inventoryIssues = []
    if (shouldReleaseReservedInventory) {
      const productsById = new Map(
        productDocuments.map((document) => [document.id, document]),
      )
      normalizedItems.forEach((item) => {
        const productDocument = productsById.get(item.productId)
        if (!productDocument?.exists) {
          inventoryIssues.push(`Product ${item.productId} was not found during refund reconciliation.`)
          return
        }
        const product = inventoryUpdates.get(item.productId) ||
          cleanObject(productDocument.data())
        const inventory = inventoryForItem(product, item)
        if (!inventory) {
          inventoryIssues.push(`Inventory ${item.productId}:${item.variantId || 'product'} was not found during refund reconciliation.`)
          return
        }
        const stock = Number(inventory.stock || 0)
        const reservedBefore = Number(inventory.reservedStock || 0)
        const reservedAfter = Math.max(0, reservedBefore - item.qty)
        if (reservedBefore < item.qty) {
          inventoryIssues.push(`Inventory ${item.productId}:${item.variantId || 'product'} had less reserved stock than the refunded order.`)
        }
        inventory.reservedStock = reservedAfter
        syncVariantReservedStock(product)
        inventoryUpdates.set(item.productId, product)
        transaction.create(
          inventoryHistoryReferenceForRefund(
            refundDocument.id,
            item.productId,
            item.variantId,
          ),
          {
            productId: item.productId,
            productName: product.name || '',
            variantId: item.variantId || '',
            variantName: item.variantId
              ? String(inventory.name || inventory.variant || '')
              : '',
            sku: inventory.sku || product.sku || '',
            action: 'Refund reservation released',
            quantity: item.qty,
            stockBefore: stock,
            stockAfter: stock,
            reservedBefore,
            reservedAfter,
            availableBefore: Math.max(0, stock - reservedBefore),
            availableAfter: Math.max(0, stock - reservedAfter),
            reference: orderReference.id,
            note: 'Reserved stock released after Cashfree confirmed a full pre-shipment refund',
            timestamp: now,
            createdAt: now,
            updatedAt: now,
          },
        )
      })
      inventoryUpdates.forEach((product, productId) => {
        transaction.update(
          db.doc(`products/${productId}`),
          inventoryUpdateFor(product, now),
        )
      })
    }

    const refundScope = !order
      ? 'unmatched-order'
      : isPrimaryPayment
        ? isFullRefund ? 'full-primary-payment' : 'partial-primary-payment'
        : 'secondary-payment'
    const existingInventoryReconciliation = String(
      current.inventoryReconciliation || '',
    )
    const inventoryReconciliation = providerStatus === 'SUCCESS'
      ? shouldReleaseReservedInventory
        ? inventoryIssues.length ? 'released-with-issues' : 'released'
        : existingInventoryReconciliation.startsWith('released')
          ? existingInventoryReconciliation
          : 'not-required'
      : TERMINAL_REFUND_FAILURES.has(providerStatus)
        ? 'not-released'
        : existingInventoryReconciliation || 'pending'
    transaction.set(refundReference, {
      ...(providerRefund || {}),
      provider: 'cashfree',
      providerRefundId: resolvedProviderRefundId,
      providerStatus,
      status: displayStatus(providerStatus),
      refundAmountPaise,
      refundScope,
      inventoryReconciliation,
      ...(shouldReleaseReservedInventory ? {
        inventoryReleasedAt: current.inventoryReleasedAt || now,
        inventoryReconciliationIssues: inventoryIssues.slice(0, 20),
      } : {}),
      requestState: '',
      requestLeaseUntil: '',
      updatedAt: now,
      ...(providerRefund?.refund_arn ? { refundArn: String(providerRefund.refund_arn) } : {}),
    }, { merge: true })

    if (isPrimaryPayment) {
      const isSuccess = providerStatus === 'SUCCESS'
      const nextPaymentStatus = isSuccess
        ? isPaymentFullyRefunded ? 'Refunded' : 'Partially Refunded'
        : TERMINAL_REFUND_FAILURES.has(providerStatus) || providerStatus === 'REQUEST_FAILED'
          ? 'Refund Action Required'
          : 'Refund Pending'
      transaction.update(orderReference, {
        paymentStatus: nextPaymentStatus,
        ...(isPaymentFullyRefunded ? { status: 'Refunded' } : {}),
        refundedAmountPaise: cumulativeSuccessfulRefundPaise,
        ...(shouldReleaseReservedInventory ? {
          inventoryState: 'released',
          refundInventoryIssue: inventoryIssues.join(' ').slice(0, 500),
        } : {}),
        ...(isSuccessfulFullPrimaryRefund && order.status !== 'Refunded' ? {
          statusHistory: [...(order.statusHistory || []), {
            status: 'Refunded', ...indiaOrderMoment(now),
          }],
        } : {}),
        updatedAt: now,
      })
      if (isSuccess && invoiceDocument?.exists) {
        const invoice = invoiceDocument.data().invoice || {}
        transaction.update(invoiceReference, {
          invoice: {
            ...invoice,
            payment: {
              ...(invoice.payment || {}),
              status: isPaymentFullyRefunded ? 'Refunded' : 'Partially Refunded',
            },
          },
          updatedAt: now,
        })
      }
    }
    if (couponReservation.active) {
      releaseCouponReservation(transaction, couponReservation, now)
    }

    if (providerStatus === 'SUCCESS' && returnDocument?.exists) {
      const saved = returnDocument.data()
      if (['Refund Processing', 'Refund Action Required'].includes(saved.status)) {
        transaction.update(returnDocument.ref, {
          status: 'Completed',
          refundStatus: 'Completed',
          providerRefundId: resolvedProviderRefundId,
          refundedAmountPaise: refundAmountPaise,
          updatedAt: now,
          history: [...(saved.history || []), {
            status: 'Completed',
            note: 'Cashfree confirmed the refund',
            timestamp: now,
          }],
        })
      }
    } else if (TERMINAL_REFUND_FAILURES.has(providerStatus) && returnDocument?.exists) {
      const saved = returnDocument.data()
      if (saved.status === 'Refund Processing') {
        transaction.update(returnDocument.ref, {
          status: 'Refund Action Required',
          refundStatus: 'Action Required',
          providerRefundId: resolvedProviderRefundId,
          updatedAt: now,
          history: [...(saved.history || []), {
            status: 'Refund Action Required',
            note: `Cashfree reported refund status ${providerStatus}`,
            timestamp: now,
          }],
        })
      }
    }
    return {
      ...current,
      providerRefundId: resolvedProviderRefundId,
      providerStatus,
      status: displayStatus(providerStatus),
      refundAmountPaise,
      refundScope,
      inventoryReconciliation,
      updatedAt: now,
    }
  })
}

async function markRefundActionRequired(refundReference, orderReference, paymentId, message) {
  const now = new Date().toISOString()
  await db.runTransaction(async (transaction) => {
    const [refundDocument, orderDocument] = await Promise.all([
      transaction.get(refundReference), transaction.get(orderReference),
    ])
    if (!refundDocument.exists || String(refundDocument.data().providerStatus).toUpperCase() === 'SUCCESS') return
    transaction.set(refundReference, {
      providerStatus: 'REQUEST_FAILED',
      status: 'Action Required',
      requestState: '',
      requestLeaseUntil: '',
      reconciliationMessage: String(message || 'Cashfree refund status needs review.').slice(0, 160),
      updatedAt: now,
    }, { merge: true })
    if (orderDocument.exists && paymentId === orderDocument.data().transactionId) {
      transaction.update(orderReference, { paymentStatus: 'Refund Action Required', updatedAt: now })
    }
  })
}

async function requestVerifiedCashfreeRefund(orderReference, order, payment, options = {}) {
  const paymentId = String(payment?.cf_payment_id || '')
  const paymentAmountPaise = Math.round(Number(payment?.payment_amount) * 100)
  const amountPaise = Number(options.amountPaise || paymentAmountPaise)
  const returnRequestId = String(options.returnRequestId || '')
  if (
    String(payment?.payment_status || '').toUpperCase() !== 'SUCCESS' || !paymentId ||
    !Number.isSafeInteger(paymentAmountPaise) || paymentAmountPaise !== Number(order.totalPaise) ||
    !Number.isSafeInteger(amountPaise) || amountPaise < 1 || amountPaise > paymentAmountPaise ||
    String(payment?.payment_currency || '').toUpperCase() !== 'INR' ||
    !order.cashfreeOrderId
  ) throw new Error('Cashfree payment is not eligible for refund.')

  const identity = refundIdentity(order.cashfreeOrderId, paymentId, amountPaise, returnRequestId)
  const refundReference = db.doc(`refunds/cashfree_${orderReference.id}_${identity.refundHash.slice(0, 12)}`)
  const now = new Date().toISOString()
  const requestLeaseUntil = new Date(Date.now() + 2 * 60 * 1000).toISOString()
  const note = `Pride Circuit refund ${order.orderNumber || orderReference.id}`.slice(0, 100)

  const claim = await db.runTransaction(async (transaction) => {
    const [refundDocument, orderDocument] = await Promise.all([
      transaction.get(refundReference), transaction.get(orderReference),
    ])
    if (!orderDocument.exists) throw new Error('Order not found while recording refund.')
    const currentOrder = orderDocument.data()
    if (
      paymentId === currentOrder.transactionId &&
      currentOrder.inventoryState === 'fulfilled' && !returnRequestId &&
      currentOrder.status !== 'Returned'
    ) {
      const error = new Error(
        'A shipped order must complete the return inspection before its primary payment is refunded.',
      )
      error.code = 'refund-return-required'
      throw error
    }
    const existing = refundDocument.exists ? refundDocument.data() : null
    if (String(existing?.providerStatus || '').toUpperCase() === 'SUCCESS') {
      return { complete: true, activeLease: false, refund: existing, providerStatus: 'SUCCESS' }
    }
    const leaseTime = Date.parse(existing?.requestLeaseUntil || '')
    if (existing?.requestState === 'SUBMITTING' && Number.isFinite(leaseTime) && leaseTime > Date.now()) {
      return { complete: false, activeLease: true, refund: existing, providerStatus: String(existing.providerStatus || 'PENDING') }
    }
    const initial = {
      orderId: orderReference.id,
      paymentId,
      provider: 'cashfree',
      providerOrderId: order.cashfreeOrderId,
      refundId: existing?.refundId || identity.refundId,
      providerRefundId: existing?.providerRefundId || existing?.refundId || identity.refundId,
      idempotencyKey: identity.idempotencyKey,
      amountPaise,
      amount: amountPaise / 100,
      ...(returnRequestId ? { returnRequestId } : {}),
      note,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      requestState: 'SUBMITTING',
      requestLeaseUntil,
      status: existing?.status || 'Processing',
      providerStatus: existing?.providerStatus || 'PENDING',
      refundScope: existing?.refundScope || (
        paymentId === currentOrder.transactionId
          ? amountPaise === paymentAmountPaise
            ? 'full-primary-payment'
            : 'partial-primary-payment'
          : 'secondary-payment'
      ),
      inventoryReconciliation: existing?.inventoryReconciliation || 'pending',
    }
    transaction.set(refundReference, initial, { merge: true })
    if (paymentId === currentOrder.transactionId) {
      const committedBefore = Number(currentOrder.refundCommittedAmountPaise || 0)
      const committedAfter = existing ? committedBefore : committedBefore + amountPaise
      if (!Number.isSafeInteger(committedAfter) || committedAfter > paymentAmountPaise) {
        const error = new Error('The requested refund exceeds the remaining payment amount.')
        error.code = 'refund-amount-exceeded'
        throw error
      }
      transaction.update(orderReference, {
        paymentStatus: 'Refund Pending',
        refundCommittedAmountPaise: committedAfter,
        updatedAt: now,
      })
    }
    return {
      complete: false,
      activeLease: false,
      existing: Boolean(existing),
      providerStatus: String(initial.providerStatus).toUpperCase(),
      refund: initial,
    }
  })

  if (claim.complete) {
    return (await applyCashfreeRefundStatus({
      refundReference,
      providerStatus: 'SUCCESS',
      providerRefundId: claim.refund.providerRefundId || claim.refund.refundId,
    })) || claim.refund
  }
  if (claim.activeLease) return claim.refund

  const merchantRefundId = String(claim.refund?.refundId || identity.refundId)
  try {
    const remoteRefund = await getCashfreeRefund(order.cashfreeOrderId, merchantRefundId, {
      cashfreeClientId, cashfreeClientSecret,
    })
    if (remoteRefund) {
      const result = await applyCashfreeRefundStatus({
        refundReference,
        providerRefund: remoteRefund,
        providerRefundId: remoteRefund.cf_refund_id,
      })
      return result || (await refundReference.get()).data()
    }

    const createdRefund = await createCashfreeRefund(order.cashfreeOrderId, {
      refundId: merchantRefundId,
      idempotencyKey: identity.idempotencyKey,
      amountPaise,
      note,
    }, { cashfreeClientId, cashfreeClientSecret })
    const providerStatus = String(createdRefund?.refund_status || '').toUpperCase()
    if (!SUPPORTED_REFUND_STATUSES.has(providerStatus)) {
      throw new Error('Cashfree refund response did not include a supported status.')
    }
    const result = await applyCashfreeRefundStatus({
      refundReference,
      providerRefund: createdRefund,
      providerRefundId: createdRefund.cf_refund_id,
    })
    return result || (await refundReference.get()).data()
  } catch (error) {
    await markRefundActionRequired(
      refundReference,
      orderReference,
      paymentId,
      error.message,
    )
    console.error('Cashfree refund initiation or reconciliation requires review', {
      orderId: orderReference.id,
      status: error.providerStatus || 0,
    })
    throw error
  }
}

async function reconcileCashfreeRefundWebhook({
  refundReference,
  providerRefundId,
  providerStatus,
  eventReference,
}) {
  return applyCashfreeRefundStatus({
    refundReference,
    providerRefundId,
    providerStatus,
    eventReference,
  })
}

async function reconcilePendingCashfreeRefunds() {
  const pendingStatuses = [
    'PENDING', 'PENDING_APPROVAL', 'ONHOLD', 'PROCESSING', 'REQUEST_FAILED',
    'FAILED', 'CANCELLED', 'REJECTED',
  ]
  const cursorReference = db.doc('_internalJobs/cashfreeRefundReconciliation')
  const cursorDocument = await cursorReference.get()
  const lastRefundId = String(cursorDocument.data()?.lastRefundId || '')
  let query = db.collection('refunds')
    .where('providerStatus', 'in', pendingStatuses)
    .limit(40)
  if (lastRefundId) {
    const cursor = await db.doc(`refunds/${lastRefundId}`).get()
    if (cursor.exists) query = query.startAfter(cursor)
  }
  let documents = await query.get()
  if (documents.empty && lastRefundId) {
    await cursorReference.set({ lastRefundId: '', updatedAt: new Date().toISOString() }, { merge: true })
    documents = await db.collection('refunds')
      .where('providerStatus', 'in', pendingStatuses)
      .limit(40)
      .get()
  }
  if (documents.empty) return { checked: 0 }

  let checked = 0
  for (const refundDocument of documents.docs) {
    await cursorReference.set({ lastRefundId: refundDocument.id, updatedAt: new Date().toISOString() }, { merge: true })
    const refund = refundDocument.data()
    if (refund.provider !== 'cashfree' || !refund.providerOrderId || !refund.refundId) continue
    const updatedAt = Date.parse(refund.updatedAt || '')
    if (Number.isFinite(updatedAt) && Date.now() - updatedAt < 5 * 60 * 1000) continue
    checked += 1
    try {
      const providerRefund = await getCashfreeRefund(refund.providerOrderId, refund.refundId, {
        cashfreeClientId, cashfreeClientSecret,
      })
      if (!providerRefund) continue
      await applyCashfreeRefundStatus({
        refundReference: refundDocument.ref,
        providerRefund,
        providerRefundId: providerRefund.cf_refund_id,
      })
    } catch (error) {
      console.error('Cashfree refund reconciliation failed', {
        orderId: refund.orderId,
        status: error.providerStatus || 0,
      })
    }
  }
  return { checked }
}

module.exports = {
  NONTERMINAL_REFUND_STATUSES,
  TERMINAL_REFUND_FAILURES,
  SUPPORTED_REFUND_STATUSES,
  refundIdentity,
  applyCashfreeRefundStatus,
  requestVerifiedCashfreeRefund,
  reconcileCashfreeRefundWebhook,
  reconcilePendingCashfreeRefunds,
}
