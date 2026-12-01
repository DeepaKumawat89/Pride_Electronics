import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { hasValidPrice } from '../utils/currency'
import {
  productForVariant,
  productHasVariants,
  variantCartKey,
} from '../../utils/productVariants'
import { calculateProductUnitPrice } from '../../utils/productPricing'
import {
  clampProductQuantity,
  getProductMinimumOrderQuantity,
} from '../../utils/productMoq'

const MAX_PURCHASE_QUANTITY = 100

/* -------------------------------------------------------------------------- */
/* Pure helpers                                                               */
/* -------------------------------------------------------------------------- */

const productKey = (product) => variantCartKey(product.id, product.selectedVariantId)

const getStock = (product) => Math.max(0, Number(product.stock) || 0)

const getPurchaseLimit = (product) => Math.min(getStock(product), MAX_PURCHASE_QUANTITY)

/** Clamps to stock and MOQ; out-of-stock items keep at least their MOQ so they stay visible. */
const normalizeQuantity = (product, quantity) =>
  getStock(product) > 0
    ? clampProductQuantity(product, quantity, getPurchaseLimit(product))
    : Math.max(getProductMinimumOrderQuantity(product), quantity)

/** Returns the up-to-date product for a stored one, or null if it is no longer available. */
const resolveLiveProduct = (storedProduct, liveProducts) => {
  if (!Array.isArray(liveProducts)) return storedProduct
  const liveProduct = liveProducts.find((product) => product.id === storedProduct.id)
  if (!liveProduct) return null
  if (storedProduct.selectedVariantId) {
    return productForVariant(liveProduct, storedProduct.selectedVariantId)
  }
  return productHasVariants(liveProduct) ? null : liveProduct
}

const toPersistedRef = (product) => ({
  productId: product.id,
  ...(product.selectedVariantId ? { variantId: product.selectedVariantId } : {}),
})

/** Rebuilds a stored product from persisted ids, falling back to a bare reference. */
const hydrateProduct = (liveProducts, productId, variantId = '') => {
  const liveProduct = liveProducts?.find((product) => String(product.id) === String(productId))
  if (!liveProduct) return { id: productId, selectedVariantId: variantId || '' }
  if (!variantId) return liveProduct
  return (
    productForVariant(liveProduct, variantId) || {
      id: productId,
      selectedVariantId: variantId,
    }
  )
}

/* -------------------------------------------------------------------------- */
/* Hook                                                                       */
/* -------------------------------------------------------------------------- */

