const { createHash } = require('node:crypto')
const {
  db,
  HttpsError,
  onCall,
  callableOptions,
  requireAdmin,
  cleanObject,
  inventoryForItem,
  syncVariantReservedStock,
} = require('../shared/core')

const TRANSITIONS = {
  approve: { from: 'Requested', status: 'Approved' },
  reject: { from: 'Requested', status: 'Rejected' },
  schedule_pickup: { from: 'Approved', status: 'Pickup Scheduled' },
  receive_product: { from: 'Pickup Scheduled', status: 'Product Received' },
  inspect: { from: 'Product Received', status: 'Inspected' },
  create_replacement: { from: 'Inspected', status: 'Replacement Processing' },
  complete_replacement: { from: 'Replacement Processing', status: 'Completed' },
}

const inventoryHistoryReference = (returnId, item, action) =>
  db.doc(`inventoryHistory/${createHash('sha256')
    .update(`return:${returnId}:${action}:${item.productId}:${item.variantId || ''}`)
    .digest('hex')}`)

const productInventoryUpdate = (product, now) => {
  const variants = Array.isArray(product.variants) ? product.variants : []
  if (variants.length) {
    product.stock = variants.reduce((total, variant) => total + Number(variant.stock || 0), 0)
    syncVariantReservedStock(product)
  }
  return {
    stock: Number(product.stock || 0),
    reservedStock: Number(product.reservedStock || 0),
    ...(variants.length ? { variants } : {}),
    updatedAt: now,
  }
}

async function updateReturnRequestHandler(request) {
  requireAdmin(request)
  const returnId = String(request.data?.returnId || '').trim()
  const action = String(request.data?.action || '').trim()
  const options = cleanObject(request.data?.options)
  const transition = TRANSITIONS[action]
  if (!/^[A-Za-z0-9_-]{1,180}$/.test(returnId) || !transition) {
    throw new HttpsError('invalid-argument', 'A valid return action is required.')
  }
  const remarks = String(options.remarks || '').trim().slice(0, 1000)
  if (['approve', 'reject', 'inspect'].includes(action) && !remarks) {
    throw new HttpsError('invalid-argument', 'Admin remarks are required for this action.')
  }
  const inspectionResult = String(options.inspectionResult || '')
  if (action === 'inspect' && !['Sellable', 'Damaged'].includes(inspectionResult)) {
    throw new HttpsError('invalid-argument', 'Select a valid inspection result.')
  }

  const returnReference = db.doc(`returns/${returnId}`)
  const initialDocument = await returnReference.get()
  if (!initialDocument.exists) throw new HttpsError('not-found', 'Return request not found.')
  const initial = initialDocument.data()
  if (initial.status !== transition.from) {
    throw new HttpsError('failed-precondition', 'This return action is no longer available.')
  }
  if (action === 'create_replacement' && initial.requestType !== 'replacement') {
    throw new HttpsError('failed-precondition', 'This request is not eligible for replacement.')
  }

  const now = new Date().toISOString()
  return db.runTransaction(async (transaction) => {
    const returnDocument = await transaction.get(returnReference)
    if (!returnDocument.exists) throw new HttpsError('not-found', 'Return request not found.')
    const saved = returnDocument.data()
    if (saved.status !== transition.from) {
      throw new HttpsError('failed-precondition', 'This return action is no longer available.')
    }

    const productUpdates = new Map()
    if (['inspect', 'create_replacement'].includes(action)) {
      const productReferences = [...new Map((saved.items || []).map((item) => [
        String(item.productId), db.doc(`products/${item.productId}`),
      ])).values()]
      const productDocuments = await Promise.all(
        productReferences.map((reference) => transaction.get(reference)),
      )
      const productsById = new Map(productDocuments.map((document) => [document.id, document]))
      for (const item of saved.items || []) {
        const productDocument = productsById.get(String(item.productId))
        if (!productDocument?.exists) {
          throw new HttpsError('data-loss', 'A returned product no longer exists.')
        }
        const product = productUpdates.get(String(item.productId)) || cleanObject(productDocument.data())
        const inventory = inventoryForItem(product, item)
        if (!inventory) throw new HttpsError('data-loss', 'A returned product variant no longer exists.')
        const quantity = Number(item.requestedQuantity || item.qty || item.quantity || 0)
        const stockBefore = Number(inventory.stock || 0)
        if (!Number.isSafeInteger(quantity) || quantity < 1 ||
            !Number.isSafeInteger(stockBefore) || stockBefore < 0) {
          throw new HttpsError('data-loss', 'Stored return inventory is invalid.')
        }
        if (action === 'create_replacement' && stockBefore < quantity) {
          throw new HttpsError('failed-precondition', 'Replacement stock is no longer available.')
        }
        const stockAfter = action === 'create_replacement'
          ? stockBefore - quantity
          : inspectionResult === 'Sellable' ? stockBefore + quantity : stockBefore
        if (!Number.isSafeInteger(stockAfter)) {
          throw new HttpsError('resource-exhausted', 'Product stock is too large to update.')
        }
        inventory.stock = stockAfter
        productUpdates.set(String(item.productId), product)
        transaction.create(inventoryHistoryReference(returnId, item, action), {
          productId: String(item.productId),
          productName: product.name || item.productName || '',
          variantId: String(item.variantId || ''),
          variantName: item.variantId ? String(inventory.name || '') : '',
          sku: inventory.sku || product.sku || '',
          action: action === 'create_replacement'
            ? 'Replacement fulfilled'
            : inspectionResult === 'Sellable' ? 'Return restocked' : 'Return damaged',
          quantity,
          stockBefore,
          stockAfter,
          reservedBefore: Number(inventory.reservedStock || 0),
          reservedAfter: Number(inventory.reservedStock || 0),
          reference: returnId,
          note: remarks,
          timestamp: now,
          createdAt: now,
          updatedAt: now,
        })
      }
      productUpdates.forEach((product, productId) => {
        transaction.update(db.doc(`products/${productId}`), productInventoryUpdate(product, now))
      })
    }

    const note = remarks || ({
      schedule_pickup: 'Return collection scheduled',
      receive_product: 'Returned products received',
      create_replacement: 'Replacement approved after inspection',
      complete_replacement: 'Replacement completed',
    })[action] || transition.status
    const update = {
      status: transition.status,
      updatedAt: now,
      adminRemarks: remarks || saved.adminRemarks || '',
      ...(action === 'reject' ? { rejectionReason: remarks } : {}),
      ...(action === 'schedule_pickup' ? {
        pickupReference: String(options.pickupReference || '').trim().slice(0, 200),
        collectionStatus: 'Scheduled',
      } : {}),
      ...(action === 'receive_product' ? { collectionStatus: 'Received' } : {}),
      ...(action === 'inspect' ? {
        inspectionResult,
        inventoryDisposition: inspectionResult === 'Sellable' ? 'restocked' : 'damaged',
        inspectedAt: now,
      } : {}),
      ...(action === 'create_replacement' ? { resolution: 'Replacement' } : {}),
      ...(action === 'complete_replacement' ? { resolution: 'Replacement' } : {}),
      history: [...(saved.history || []), { status: transition.status, note, timestamp: now }],
    }
    transaction.update(returnReference, update)
    return {
      returnRequest: { ...saved, ...update, id: returnId },
      products: [...productUpdates.entries()].map(([id, product]) => ({ ...product, id })),
    }
  })
}

const updateReturnRequest = onCall(callableOptions, updateReturnRequestHandler)

module.exports = { updateReturnRequest, updateReturnRequestHandler }
