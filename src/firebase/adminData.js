import { httpsCallable } from 'firebase/functions'
import { adminFunctions } from './firebase'

const updateCustomerStatusRecord = httpsCallable(
  adminFunctions,
  'updateCustomerStatus',
)
const updateInvoiceSettingsRecord = httpsCallable(
  adminFunctions,
  'updateInvoiceSettings',
)
const requestCashfreeRefundRecord = httpsCallable(
  adminFunctions,
  'requestCashfreeRefund',
)
const updateOrderStatusRecord = httpsCallable(
  adminFunctions,
  'updateOrderStatus',
)
const adjustInventoryRecord = httpsCallable(
  adminFunctions,
  'adjustInventory',
)
const auditRefundInventoryRecord = httpsCallable(
  adminFunctions,
  'auditRefundInventory',
)
const updateReturnRequestRecord = httpsCallable(
  adminFunctions,
  'updateReturnRequest',
)

const inventoryRequestId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `inventory_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`

export async function requestCashfreeRefund(orderId, paymentId = '', returnRequestId = '') {
  const result = await requestCashfreeRefundRecord({ orderId, paymentId, returnRequestId })
  return result.data
}

export async function updateOrderStatus(orderId, status, options = {}) {
  const result = await updateOrderStatusRecord({ orderId, status, options })
  return result.data
}

export async function adjustInventory(productId, adjustment, requestId = inventoryRequestId()) {
  const result = await adjustInventoryRecord({ productId, adjustment, requestId })
  return result.data
}

export async function auditRefundInventory(limit = 100) {
  const result = await auditRefundInventoryRecord({ limit })
  return result.data
}

export async function updateReturnRequest(returnId, action, options = {}) {
  const result = await updateReturnRequestRecord({ returnId, action, options })
  return result.data
}

export async function updateCustomerAccountStatus(userId, status) {
  const result = await updateCustomerStatusRecord({
    userId,
    status,
  })
  return result.data
}

export async function updateInvoiceSettings(settings, operationalAddress) {
  try {
    const result = await updateInvoiceSettingsRecord({
      settings,
      operationalAddress,
    })
    return result.data
  } catch (error) {
    const messages = {
      'functions/invalid-argument': error?.message || 'Review the business and tax details, then try again.',
      'functions/unauthenticated': 'Please sign in again to save these details.',
      'functions/permission-denied': 'Only an authorized administrator can update these details.',
      'functions/unavailable': 'Unable to save changes. Check your connection and try again.',
      'functions/deadline-exceeded': 'Saving took too long. Please try again.',
    }
    throw new Error(
      messages[error?.code] || 'Unable to save the tax and business details. Please try again.',
      { cause: error },
    )
  }
}
