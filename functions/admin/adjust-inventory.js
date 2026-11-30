const { createHash } = require('node:crypto')
const {
  db,
  HttpsError,
  onCall,
  callableOptions,
  requireAdmin,
  cleanObject,
} = require('../shared/core')

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/
const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{8,100}$/
const ADJUSTMENT_TYPES = new Set(['add', 'remove', 'adjust'])

async function adjustInventoryHandler(request) {
  const adminUid = requireAdmin(request)
  const productId = String(request.data?.productId || '').trim()
  const requestId = String(request.data?.requestId || '').trim()
  const adjustment = cleanObject(request.data?.adjustment)
  const type = String(adjustment.type || '').trim()
  const quantity = Number(adjustment.quantity)
  const note = String(adjustment.note || '').trim().slice(0, 300)
  if (!ID_PATTERN.test(productId) || !REQUEST_ID_PATTERN.test(requestId) ||
      !ADJUSTMENT_TYPES.has(type) || !Number.isSafeInteger(quantity) ||
      quantity < 0 || quantity > 1000000 ||
      (type !== 'adjust' && quantity === 0)) {
    throw new HttpsError('invalid-argument', 'Enter a valid stock adjustment.')
  }

  const productReference = db.doc(`products/${productId}`)
  const historyId = createHash('sha256')
    .update(`manual-inventory:${adminUid}:${productId}:${requestId}`)
    .digest('hex')
  const historyReference = db.doc(`inventoryHistory/${historyId}`)
  const now = new Date().toISOString()

  return db.runTransaction(async (transaction) => {
    const [productDocument, historyDocument] = await Promise.all([
      transaction.get(productReference),
      transaction.get(historyReference),
    ])
    if (!productDocument.exists) throw new HttpsError('not-found', 'Product not found.')
    if (historyDocument.exists) {
      return {
        product: { ...productDocument.data(), id: productId },
        repeated: true,
      }
    }

    const product = cleanObject(productDocument.data())
    if (Array.isArray(product.variants) && product.variants.length) {
      throw new HttpsError(
        'failed-precondition',
        'Adjust stock for this product in its individual variants.',
      )
    }
    const stockBefore = Number(product.stock)
    const reservedBefore = Number(product.reservedStock || 0)
    if (!Number.isSafeInteger(stockBefore) || stockBefore < 0 ||
        !Number.isSafeInteger(reservedBefore) || reservedBefore < 0 ||
        reservedBefore > stockBefore) {
      throw new HttpsError('data-loss', 'Stored product inventory is invalid.')
    }

    let stockAfter = stockBefore
    let action
    if (type === 'add') {
      stockAfter += quantity
      action = 'Stock added'
    } else if (type === 'remove') {
      if (quantity > stockBefore - reservedBefore) {
        throw new HttpsError(
          'failed-precondition',
          'Cannot remove stock reserved for open orders.',
        )
      }
      stockAfter -= quantity
      action = 'Stock removed'
    } else {
      if (quantity < reservedBefore) {
        throw new HttpsError(
          'failed-precondition',
          `Current stock cannot be lower than ${reservedBefore} reserved units.`,
        )
      }
      stockAfter = quantity
      action = 'Stock adjusted'
    }
    if (!Number.isSafeInteger(stockAfter) || stockAfter < 0) {
      throw new HttpsError('resource-exhausted', 'The resulting stock value is invalid.')
    }

    const productUpdate = { stock: stockAfter, updatedAt: now }
    transaction.update(productReference, productUpdate)
    transaction.create(historyReference, {
      productId,
      productName: product.name || '',
      sku: product.sku || '',
      action,
      quantity: Math.abs(stockAfter - stockBefore),
      stockBefore,
      stockAfter,
      reservedBefore,
      reservedAfter: reservedBefore,
      availableBefore: Math.max(0, stockBefore - reservedBefore),
      availableAfter: Math.max(0, stockAfter - reservedBefore),
      reference: 'Manual adjustment',
      note,
      adminUid,
      timestamp: now,
      createdAt: now,
      updatedAt: now,
    })
    return {
      product: { ...product, ...productUpdate, id: productId },
      repeated: false,
    }
  })
}

const adjustInventory = onCall({
  ...callableOptions,
  enforceAppCheck: true,
}, adjustInventoryHandler)

module.exports = { adjustInventory, adjustInventoryHandler }
