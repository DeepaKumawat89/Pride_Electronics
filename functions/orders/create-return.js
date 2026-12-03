const {
  db,
  HttpsError,
  onCall,
  callableOptions,
  requireActiveCustomer,
  cleanObject,
  assertOwnedOrder,
} = require('../shared/core')
const { validateReturnSelection } = require('../shared/return-policy')

const validEvidence = (images, uid, orderId) => {
  if (!Array.isArray(images) || images.length > 3) return false
  return images.every((image) => {
    const path = String(image?.path || '')
    const url = String(image?.url || '')
    return path.startsWith(`returns/${uid}/${orderId}/`) &&
      path.length <= 500 && url.startsWith('https://') && url.length <= 2000
  })
}

async function createReturnHandler(request) {
  const uid = await requireActiveCustomer(request)
  const orderId = String(request.data?.orderId || '').trim()
  if (!orderId) throw new HttpsError('invalid-argument', 'An order is required.')
  const details = cleanObject(request.data?.details)
  const orderReference = db.doc(`orders/${orderId}`)
  const returnReference = db.collection('returns').doc()
  const now = new Date().toISOString()

  const returnRequest = await db.runTransaction(async (transaction) => {
    const orderDocument = await transaction.get(orderReference)
    const order = assertOwnedOrder(orderDocument, uid)
    if (!['Delivered', 'Returned'].includes(order.status)) {
      throw new HttpsError('failed-precondition', 'This order is not eligible for return.')
    }
    const existing = await transaction.get(
      db.collection('returns').where('orderId', '==', orderId).where('userId', '==', uid),
    )
    let selection
    try {
      selection = validateReturnSelection({
        order,
        requestedItems: details.items,
        requestType: details.requestType,
        existingRequests: existing.docs.map((document) => document.data()),
        now,
      })
    } catch (error) {
      throw new HttpsError('failed-precondition', error.message)
    }
    const reason = String(details.reason || '').trim().slice(0, 200)
    const description = String(details.description || '').trim().slice(0, 2000)
    const images = Array.isArray(details.images) ? details.images.slice(0, 3) : []
    if (!reason || !description) {
      throw new HttpsError('invalid-argument', 'Reason and description are required.')
    }
    if (!validEvidence(images, uid, orderId)) {
      throw new HttpsError('invalid-argument', 'Return evidence is invalid.')
    }
    const value = {
      id: returnReference.id,
      orderId,
      userId: uid,
      customer: order.customer,
      email: order.email,
      requestType: selection.requestType,
      amount: selection.refundAmountPaise / 100,
      refundAmountPaise: selection.refundAmountPaise,
      items: selection.items,
      reason,
      description,
      images,
      status: 'Requested',
      resolution: '',
      refundStatus: 'Not Requested',
      inspectionResult: '',
      requestedAt: now,
      updatedAt: now,
      history: [
        {
          status: 'Requested',
          timestamp: now,
          note: `${selection.requestType === 'replacement' ? 'Replacement' : 'Return'} request submitted`,
        },
      ],
    }
    transaction.create(returnReference, cleanObject(value))
    return value
  })
  return { returnRequest }
}

const createReturn = onCall(callableOptions, createReturnHandler)


module.exports = { createReturn, createReturnHandler }

