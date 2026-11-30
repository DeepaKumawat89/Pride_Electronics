import { formatCurrency, parsePrice } from '../../user/utils/currency.js'

const normalizedText = (value) => String(value || '').trim().toLowerCase()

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
  const paymentStatus = normalizedText(order.paymentStatus)
  if (paymentStatus === 'expired') return 'Expired'
  if (paymentStatus === 'cancelled') return 'Cancelled'
  if (['failed', 'declined'].includes(paymentStatus)) {
    return 'Failed'
  }
  if (
    ['paid', 'captured', 'authorized', 'verified', 'successful'].includes(
      paymentStatus,
    )
  ) {
    return 'Successful'
  }
  return 'Pending'
}
export function createPaymentRecords(orders, refunds = []) {
  const refundsByOrder = new Map()
  refunds.forEach((refund) => {
    const key = String(refund.orderId)
    refundsByOrder.set(key, [...(refundsByOrder.get(key) || []), refund])
  })
  return orders.map((order) => {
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
      date: order.paymentDate || order.date,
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
