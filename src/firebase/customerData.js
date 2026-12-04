import { httpsCallable } from 'firebase/functions'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { userAuth, userFunctions, userStorage } from './firebase'

const operationGateway = httpsCallable(userFunctions, 'updateUserProfile')
const createCashfreeOrderGateway = httpsCallable(userFunctions, 'createCashfreeOrder')
const verifyCashfreePaymentGateway = httpsCallable(userFunctions, 'verifyCashfreePayment')
const cancelOrderGateway = httpsCallable(userFunctions, 'cancelOrder')
const getOrderInvoiceGateway = httpsCallable(userFunctions, 'getOrderInvoice')
const callOperation = (operation, payload = {}) =>
  operationGateway({ operation, payload })

const messageFor = (error, fallback) => {
  const backendMessage = String(error?.message || '')
    .replace(/\s*\[400\]\s*$/, '')
    .trim()
  const messages = {
    'functions/failed-precondition':
      backendMessage || 'The order requirements changed. Review your checkout and try again.',
    'functions/permission-denied': 'You do not have access to this order.',
    'functions/unauthenticated': 'Please sign in again to continue.',
    'functions/not-found': 'The requested order was not found.',
    'functions/data-loss':
      backendMessage || 'The saved invoice data is incomplete. Please contact support.',
    'functions/resource-exhausted':
      backendMessage || 'One or more products no longer have enough stock.',
    'functions/already-exists':
      'This request has already been completed.',
    'functions/unavailable':
      backendMessage || 'The service is temporarily unavailable. Check its status before trying again.',
    'functions/deadline-exceeded':
      'The request timed out. Check your connection and try again.',
    'functions/internal':
      'The service is temporarily unavailable. Please try again.',
  }
  const normalized = new Error(messages[error?.code] || backendMessage || fallback)
  if (error?.code) normalized.code = error.code
  if (error?.details && typeof error.details === 'object') normalized.details = error.details
  return normalized
}

export async function placeCustomerOrder(order) {
  await userAuth.authStateReady()
  const firebaseUser = userAuth.currentUser
  if (!firebaseUser) throw new Error('Please sign in again to continue.')
  try {
    // Resolve a valid Auth token before the App Check-protected callable so a
    // restored browser session cannot race the checkout request.
    await firebaseUser.getIdToken()
    const result = await createCashfreeOrderGateway({ order: { ...order, paymentMethod: 'Cashfree' } })
    return result.data
  } catch (error) {
    if (error?.code === 'functions/unauthenticated' && userAuth.currentUser) {
      throw new Error('This browser could not be verified for secure payment. Refresh the page and try again.')
    }
    throw messageFor(error, 'Unable to place the order. Please try again.')
  }
}

export async function verifyCustomerCashfreePayment(orderId, { abandon = false } = {}) {
  try {
    const result = await verifyCashfreePaymentGateway({ orderId, abandon })
    return result.data
  } catch (error) {
    throw messageFor(error, 'Unable to verify the payment yet. Please try again.')
  }
}

export async function createCustomerReturn(orderId, details) {
  const uploadedReferences = []
  try {
    await userAuth.authStateReady()
    const firebaseUser = userAuth.currentUser
    const uid = firebaseUser?.uid
    if (!uid) throw new Error('Please sign in again to continue.')
    await firebaseUser.getIdToken()
    const images = []
    for (const [index, file] of (details?.images || []).slice(0, 3).entries()) {
      if (!(file instanceof File) || !file.type.startsWith('image/') || file.size > 8 * 1024 * 1024) {
        throw new Error('Return images must be valid images smaller than 8 MB.')
      }
      const extension = String(file.name || '').split('.').pop()?.replace(/[^a-z0-9]/gi, '').slice(0, 10)
      const token = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${index + 1}`
      const path = `returns/${uid}/${orderId}/${token}${extension ? `.${extension}` : ''}`
      const imageReference = ref(userStorage, path)
      await uploadBytes(imageReference, file, {
        contentType: file.type,
        customMetadata: { originalName: String(file.name || 'return-image') },
      })
      uploadedReferences.push(imageReference)
      images.push({
        name: file.name || 'Return image',
        path,
        url: await getDownloadURL(imageReference),
      })
    }
    const result = await callOperation('createReturn', {
      orderId,
      details: { ...details, images },
    })
    return result.data.returnRequest
  } catch (error) {
    await Promise.allSettled(uploadedReferences.map((imageReference) => deleteObject(imageReference)))
    throw messageFor(error, 'Unable to create the return request.')
  }
}

export async function cancelCustomerOrder(orderId) {
  try {
    const result = await cancelOrderGateway({ orderId })
    return result.data.order
  } catch (error) {
    throw messageFor(error, 'Unable to cancel the order.')
  }
}

export async function submitCustomerOrderFeedback(orderId, feedback, productId = '') {
  try {
    const result = await callOperation('submitOrderFeedback', {
      orderId,
      productId: productId || feedback?.productId || '',
      feedback,
    })
    return result.data.review
  } catch (error) {
    throw messageFor(error, 'Unable to submit your feedback.')
  }
}

export async function getCustomerCouponUsage() {
  try {
    const result = await callOperation('getCouponUsage')
    return result.data.usage || {}
  } catch (error) {
    throw messageFor(error, 'Unable to load coupon usage.')
  }
}

export async function getCustomerOrderInvoice(orderId) {
  try {
    const result = await getOrderInvoiceGateway({ orderId })
    return result.data.invoice
  } catch (error) {
    throw messageFor(error, 'Unable to load this invoice. Please try again.')
  }
}

