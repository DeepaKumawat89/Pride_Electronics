import {
  collection,
  deleteField,
  doc,
  getDocs,
  onSnapshot,
  runTransaction,
} from 'firebase/firestore'
import {
  collection as liteCollection,
  doc as liteDoc,
  getDoc as liteGetDoc,
  getDocs as liteGetDocs,
  query as liteQuery,
  where as liteWhere,
} from 'firebase/firestore/lite'
import { auth, db, FIREBASE_STORAGE_BUCKET, publicDb } from './firebase'
import { slugify } from '../utils/slugify'
import {
  assertValidHsnCode,
  assertValidProductForCreate,
  assertUniqueProductModelNumber,
  normalizeProductModelNumber,
  productModelNumberClaimId,
} from '../utils/productValidation'
import {
  assertUniqueSkuSequence,
  createProductSku,
  getHighestSkuSequence,
  updateProductSku,
} from '../utils/productSku'
import { protectProductInventory } from '../admin/utils/productInventoryProtection'

const productsCollection = collection(db, 'products')
const publicProductsCollection = liteCollection(publicDb, 'products')
const productSkuCounterReference = doc(db, 'skuCounters', 'products')
const productModelNumbersCollection = collection(db, 'productModelNumbers')

const modelNumberClaimReference = (modelNumber) => {
  const claimId = productModelNumberClaimId(modelNumber)
  return claimId ? doc(productModelNumbersCollection, claimId) : null
}

const assertAvailableModelNumberClaim = (snapshot, productId) => {
  if (!snapshot?.exists() || snapshot.data()?.productId === productId) return
  const error = new Error('This model number already exists. Use a unique model number.')
  error.code = 'duplicate-model-number'
  throw error
}

const publicProduct = (data, id) => ({
  ...data,
  id,
  ...(data.price == null && data.basePrice != null
    ? { price: data.basePrice }
    : {}),
})

export async function getProductBySlugOrId(identifier) {
  const normalizedIdentifier = String(identifier || '')
  if (!normalizedIdentifier) return null

  const slugSnapshot = await liteGetDocs(
    liteQuery(publicProductsCollection, liteWhere('slug', '==', normalizedIdentifier)),
  )
  const slugDocument = slugSnapshot.docs[0]
  if (slugDocument) {
    return slugDocument.data()?.enabled !== false
      ? publicProduct(slugDocument.data(), slugDocument.id)
      : null
  }

  const productSnapshot = await liteGetDoc(
    liteDoc(publicProductsCollection, normalizedIdentifier),
  )
  return productSnapshot.exists() && productSnapshot.data()?.enabled !== false
    ? publicProduct(productSnapshot.data(), productSnapshot.id)
    : null
}

const PRODUCT_LISTENER_RETRY_MIN_MS = 1_000
const PRODUCT_LISTENER_RETRY_MAX_MS = 30_000
const NON_RETRYABLE_LISTENER_CODES = new Set([
  'already-exists',
  'data-loss',
  'failed-precondition',
  'invalid-argument',
  'not-found',
  'out-of-range',
  'unimplemented',
])

const productImageGroups = [
  { primary: 'image', urls: 'images', paths: 'imageStoragePaths' },
  {
    primary: 'thumbnail',
    urls: 'thumbnails',
    paths: 'thumbnailStoragePaths',
    optional: true,
  },
]

const requireAdminFirestoreAccess = async () => {
  const user = auth.currentUser
  if (!user) {
    throw new Error('Sign in as the administrator before saving products.')
  }
  const token = await user.getIdTokenResult(true)
  if (token.claims.admin !== true) {
    throw new Error(
      'This Firebase account does not have the required admin claim. Sign out and sign in again.',
    )
  }
}

const parseFirebaseStorageDownloadUrl = (value) => {
  try {
    const url = new URL(value)
    const match = url.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/)
    if (
      url.protocol !== 'https:' ||
      url.hostname !== 'firebasestorage.googleapis.com' ||
      !match
    ) {
      return null
    }
    return {
      bucket: decodeURIComponent(match[1]),
      path: decodeURIComponent(match[2]),
    }
  } catch {
    return null
  }
}

