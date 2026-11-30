import assert from 'node:assert/strict'
import test from 'node:test'

import {
  getProductAvailableStock,
  productForStorefront,
  productForVariant,
  variantCartKey,
} from '../src/utils/productVariants.js'
import { protectProductInventory } from '../src/admin/utils/productInventoryProtection.js'
import { matchesProductQuery } from '../src/user/utils/productSearch.js'

const product = {
  id: 'sensor-1',
  name: 'Proximity Sensor',
  sku: 'SENSOR',
  price: 999,
  pricingModel: 'gst-exclusive-v1',
  priceIncludesTax: false,
  taxRate: 18,
  stock: 8,
  reservedStock: 1,
  images: ['base.webp'],
  technicalSpecifications: [
    { fieldId: 'range', label: 'Sensing range', value: '4 mm' },
  ],
  variants: [
    {
      id: 'm12',
      name: 'M12 · 10–30 V DC',
      sku: 'SENSOR-M12',
      modelNumber: 'PRX-M12',
      price: 700,
      stock: 5,
      reservedStock: 1,
      images: ['m12.webp'],
      technicalSpecifications: [
        { fieldId: 'range', label: 'Sensing range', value: '8 mm' },
        { fieldId: 'voltage', label: 'Supply voltage', value: '10–30 V DC' },
      ],
    },
    {
      id: 'm18',
      name: 'M18 · 24 V DC',
      sku: 'SENSOR-M18',
      price: 900,
      stock: 3,
      reservedStock: 0,
    },
  ],
}

test('selected variant produces an effective product without changing the base product', () => {
  const selected = productForVariant(product, 'm12')
  assert.equal(selected.selectedVariantId, 'm12')
  assert.equal(selected.price, 700)
  assert.equal(selected.stock, 4)
  assert.equal(selected.image, 'm12.webp')
  assert.equal(selected.modelNumber, 'PRX-M12')
  assert.equal(
    selected.technicalSpecifications.find((field) => field.fieldId === 'range').value,
    '8 mm',
  )
  assert.equal(product.price, 999)
  assert.equal(product.variants[0].stock, 5)
})
test('variant availability and cart identity are scoped per variant', () => {
  assert.equal(getProductAvailableStock(product), 7)
  assert.equal(variantCartKey(product.id, 'm12'), 'sensor-1::m12')
  assert.equal(variantCartKey(product.id, 'm18'), 'sensor-1::m18')
  assert.equal(variantCartKey(product.id), 'sensor-1')
})

test('storefront products expose sellable stock without subtracting reservations twice', () => {
  const storefrontProduct = productForStorefront(product)
  assert.equal(storefrontProduct.stock, 7)
  assert.equal(storefrontProduct.reservedStock, 0)
  assert.equal(getProductAvailableStock(storefrontProduct), 7)
  assert.equal(storefrontProduct.variants[0].stock, 4)
  assert.equal(storefrontProduct.variants[0].reservedStock, 0)
  assert.equal(productForVariant(storefrontProduct, 'm12').stock, 4)

  const nonVariantProduct = productForStorefront({
    id: 'controller-1',
    stock: 8,
    reservedStock: 3,
  })
  assert.equal(nonVariantProduct.stock, 5)
  assert.equal(nonVariantProduct.reservedStock, 0)
  assert.equal(getProductAvailableStock(nonVariantProduct), 5)
})

test('storefront search finds base and variant-specific product data', () => {
  assert.equal(matchesProductQuery(product, 'proximity'), true)
  assert.equal(matchesProductQuery(product, 'SENSOR-M12'), true)
  assert.equal(matchesProductQuery(product, 'PRX-M12'), true)
  assert.equal(matchesProductQuery(product, '10–30 V DC'), true)
  assert.equal(matchesProductQuery(product, 'nonexistent variant'), false)
})

test('product editor inventory protection preserves reservations and rejects stale writes', () => {
  const existing = {
    stock: 8,
    reservedStock: 3,
    updatedAt: '2026-11-30T10:05:00.000Z',
    variants: [
      { id: 'a', name: 'A', stock: 5, reservedStock: 2 },
      { id: 'b', name: 'B', stock: 3, reservedStock: 1 },
    ],
  }
  assert.throws(() => protectProductInventory(existing, {
    ...existing,
    stock: 9,
    updatedAt: '2026-11-30T10:00:00.000Z',
  }), /Inventory changed/)
  assert.throws(() => protectProductInventory(existing, {
    ...existing,
    variants: [
      { id: 'a', name: 'A updated', stock: 6, reservedStock: 0 },
      { id: 'b', name: 'B', stock: 3, reservedStock: 0 },
    ],
  }), /cannot be changed while this product has reserved stock/)
  const saved = protectProductInventory({
    ...existing,
    reservedStock: 0,
    variants: existing.variants.map((variant) => ({ ...variant, reservedStock: 0 })),
  }, {
    ...existing,
    reservedStock: 0,
    variants: existing.variants.map((variant) => ({
      ...variant,
      stock: variant.stock + 1,
      reservedStock: 0,
    })),
  })
  assert.equal(saved.stock, 10)
  assert.equal(saved.reservedStock, 0)
  assert.throws(() => protectProductInventory(existing, {
    ...existing,
    variants: [{ id: 'a', stock: 5 }],
  }), /reserved stock/)
})
