import { formatCurrency, parsePrice } from '../../user/utils/currency.js'
import {
  formatOrderDate,
  formatOrderTime,
} from '../../utils/orderTimestamps.js'

const normalizedText = (value) => String(value || '').trim().toLowerCase()
const VERIFIED_PAYMENT_STATUSES = new Set([
  'paid',
  'successful',
  'captured',
  'refund pending',
  'refund processing',
  'refund action required',
  'refund failed',
  'refunded',
  'partially refunded',
])
const INVALID_PAYMENT_IDS = new Set([
  '',
  'n/a',
  'na',
  'none',
  'null',
  'pending',
  'undefined',
  'not verified',
])

export function hasValidCashfreePaymentId(order = {}) {
  const paymentId = String(order.transactionId || '').trim()
  return paymentId.length <= 150 &&
    !INVALID_PAYMENT_IDS.has(paymentId.toLowerCase()) &&
    /^[A-Za-z0-9_-]+$/.test(paymentId)
}

export function isBackendVerifiedPayment(order = {}) {
  const hasVerifiedSuccessStatus =
    normalizedText(order.cashfreeOrderStatus) === 'paid' ||
    VERIFIED_PAYMENT_STATUSES.has(normalizedText(order.paymentStatus))
  return hasValidCashfreePaymentId(order) &&
    Boolean(formatOrderDate(order.paymentDate)) &&
    hasVerifiedSuccessStatus
}

export function formatAdminDateTime(value, fallback = 'Not available') {
  const date = formatOrderDate(value)
  const time = formatOrderTime(value)
  return date ? `${date}${time ? `, ${time} IST` : ''}` : fallback
}

export function getPaymentStatus(order, refund) {
  const refundState = normalizedText(refund?.providerStatus || refund?.status)
  if (normalizedText(order.paymentStatus) === 'partially refunded') {
    return 'Partially Refunded'
  }
  if (refundState === 'success' || normalizedText(order.paymentStatus) === 'refunded') {
    return 'Refunded'
  }
  if (['pending', 'pending_approval', 'onhold', 'processing'].includes(refundState) || normalizedText(order.paymentStatus) === 'refund pending') return 'Refund Pending'
  if (['failed', 'cancelled', 'rejected', 'request_failed', 'action required'].includes(refundState) ||
      ['refund failed', 'refund action required'].includes(normalizedText(order.paymentStatus))) return 'Refund Action Required'
  return 'Successful'
}
export function createPaymentRecords(orders, refunds = []) {
  const refundsByOrder = new Map()
  refunds.forEach((refund) => {
    const key = String(refund.orderId)
    refundsByOrder.set(key, [...(refundsByOrder.get(key) || []), refund])
  })
  return orders.filter(isBackendVerifiedPayment).map((order) => {
    const candidates = refundsByOrder.get(String(order.id)) || []
    const refund = candidates.find((record) =>
      ['PENDING', 'PENDING_APPROVAL', 'ONHOLD', 'PROCESSING', 'FAILED', 'CANCELLED', 'REJECTED', 'REQUEST_FAILED'].includes(String(record.providerStatus || '').toUpperCase()),
    ) || candidates.find((record) => String(record.providerStatus || '').toUpperCase() === 'SUCCESS')
    return {
      rowId: String(order.id),
      transactionId: String(order.transactionId || ''),
      orderId: order.orderNumber || order.id,
      customer: order.customer || 'Customer not available',
      email: order.email || '',
      amount: formatCurrency(parsePrice(order.total)),
      method: order.paymentMethod || 'Online payment',
      status: getPaymentStatus(order, refund),
      date: order.paymentDate,
      orderStatus: order.status,
      refund,
      refunds: candidates.sort((first, second) =>
        String(second.updatedAt || second.createdAt || '').localeCompare(
          String(first.updatedAt || first.createdAt || ''),
        ),
      ),
    }
  })
}