export function useCart(initialProduct, liveProducts = null) {
  const liveProductsRef = useRef(liveProducts)
  useEffect(() => {
    liveProductsRef.current = liveProducts
  }, [liveProducts])

  const [storedItems, setStoredItems] = useState(() =>
    initialProduct
      ? [{ product: initialProduct, quantity: getProductMinimumOrderQuantity(initialProduct) }]
      : [],
  )
  const [storedSavedItems, setStoredSavedItems] = useState([])

  // Items and the removed-product count are derived in one pass over the stored items.
  const { items, removedProductCount } = useMemo(() => {
    let removed = 0
    const resolved = storedItems.flatMap((item) => {
      const liveProduct = resolveLiveProduct(item.product, liveProducts)
      if (!liveProduct) {
        removed += 1
        return []
      }
      const quantity = normalizeQuantity(liveProduct, item.quantity)
      return [
        {
          key: productKey(liveProduct),
          product: liveProduct,
          quantity,
          priceChanged:
            calculateProductUnitPrice(item.product, quantity) !==
            calculateProductUnitPrice(liveProduct, quantity),
          quantityAdjusted: quantity !== item.quantity,
        },
      ]
    })
    return { items: resolved, removedProductCount: removed }
  }, [liveProducts, storedItems])

  const savedItems = useMemo(
    () =>
      storedSavedItems.flatMap(({ product }) => {
        const liveProduct = resolveLiveProduct(product, liveProducts)
        return liveProduct ? [{ key: productKey(liveProduct), product: liveProduct }] : []
      }),
    [liveProducts, storedSavedItems],
  )

  const add = useCallback(
    (product, quantity = 1) => {
      const liveBase = liveProducts?.find((item) => item.id === product.id)
      const needsVariant =
        (liveBase && productHasVariants(liveBase)) || productHasVariants(product)
      if (needsVariant && !product.selectedVariantId) return false

      const liveProduct = resolveLiveProduct(product, liveProducts)
      if (!liveProduct) return false
      const stock = getStock(liveProduct)
      if (!stock || !hasValidPrice(liveProduct.price)) return false
      const purchaseLimit = getPurchaseLimit(liveProduct)
      if (purchaseLimit < getProductMinimumOrderQuantity(liveProduct)) return false
      const key = productKey(liveProduct)

      setStoredItems((current) =>
        current.some((item) => productKey(item.product) === key)
          ? current.map((item) =>
              productKey(item.product) === key
                ? {
                    product: liveProduct,
                    quantity: clampProductQuantity(
                      liveProduct,
                      item.quantity + quantity,
                      purchaseLimit,
                    ),
                  }
                : item,
            )
          : [
              ...current,
              {
                product: liveProduct,
                quantity: clampProductQuantity(liveProduct, quantity, purchaseLimit),
              },
            ],
      )
      setStoredSavedItems((current) =>
        current.filter((item) => productKey(item.product) !== key),
      )
      return true
    },
    [liveProducts],
  )

  const changeQuantity = useCallback(
    (itemKey, amount) => {
      setStoredItems((current) =>
        current
          .map((item) => {
            if (productKey(item.product) !== itemKey) return item
            const liveProduct = resolveLiveProduct(item.product, liveProducts) || item.product
            const currentQuantity = normalizeQuantity(liveProduct, item.quantity)
            return {
              product: liveProduct,
              quantity: normalizeQuantity(liveProduct, currentQuantity + amount),
            }
          })
          .filter((item) => item.quantity > 0),
      )
    },
    [liveProducts],
  )

  const remove = useCallback(
    (itemKey) =>
      setStoredItems((current) => current.filter((item) => productKey(item.product) !== itemKey)),
    [],
  )

  const removeMany = useCallback((itemKeys) => {
    const keys = new Set(itemKeys)
    setStoredItems((current) => current.filter((item) => !keys.has(productKey(item.product))))
  }, [])

  const saveForLater = useCallback(
    (itemKey) => {
      const item = items.find((entry) => entry.key === itemKey)
      if (!item) return
      setStoredItems((current) =>
        current.filter((entry) => productKey(entry.product) !== itemKey),
      )
      setStoredSavedItems((current) =>
        current.some((entry) => productKey(entry.product) === itemKey)
          ? current
          : [...current, { product: item.product }],
      )
    },
    [items],
  )

  const moveToCart = useCallback(
    (itemKey) => {
      const item = savedItems.find((entry) => entry.key === itemKey)
      if (!item || Number(item.product.stock) <= 0) return false
      return add(item.product, 1)
    },
    [add, savedItems],
  )

  const removeSaved = useCallback(
    (itemKey) =>
      setStoredSavedItems((current) =>
        current.filter((item) => productKey(item.product) !== itemKey),
      ),
    [],
  )

  const removeUnavailable = useCallback(
    () =>
      setStoredItems((current) =>
        current.filter(
          (item) =>
            !Array.isArray(liveProducts) || Boolean(resolveLiveProduct(item.product, liveProducts)),
        ),
      ),
    [liveProducts],
  )

  const clear = useCallback(() => setStoredItems([]), [])

  /** Restores cart and saved items from persisted account data. */
  const hydrate = useCallback((account = {}) => {
    const currentProducts = liveProductsRef.current
    setStoredItems(
      (account.cartItems || []).map((item) => {
        const product = hydrateProduct(currentProducts, item.productId, item.variantId)
        return {
          product,
          quantity: Math.max(getProductMinimumOrderQuantity(product), Number(item.quantity) || 1),
        }
      }),
    )
    setStoredSavedItems(
      (account.savedCartItems || []).map((item) => ({
        product: hydrateProduct(currentProducts, item.productId || item, item.variantId),
      })),
    )
  }, [])

  const persistence = useMemo(
    () => ({
      cartItems: storedItems.map((item) => ({
        ...toPersistedRef(item.product),
        quantity: item.quantity,
      })),
      savedCartItems: storedSavedItems.map((item) => toPersistedRef(item.product)),
    }),
    [storedItems, storedSavedItems],
  )

  const subtotal = useMemo(
    () =>
      items.reduce(
        (sum, item) => sum + calculateProductUnitPrice(item.product, item.quantity) * item.quantity,
        0,
      ),
    [items],
  )

  const issues = useMemo(
    () => ({
      removedProductCount,
      hasOutOfStock: items.some(({ product }) => Number(product.stock) <= 0),
      hasInvalidPrice: items.some(({ product }) => !hasValidPrice(product.price)),
      hasPriceChanges: items.some((item) => item.priceChanged),
      hasQuantityAdjustments: items.some((item) => item.quantityAdjusted),
    }),
    [items, removedProductCount],
  )

  return {
    items,
    savedItems,
    count: items.length,
    subtotal,
    issues,
    add,
    changeQuantity,
    remove,
    removeMany,
    saveForLater,
    moveToCart,
    removeSaved,
    removeUnavailable,
    clear,
    hydrate,
    persistence,
  }
}