const assertCurrentStorageImageReferences = (value, label, group) => {
  const fields = [group.primary, group.urls, group.paths]
  const presentFields = fields.filter((field) =>
    Object.prototype.hasOwnProperty.call(value || {}, field),
  )
  if (!presentFields.length && group.optional) return
  if (presentFields.length !== fields.length) {
    throw new Error(
      `${label} ${group.optional ? 'thumbnail' : 'image'} URL and Storage path fields must be saved together.`,
    )
  }

  const images = Array.isArray(value[group.urls]) ? value[group.urls] : []
  const paths = Array.isArray(value[group.paths]) ? value[group.paths] : []
  if (images.length !== paths.length) {
    throw new Error(
      `${label} ${group.optional ? 'thumbnail' : 'image'} URLs and Storage paths are not aligned.`,
    )
  }
  if (images.length && value[group.primary] !== images[0]) {
    throw new Error(
      `${label} primary ${group.optional ? 'thumbnail' : 'image'} must match its first URL.`,
    )
  }

  images.forEach((imageUrl, index) => {
    const storagePath = paths[index]
    if (!storagePath) return
    const reference = parseFirebaseStorageDownloadUrl(imageUrl)
    if (
      !reference ||
      reference.bucket !== FIREBASE_STORAGE_BUCKET ||
      reference.path !== storagePath
    ) {
      throw new Error(
        `${label} ${group.optional ? 'thumbnail' : 'image'} ${index + 1} must reference ${FIREBASE_STORAGE_BUCKET} at its aligned Storage path.`,
      )
    }
  })
}

export const assertCurrentProductImageReferences = (product) => {
  productImageGroups.forEach((group) =>
    assertCurrentStorageImageReferences(product, 'Product', group),
  )
  if (!Array.isArray(product?.variants)) return
  product.variants.forEach((variant, index) => {
    productImageGroups.forEach((group) =>
      assertCurrentStorageImageReferences(variant, `Variant ${index + 1}`, group),
    )
  })
}

const serializeProduct = (product) => {
  assertCurrentProductImageReferences(product)
  const serialized = JSON.parse(JSON.stringify(product))
  delete serialized.id
  if (Object.prototype.hasOwnProperty.call(serialized, 'hsnCode')) {
    serialized.hsnCode = String(serialized.hsnCode || '').trim()
  }
  if (Object.prototype.hasOwnProperty.call(serialized, 'taxRate')) {
    serialized.taxRate = Number(serialized.taxRate)
  }
  return serialized
}

const serializeProductUpdate = (product) => {
  const serialized = serializeProduct(product)
  if (product.pricingModel === 'gst-exclusive-v1') {
    serialized.originalPrice = deleteField()
    serialized.discount = deleteField()
  }
  if (
    Object.prototype.hasOwnProperty.call(product, 'hsnCode') &&
    !String(product.hsnCode || '').trim()
  ) {
    serialized.hsnCode = ''
  }
  return serialized
}

