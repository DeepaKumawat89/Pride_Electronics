import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createPaymentRecords,
  getPaymentStatus,
} from '../src/admin/utils/payments.js'

test('admin payments never fabricate transaction identifiers or infer payment success', () => {
  const [pending] = createPaymentRecords([{
    id: 'order-pending',
    orderNumber: 'PC-2026-1',
    status: 'Confirmed',
    paymentStatus: 'Pending',
    paymentMethod: 'Cashfree',
    total: '₹100.00',
  }])
  assert.equal(pending.transactionId, '')
  assert.equal(pending.status, 'Pending')
})

test('admin payments expose genuine provider refunds and partial refund status', () => {
  const refunds = [{
    id: 'refund-1',
    orderId: 'order-partial',
    providerRefundId: 'cf-refund-1',
    providerStatus: 'SUCCESS',
    refundAmountPaise: 2500,
    updatedAt: '2026-11-30T10:00:00.000Z',
  }]
  const [payment] = createPaymentRecords([{
    id: 'order-partial',
    transactionId: 'cf-payment-1',
    paymentStatus: 'Partially Refunded',
    paymentMethod: 'Cashfree',
    total: '₹100.00',
  }], refunds)
  assert.equal(payment.transactionId, 'cf-payment-1')
  assert.equal(payment.status, 'Partially Refunded')
  assert.equal(payment.refunds[0].providerRefundId, 'cf-refund-1')
  assert.equal(getPaymentStatus({ paymentStatus: 'Refund Pending' }, refunds[0]), 'Refunded')
})
