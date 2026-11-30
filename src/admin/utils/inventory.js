const cloneProduct = (product) => ({
  ...product,
  variants: Array.isArray(product.variants)
    ? product.variants.map((variant) => ({ ...variant }))
    : [],
})

const availableInventory = (inventory) =>
  Math.max(0, Number(inventory?.stock || 0) - Number(inventory?.reservedStock || 0))

const historyEntry = ({
  product,
  variant,
  action,
  quantity,
  stockBefore,
  stockAfter,
  reservedBefore,
  reservedAfter,
  reference,
  note,
  timestamp,
}) => ({
  id: `${timestamp}-${product.id}-${variant?.id || 'product'}-${action}-${reference || 'manual'}`,
  productId: product.id,
  ...(variant ? { variantId: variant.id, variant: variant.name } : {}),
  productName: variant ? `${product.name} — ${variant.name}` : product.name,
  sku: variant?.sku || product.sku || `PE-${String(product.id).padStart(4, '0')}`,
  action,
  quantity,
  stockBefore,
  stockAfter,
  reservedBefore,
  reservedAfter,
  availableBefore: Math.max(0, stockBefore - reservedBefore),
  availableAfter: Math.max(0, stockAfter - reservedAfter),
  reference: reference || 'Manual adjustment',
  note: note || '',
  timestamp,
})

export const getAvailableStock = (product) => {
  const variants = Array.isArray(product?.variants) ? product.variants : []
  return variants.length
    ? variants.reduce((total, variant) => total + availableInventory(variant), 0)
    : availableInventory(product)
}

export function adjustProductStock(
  products,
  productId,
  adjustment,
  timestamp = new Date().toISOString(),
) {
  const nextProducts = products.map(cloneProduct)
  const product = nextProducts.find((item) => item.id === productId)
  if (!product) return { products, history: [], error: 'Product not found.' }
  if (product.variants.length) {
    return {
      products,
      history: [],
      error: 'Adjust stock for this product in its individual variants.',
    }
  }

  const stockBefore = Number(product.stock)
  const reservedBefore = Number(product.reservedStock || 0)
  const quantity = Math.max(0, Number(adjustment.quantity) || 0)
  let stockAfter = stockBefore
  let action = ''

  if (adjustment.type === 'add') {
    if (!quantity) return { products, history: [], error: 'Enter stock to add.' }
    stockAfter += quantity
    action = 'Stock added'
  } else if (adjustment.type === 'remove') {
    if (!quantity) return { products, history: [], error: 'Enter stock to remove.' }
    if (quantity > getAvailableStock(product)) {
      return {
        products,
        history: [],
        error: 'Cannot remove stock that is reserved for open orders.',
      }
    }
    stockAfter -= quantity
    action = 'Stock removed'
  } else if (adjustment.type === 'adjust') {
    if (quantity < reservedBefore) {
      return {
        products,
        history: [],
        error: `Current stock cannot be lower than ${reservedBefore} reserved units.`,
      }
    }
    stockAfter = quantity
    action = 'Stock adjusted'
  }

  product.stock = stockAfter
  return {
    products: nextProducts,
    history: [
      historyEntry({
        product,
        action,
        quantity: Math.abs(stockAfter - stockBefore),
        stockBefore,
        stockAfter,
        reservedBefore,
        reservedAfter: reservedBefore,
        reference: 'Manual adjustment',
        note: adjustment.note,
        timestamp,
      }),
    ],
    error: '',
  }
}