const timestampMillis = (value) => {
  if (value && typeof value.toMillis === 'function') return value.toMillis()
  const parsed = new Date(value || 0).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

const sortProducts = (products) =>
  [...products].sort(
    (first, second) =>
      timestampMillis(second.createdAt) - timestampMillis(first.createdAt),
  )

const uniqueProductSlug = async (transaction, base, productId) => {
  const normalizedBase = base || 'product'
  const snapshot = await transaction.get(productsCollection)
  const used = new Set(
    snapshot.docs
      .filter((item) => item.id !== productId)
      .flatMap((item) => [
        item.id.toLowerCase(),
        String(item.data()?.slug || '').toLowerCase(),
      ])
      .filter(Boolean),
  )
  let candidate = normalizedBase
  let suffix = 2
  while (used.has(candidate.toLowerCase())) {
    candidate = `${normalizedBase}-${productId.toLowerCase()}${suffix === 2 ? '' : `-${suffix}`}`
    suffix += 1
  }
  return candidate
}

const comparableProduct = (value) => {
  const normalize = (current, key = '') => {
    if (key === 'id' || key === 'createdAt' || key === 'updatedAt') return undefined
    if (Array.isArray(current)) return current.map((item) => normalize(item))
    if (current && typeof current === 'object') {
      return Object.keys(current).sort().reduce((result, itemKey) => {
        const normalized = normalize(current[itemKey], itemKey)
        if (normalized !== undefined) result[itemKey] = normalized
        return result
      }, {})
    }
    return current
  }
  return JSON.stringify(normalize(value))
}

const productContentChanged = (before, after) =>
  comparableProduct(before) !== comparableProduct(after)

export async function getProducts() {
  const snapshot = await liteGetDocs(publicProductsCollection)
  return sortProducts(
    snapshot.docs.map((snapshotDocument) =>
      publicProduct(snapshotDocument.data(), snapshotDocument.id),
    ),
  )
}

export function subscribeToProducts(onProducts, onError) {
  let active = true
  let retryCount = 0
  let retryTimer = null
  let unsubscribeSnapshot = null

  const publishProducts = (products) => {
    if (!active) return
    const sortedProducts = sortProducts(products)
    onProducts(sortedProducts)
  }

  const startListener = () => {
    if (!active) return
    unsubscribeSnapshot = onSnapshot(
      productsCollection,
      (snapshot) => {
        retryCount = 0
        const products = snapshot.docs.map((snapshotDocument) =>
          publicProduct(snapshotDocument.data(), snapshotDocument.id),
        )

        publishProducts(products)
      },
      (error) => {
        unsubscribeSnapshot = null
        if (!active) return
        onError?.(error)

        // Firestore does not reattach a listener after calling its error
        // callback. Retry recoverable transport, auth, and App Check failures;
        // malformed queries and missing indexes remain terminal and visible.
        if (NON_RETRYABLE_LISTENER_CODES.has(error?.code)) return
        const baseDelay = Math.min(
          PRODUCT_LISTENER_RETRY_MIN_MS * 2 ** retryCount,
          PRODUCT_LISTENER_RETRY_MAX_MS,
        )
        retryCount += 1
        const jitteredDelay = baseDelay * (0.75 + Math.random() * 0.5)
        retryTimer = window.setTimeout(startListener, jitteredDelay)
      },
    )
  }

  startListener()

  return () => {
    active = false
    if (retryTimer !== null) window.clearTimeout(retryTimer)
    unsubscribeSnapshot?.()
  }
}

export async function createProduct(product) {
  await requireAdminFirestoreAccess()
  const productToCreate = { ...product }
  const productReference = productToCreate.id
    ? doc(productsCollection, String(productToCreate.id))
    : doc(productsCollection)
  const existingProducts = (await getDocs(productsCollection)).docs.map(
    (snapshotDocument) => ({
      ...snapshotDocument.data(),
      id: snapshotDocument.id,
    }),
  )
  assertUniqueProductModelNumber(existingProducts, productToCreate.modelNumber)
  const highestExistingSequence = getHighestSkuSequence(existingProducts)
  const modelNumberReference = modelNumberClaimReference(productToCreate.modelNumber)

  return runTransaction(db, async (transaction) => {
    const [counterSnapshot, productSnapshot, modelNumberSnapshot] = await Promise.all([
      transaction.get(productSkuCounterReference),
      transaction.get(productReference),
      modelNumberReference ? transaction.get(modelNumberReference) : null,
    ])
    if (productSnapshot.exists()) {
      throw new Error('A product with this Firestore ID already exists.')
    }
    assertAvailableModelNumberClaim(modelNumberSnapshot, productReference.id)
    const counterSequence = counterSnapshot.exists()
      ? Number(counterSnapshot.data().lastSequence) || 0
      : 0
    const nextSequence = Math.max(highestExistingSequence, counterSequence) + 1
    const savedProduct = {
      ...productToCreate,
      id: productReference.id,
      modelNumber: String(productToCreate.modelNumber || '').trim(),
      sku: createProductSku(
        productToCreate.sku,
        productToCreate.category,
        productToCreate.subcategory,
        nextSequence,
      ),
      createdAt: productToCreate.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    savedProduct.slug = await uniqueProductSlug(
      transaction,
      slugify(productToCreate.slug || productToCreate.name) || 'product',
      productReference.id,
    )
    assertValidProductForCreate(savedProduct)
    transaction.set(productSkuCounterReference, { lastSequence: nextSequence })
    if (modelNumberReference) {
      transaction.set(modelNumberReference, {
        productId: productReference.id,
        normalizedModelNumber: normalizeProductModelNumber(savedProduct.modelNumber),
      })
    }
    transaction.set(productReference, serializeProduct(savedProduct))
    return savedProduct
  })
}

export const createProductId = () => doc(productsCollection).id

export async function saveProduct(product) {
  if (!product?.id) throw new Error('A Firestore product ID is required.')
  if (Object.prototype.hasOwnProperty.call(product, 'hsnCode')) {
    assertValidHsnCode(product.hsnCode)
  }
  const productReference = doc(productsCollection, String(product.id))
  const existingProducts = (await getDocs(productsCollection)).docs.map(
    (snapshotDocument) => ({
      ...snapshotDocument.data(),
      id: snapshotDocument.id,
    }),
  )
  const existingProduct = existingProducts.find(
    (item) => String(item.id) === String(product.id),
  )
  const currentModelNumber = existingProduct?.modelNumber || ''
  const requestedModelNumber = Object.prototype.hasOwnProperty.call(product, 'modelNumber')
    ? product.modelNumber
    : currentModelNumber
  const modelNumberChanged =
    normalizeProductModelNumber(requestedModelNumber) !==
    normalizeProductModelNumber(currentModelNumber)
  if (modelNumberChanged) {
    assertUniqueProductModelNumber(existingProducts, requestedModelNumber, product.id)
  }
  if (Object.prototype.hasOwnProperty.call(product, 'sku')) {
    assertUniqueSkuSequence(product.sku, existingProducts, product.id)
  }
  return runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(productReference)
    if (!snapshot.exists()) throw new Error('Product not found.')
    const existingProduct = snapshot.data()
    const savedModelNumber = Object.prototype.hasOwnProperty.call(product, 'modelNumber')
      ? String(product.modelNumber || '').trim()
      : existingProduct.modelNumber
    const storedModelNumberChanged =
      normalizeProductModelNumber(savedModelNumber) !==
      normalizeProductModelNumber(existingProduct.modelNumber)
    const nextModelNumberReference = storedModelNumberChanged
      ? modelNumberClaimReference(savedModelNumber)
      : null
    const previousModelNumberReference = storedModelNumberChanged
      ? modelNumberClaimReference(existingProduct.modelNumber)
      : null
    const [nextModelNumberSnapshot, previousModelNumberSnapshot] = await Promise.all([
      nextModelNumberReference ? transaction.get(nextModelNumberReference) : null,
      previousModelNumberReference &&
        previousModelNumberReference.path !== nextModelNumberReference?.path
        ? transaction.get(previousModelNumberReference)
        : null,
    ])
    assertAvailableModelNumberClaim(nextModelNumberSnapshot, productReference.id)
    const savedProduct = {
      ...protectProductInventory(existingProduct, product),
      modelNumber: savedModelNumber,
      slug: existingProduct.slug || await uniqueProductSlug(
        transaction,
        slugify(product.name || existingProduct.name) || 'product',
        productReference.id,
      ),
      ...(Object.prototype.hasOwnProperty.call(product, 'sku')
        ? {
            sku: updateProductSku(
              existingProduct.sku,
              product.sku,
              product.category || existingProduct.category,
              product.subcategory || existingProduct.subcategory,
            ),
          }
        : {}),
    }
    const mergedProduct = { ...existingProduct, ...savedProduct }
    savedProduct.createdAt = existingProduct.createdAt || savedProduct.createdAt
    savedProduct.updatedAt = productContentChanged(existingProduct, mergedProduct)
      ? new Date().toISOString()
      : existingProduct.updatedAt
    if (nextModelNumberReference) {
      transaction.set(nextModelNumberReference, {
        productId: productReference.id,
        normalizedModelNumber: normalizeProductModelNumber(savedModelNumber),
      })
    }
    if (
      previousModelNumberReference &&
      previousModelNumberReference.path !== nextModelNumberReference?.path &&
      previousModelNumberSnapshot?.data()?.productId === productReference.id
    ) {
      transaction.delete(previousModelNumberReference)
    }
    transaction.set(
      productReference,
      serializeProductUpdate(savedProduct),
      { merge: true },
    )
    return savedProduct
  })
}

