const timestampMillis = (value) => {
  if (value && typeof value.toMillis === 'function') return value.toMillis()
  const parsed = new Date(value || 0).getTime()
  return Number.isFinite(parsed) ? parsed : 0
}

const inventoryFingerprint = (product = {}) => JSON.stringify({
  stock: Number(product.stock || 0),
  reservedStock: Number(product.reservedStock || 0),
  variants: (product.variants || []).map((variant) => ({
    id: String(variant.id || ''),
    stock: Number(variant.stock || 0),
    reservedStock: Number(variant.reservedStock || 0),
  })),
})

export const protectProductInventory = (existingProduct, requestedProduct) => {
  const changesInventory = ['stock', 'reservedStock', 'variants'].some((key) =>
    Object.prototype.hasOwnProperty.call(requestedProduct, key),
  )
  if (!changesInventory) return requestedProduct
  if (
    requestedProduct.updatedAt && existingProduct.updatedAt &&
    timestampMillis(requestedProduct.updatedAt) !== timestampMillis(existingProduct.updatedAt) &&
    inventoryFingerprint(requestedProduct) !== inventoryFingerprint(existingProduct)
  ) {
    throw new Error(
      'Inventory changed while this product was open. Reload the product before changing stock or variants.',
    )
  }

  const existingVariants = Array.isArray(existingProduct.variants)
    ? existingProduct.variants
    : []
  const requestedVariants = Array.isArray(requestedProduct.variants)
    ? requestedProduct.variants
    : []
  if (requestedVariants.length) {
    if (
      existingVariants.length &&
      Number(existingProduct.reservedStock || 0) > 0 &&
      JSON.stringify(requestedVariants) !== JSON.stringify(existingVariants)
    ) {
      throw new Error(
        'Variant details or stock cannot be changed while this product has reserved stock.',
      )
    }
    if (!existingVariants.length && Number(existingProduct.reservedStock || 0) > 0) {
      throw new Error('Variants cannot be introduced while this product has reserved stock.')
    }
    const requestedIds = new Set(requestedVariants.map((variant) => String(variant.id)))
    const removedReservedVariant = existingVariants.find((variant) =>
      !requestedIds.has(String(variant.id)) && Number(variant.reservedStock || 0) > 0,
    )
    if (removedReservedVariant) {
      throw new Error('A variant with reserved stock cannot be removed.')
    }
    const existingById = new Map(existingVariants.map((variant) => [String(variant.id), variant]))
    const variants = requestedVariants.map((variant) => {
      const current = existingById.get(String(variant.id))
      const reservedStock = Number(current?.reservedStock || 0)
      const stock = Number(variant.stock)
      if (!Number.isSafeInteger(stock) || stock < reservedStock) {
        throw new Error(`Variant stock cannot be lower than ${reservedStock} reserved units.`)
      }
      return { ...variant, reservedStock }
    })
    return {
      ...requestedProduct,
      variants,
      stock: variants.reduce((total, variant) => total + Number(variant.stock), 0),
      reservedStock: variants.reduce(
        (total, variant) => total + Number(variant.reservedStock || 0),
        0,
      ),
    }
  }

  if (existingVariants.some((variant) => Number(variant.reservedStock || 0) > 0)) {
    throw new Error('Variants cannot be removed while variant stock is reserved.')
  }
  const reservedStock = Number(existingProduct.reservedStock || 0)
  const stock = Number(requestedProduct.stock ?? existingProduct.stock)
  if (!Number.isSafeInteger(stock) || stock < reservedStock) {
    throw new Error(`Product stock cannot be lower than ${reservedStock} reserved units.`)
  }
  return { ...requestedProduct, stock, reservedStock, variants: [] }
}
