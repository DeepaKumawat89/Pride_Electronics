import { RETURN_POLICY_VALUES } from './productReturnPolicy.js'

const DECIMAL_INPUT_PATTERN = /^\d+(?:\.\d{1,2})?$/
const HSN_CODE_PATTERN = /^\d{8}$/
const MINIMUM_ORDER_QUANTITIES = [1, 2, 5, 10, 20, 50, 100]

const cleanText = (value) => String(value ?? '').trim()
const REUSABLE_MODEL_NUMBERS = new Set(['na', 'n/a'])

export const normalizeProductModelNumber = (value) => cleanText(value).toLowerCase()

export const isReusableProductModelNumber = (value) =>
  REUSABLE_MODEL_NUMBERS.has(normalizeProductModelNumber(value))

export const productModelNumberClaimId = (value) => {
  const normalized = normalizeProductModelNumber(value)
  if (!normalized || isReusableProductModelNumber(normalized)) return ''
  const bytes = new TextEncoder().encode(normalized)
  const encoded = btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/u, '')
  return `model_${encoded}`
}

export function findDuplicateProductModelNumbers(products = []) {
  const groups = new Map()
  products.forEach((product) => {
    const normalized = normalizeProductModelNumber(product?.modelNumber)
    if (!normalized || isReusableProductModelNumber(normalized)) return
    groups.set(normalized, [...(groups.get(normalized) || []), product])
  })
  return [...groups.entries()]
    .filter(([, matches]) => matches.length > 1)
    .map(([normalized, matches]) => ({
      normalized,
      modelNumber: cleanText(matches[0]?.modelNumber),
      products: matches,
    }))
}

export function productModelNumberExists(products = [], modelNumber, currentProductId = '') {
  const normalized = normalizeProductModelNumber(modelNumber)
  if (!normalized || isReusableProductModelNumber(normalized)) return false
  return products.some((product) =>
    String(product?.id || '') !== String(currentProductId || '') &&
    normalizeProductModelNumber(product?.modelNumber) === normalized,
  )
}

export function assertUniqueProductModelNumber(products, modelNumber, currentProductId = '') {
  if (!productModelNumberExists(products, modelNumber, currentProductId)) return
  const error = new Error('This model number already exists. Use a unique model number.')
  error.code = 'duplicate-model-number'
  throw error
}

export const isValidDecimalInput = (value, { allowZero = true } = {}) => {
  const text = cleanText(value)
  if (!DECIMAL_INPUT_PATTERN.test(text)) return false
  const amount = Number(text)
  return Number.isFinite(amount) && (allowZero ? amount >= 0 : amount > 0)
}

export const isValidHsnCode = (value) => {
  const text = cleanText(value)
  return !text || HSN_CODE_PATTERN.test(text)
}

export const roundToTwoDecimals = (value) =>
  Math.round((Number(value) + Number.EPSILON) * 100) / 100

export function validateProductForCreate(product = {}) {
  const errors = []
  const requiredText = [
    ['name', 'Product name'],
    ['brand', 'Brand'],
    ['description', 'Description'],
    ['categoryId', 'Category'],
    ['category', 'Category'],
    ['subcategoryId', 'Subcategory'],
    ['subcategory', 'Subcategory'],
    ['modelNumber', 'Model number'],
  ]

  requiredText.forEach(([field, label]) => {
    if (!cleanText(product[field])) errors.push(`${label} is required.`)
  })

  if (cleanText(product.name) && cleanText(product.name).length < 3) {
    errors.push('Product name must contain at least 3 characters.')
  }
  if (
    cleanText(product.description) &&
    cleanText(product.description).length < 20
  ) {
    errors.push('Description must contain at least 20 characters.')
  }
  if (cleanText(product.hsnCode) && !isValidHsnCode(product.hsnCode)) {
    errors.push('HSN Code must contain exactly 8 numeric digits.')
  }

  if (
    !Array.isArray(product.specs) ||
    !product.specs.some((item) => cleanText(item))
  ) {
    errors.push('Technical specifications are required.')
  }

  if (!isValidDecimalInput(product.price, { allowZero: false })) {
    errors.push('Selling price must be a positive INR amount with no more than 2 decimal places.')
  }

  if (!Number.isInteger(Number(product.stock)) || Number(product.stock) < 0) {
    errors.push('Stock must be a non-negative whole number.')
  }
  if (!MINIMUM_ORDER_QUANTITIES.includes(Number(product.minimumOrderQuantity ?? 1))) {
    errors.push('Select a valid minimum order quantity.')
  }
  if (product.pricingModel !== 'gst-exclusive-v1' || product.priceIncludesTax !== false) {
    errors.push('Products must use GST-exclusive selling prices.')
  }
  if (!isValidDecimalInput(product.taxRate) || Number(product.taxRate) > 100) {
    errors.push('GST must be between 0 and 100 with no more than 2 decimal places.')
  }
  const returnPolicy = product.returnPolicy
  const validPolicyType = typeof returnPolicy === 'string' &&
    RETURN_POLICY_VALUES.includes(returnPolicy)
  const validCustomPolicy = returnPolicy && typeof returnPolicy === 'object' &&
    !Array.isArray(returnPolicy) &&
    [2, 3].includes(Object.keys(returnPolicy).length) &&
    Object.keys(returnPolicy).every((key) =>
      ['type', 'conditions', 'useCustomConditions'].includes(key),
    ) &&
    RETURN_POLICY_VALUES.includes(returnPolicy.type) &&
    Boolean(cleanText(returnPolicy.conditions)) &&
    cleanText(returnPolicy.conditions).length <= 2000 &&
    (!Object.hasOwn(returnPolicy, 'useCustomConditions') ||
      typeof returnPolicy.useCustomConditions === 'boolean')
  const validLegacyPolicy = returnPolicy && typeof returnPolicy === 'object' &&
    !Array.isArray(returnPolicy) &&
    Object.keys(returnPolicy).length === 4 &&
    Object.keys(returnPolicy).every((key) =>
      ['type', 'days', 'conditions', 'customerRights'].includes(key),
    ) &&
    RETURN_POLICY_VALUES.includes(returnPolicy.type) &&
    Boolean(cleanText(returnPolicy.conditions)) &&
    cleanText(returnPolicy.conditions).length <= 2000 &&
    Boolean(cleanText(returnPolicy.customerRights)) &&
    cleanText(returnPolicy.customerRights).length <= 500 &&
    Number.isInteger(Number(returnPolicy.days)) &&
    (returnPolicy.type === 'non-returnable'
      ? Number(returnPolicy.days) === 0
      : Number(returnPolicy.days) >= 1 && Number(returnPolicy.days) <= 365)
  if (returnPolicy && !validPolicyType && !validCustomPolicy && !validLegacyPolicy) {
    errors.push('Select a valid return policy type.')
  }

  return errors
}

export function assertValidProductForCreate(product) {
  const errors = validateProductForCreate(product)
  if (errors.length) throw new Error(errors.join(' '))
}

export function assertValidHsnCode(value) {
  if (!isValidHsnCode(value)) {
    throw new Error('HSN Code must contain exactly 8 numeric digits.')
  }
}