export async function saveProducts(products, { batchSize = 50 } = {}) {
  const savedProducts = []
  for (let index = 0; index < products.length; index += batchSize) {
    const batch = products.slice(index, index + batchSize)
    savedProducts.push(...(await Promise.all(batch.map((product) => saveProduct(product)))))
  }
  return savedProducts
}

export async function removeProduct(productId) {
  if (!productId) throw new Error('A Firestore product ID is required.')
  const productReference = doc(productsCollection, String(productId))
  const existingProducts = (await getDocs(productsCollection)).docs.map(
    (snapshotDocument) => snapshotDocument.data(),
  )
  const highestExistingSequence = getHighestSkuSequence(existingProducts)

  await runTransaction(db, async (transaction) => {
    const [counterSnapshot, productSnapshot] = await Promise.all([
      transaction.get(productSkuCounterReference),
      transaction.get(productReference),
    ])
    if (!productSnapshot.exists()) throw new Error('Product not found.')
    const modelNumberReference = modelNumberClaimReference(
      productSnapshot.data().modelNumber,
    )
    const modelNumberSnapshot = modelNumberReference
      ? await transaction.get(modelNumberReference)
      : null
    const counterSequence = counterSnapshot.exists()
      ? Number(counterSnapshot.data().lastSequence) || 0
      : 0
    if (
      highestExistingSequence > 0 &&
      (!counterSnapshot.exists() || highestExistingSequence > counterSequence)
    ) {
      transaction.set(productSkuCounterReference, {
        lastSequence: Math.max(highestExistingSequence, counterSequence),
      })
    }
    if (modelNumberSnapshot?.data()?.productId === productReference.id) {
      transaction.delete(modelNumberReference)
    }
    transaction.delete(productReference)
  })
}

export async function updateProductRatingStats(productId, reviews = []) {
  if (!productId) return
  const published = reviews.filter(
    (review) => String(review.productId) === String(productId) && review.status === 'Published',
  )
  const count = published.length
  const sum = published.reduce((total, item) => total + (Number(item.rating) || 0), 0)
  const average = count > 0 ? Math.round((sum / count) * 10) / 10 : 0
  await saveProduct({
    id: productId,
    rating: average,
    reviewsCount: count,
  })
}
