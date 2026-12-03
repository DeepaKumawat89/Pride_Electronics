import { getApplicablePricingTier } from '../../utils/productPricing.js'

export const FREE_SHIPPING_THRESHOLD = 0
export const STANDARD_SHIPPING_CHARGE = 80
export const MINIMUM_ORDER_VALUE = 100
export const MINIMUM_ORDER_MESSAGE = `Minimum order value is ₹${MINIMUM_ORDER_VALUE} (excluding GST and delivery charges).`
export const minimumOrderAmountIsMet = (
  taxableSubtotal,
  minimumOrderEnabled = true,
) => !minimumOrderEnabled || Number(taxableSubtotal) >= MINIMUM_ORDER_VALUE

const DEFAULT_TAX_RATE = 18
const SHIPPING_TAX_TREATMENTS = ['fixed', 'product-rates', 'exempt']
const DELIVERY_IDS = ['office_pickup', 'porter', 'standard_delivery']
const CHECKOUT_ERROR = 'Firebase returned an inconsistent checkout calculation. Please try again.'

/* -------------------------------------------------------------------------- */
/* Money and tax helpers                                                      */
/* -------------------------------------------------------------------------- */

const normalize = (value) => String(value || '').trim().toLowerCase()
const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100

const sumField = (rows, key) => rows.reduce((sum, row) => sum + Number(row[key] || 0), 0)

const normalizeTaxRate = (value, fallback = DEFAULT_TAX_RATE) => {
  const rate = Number(value ?? fallback)
  return Number.isFinite(rate) ? Math.max(0, Math.min(100, rate)) : 0
}

const normalizeSupplyType = (supplyType) =>
  supplyType === 'inter-state' ? 'inter-state' : 'intra-state'

/** Splits GST into CGST/SGST (intra-state) or IGST (inter-state). */
const taxComponentsFor = (taxableValue, gstRate, supplyType) => {
  const taxable = roundMoney(taxableValue)
  const rate = normalizeTaxRate(gstRate, 0)
  const gstAmount = roundMoney((taxable * rate) / 100)
  if (supplyType === 'inter-state') {
    return { cgst: 0, sgst: 0, igst: gstAmount, gstAmount }
  }
  const cgst = roundMoney(gstAmount / 2)
  const sgst = roundMoney(gstAmount - cgst)
  return { cgst, sgst, igst: 0, gstAmount }
}

/* -------------------------------------------------------------------------- */
/* Payment amount checks                                                      */
/* -------------------------------------------------------------------------- */

export const toPaymentAmount = (amountInRupees) => Math.round(Number(amountInRupees) * 100)

export const paymentAmountMatchesCheckout = (checkoutTotal, orderAmount, quoteTotalPaise) => {
  const checkoutAmountPaise = toPaymentAmount(checkoutTotal)
  const gatewayAmountPaise = Number(orderAmount)
  const quotedAmountPaise =
    quoteTotalPaise == null ? gatewayAmountPaise : Number(quoteTotalPaise)
  return (
    Number.isInteger(checkoutAmountPaise) &&
    Number.isInteger(gatewayAmountPaise) &&
    Number.isInteger(quotedAmountPaise) &&
    checkoutAmountPaise === quotedAmountPaise &&
    quotedAmountPaise === gatewayAmountPaise
  )
}

/* -------------------------------------------------------------------------- */
/* Server quote verification                                                  */
/* -------------------------------------------------------------------------- */

const hasInvalidLineTaxes = (pricing) => {
  const { lineTaxes } = pricing
  if (lineTaxes.length < 1) return true

  const invalidLine = lineTaxes.some((item) => {
    const taxableValue = roundMoney(item.taxableValue)
    const gstRate = normalizeTaxRate(item.taxRate, 0)
    const expectedLineTax = roundMoney((taxableValue * gstRate) / 100)
    return (
      !Number.isFinite(taxableValue) ||
      taxableValue < 0 ||
      roundMoney(item.lineTax) !== expectedLineTax ||
      roundMoney(item.lineTotal) !== roundMoney(taxableValue + expectedLineTax)
    )
  })
  return invalidLine || roundMoney(sumField(lineTaxes, 'lineTax')) !== pricing.productTax
}

const hasInvalidShippingTax = (pricing) => {
  const { shippingTaxBreakdown: breakdown, shippingTaxTreatment: treatment, lineTaxes } = pricing

  if (!SHIPPING_TAX_TREATMENTS.includes(treatment)) return true

  const invalidBreakdownRow = breakdown.some((item, index) => {
    const taxableValue = roundMoney(item.taxableValue)
    const gstRate = normalizeTaxRate(item.gstRate, 0)
    const matchingItem = lineTaxes[index]
    return (
      !Number.isFinite(taxableValue) ||
      taxableValue < 0 ||
      roundMoney(item.gstAmount) !== roundMoney((taxableValue * gstRate) / 100) ||
      (treatment === 'product-rates' &&
        (!matchingItem ||
          String(item.productId || '') !== String(matchingItem.productId || '') ||
          String(item.variantId || '') !== String(matchingItem.variantId || '') ||
          gstRate !== normalizeTaxRate(matchingItem.taxRate, 0)))
    )
  })
  if (invalidBreakdownRow) return true

  const invalidFixed =
    treatment === 'fixed' &&
    (breakdown.length !== 1 ||
      normalizeTaxRate(breakdown[0]?.gstRate, 0) !== normalizeTaxRate(pricing.shippingTaxRate, 0))
  const invalidProductRates =
    treatment === 'product-rates' && breakdown.length !== lineTaxes.length
  if (invalidFixed || invalidProductRates) return true

  if (roundMoney(sumField(breakdown, 'gstAmount')) !== pricing.shippingTax) return true

  return treatment === 'exempt'
    ? breakdown.length !== 0 || pricing.shippingTax !== 0
    : roundMoney(sumField(breakdown, 'taxableValue')) !== pricing.shipping
}

const hasInvalidTotals = (pricing, gatewayAmount, minimumOrderEnabled) => {
  const expectedTotal = roundMoney(pricing.taxableSubtotal + pricing.shipping + pricing.tax)
  const expectedTotalPaise = toPaymentAmount(expectedTotal)
  return (
    !minimumOrderAmountIsMet(pricing.taxableSubtotal, minimumOrderEnabled) ||
    pricing.taxableSubtotal !== roundMoney(pricing.sellingSubtotal - pricing.couponDiscount) ||
    pricing.tax !== roundMoney(pricing.productTax + pricing.shippingTax) ||
    pricing.tax !== roundMoney(pricing.cgst + pricing.sgst + pricing.igst) ||
    pricing.total !== expectedTotal ||
    !Number.isInteger(pricing.totalPaise) ||
    pricing.totalPaise !== expectedTotalPaise ||
    Number(gatewayAmount) !== expectedTotalPaise
  )
}

/** Rebuilds pricing from a server quote and throws if any figure is inconsistent. */
export function authoritativePricingFromQuote(
  quote = {},
  gatewayAmount,
  minimumOrderEnabled = true,
) {
  const pricing = {
    sellingSubtotal: roundMoney(quote.sellingSubtotal),
    taxableSubtotal: roundMoney(quote.taxableSubtotal),
    couponDiscount: roundMoney(quote.couponDiscount),
    shipping: roundMoney(quote.shipping),
    productTax: roundMoney(quote.productTax),
    shippingTax: roundMoney(quote.shippingTax),
    tax: roundMoney(quote.tax),
    cgst: roundMoney(quote.cgst),
    sgst: roundMoney(quote.sgst),
    igst: roundMoney(quote.igst),
    total: roundMoney(quote.total),
    totalPaise: Number(quote.totalPaise),
    supplyType: normalizeSupplyType(quote.supplyType),
    shippingTaxRate: Number(quote.shippingTaxRate || 0),
    shippingTaxTreatment: String(quote.shippingTaxTreatment || 'exempt'),
    shippingTaxBreakdown: Array.isArray(quote.shippingTaxBreakdown)
      ? quote.shippingTaxBreakdown
      : [],
    lineTaxes: Array.isArray(quote.items) ? quote.items : [],
  }

  const monetaryValues = [
    pricing.sellingSubtotal,
    pricing.taxableSubtotal,
    pricing.couponDiscount,
    pricing.shipping,
    pricing.productTax,
    pricing.shippingTax,
    pricing.tax,
    pricing.cgst,
    pricing.sgst,
    pricing.igst,
    pricing.total,
  ]

  if (
    monetaryValues.some((value) => !Number.isFinite(value) || value < 0) ||
    hasInvalidLineTaxes(pricing) ||
    hasInvalidShippingTax(pricing) ||
    hasInvalidTotals(pricing, gatewayAmount, minimumOrderEnabled)
  ) {
    throw new Error(CHECKOUT_ERROR)
  }

  return pricing
}

/* -------------------------------------------------------------------------- */
/* Coupons                                                                    */
/* -------------------------------------------------------------------------- */

const appliesToProduct = (coupon, product) => {
  const products = coupon.applicableProducts || []
  const categories = coupon.applicableCategories || []
  if (!products.length && !categories.length) return true
  return (
    products.some(
      (value) =>
        String(value) === String(product.id) || normalize(value) === normalize(product.name),
    ) || categories.some((value) => normalize(value) === normalize(product.category))
  )
}

const rejectedCoupon = (status, code, message) => ({
  status,
  code,
  discount: 0,
  freeShipping: false,
  message,
})

const calculateRawDiscount = (coupon, eligibleSubtotal) => {
  if (coupon.discountType === 'Percentage') {
    return (eligibleSubtotal * Number(coupon.amount || 0)) / 100
  }
  if (coupon.discountType === 'Fixed Amount') return Number(coupon.amount || 0)
  return 0
}

export function validateCartCoupon(code, subtotal, now = new Date(), coupons = [], context = {}) {
  const normalizedCode = String(code || '').trim().toUpperCase()
  if (!normalizedCode) return rejectedCoupon('empty', '', '')

  const reject = (status, message) => rejectedCoupon(status, normalizedCode, message)
  const coupon = coupons.find((item) => item.code.toUpperCase() === normalizedCode)

  if (!coupon || coupon.enabled === false) {
    return reject('invalid', 'This coupon code is not valid.')
  }
  if (coupon.startDate && now < new Date(`${coupon.startDate}T00:00:00`)) {
    return reject('not-started', `${normalizedCode} is not active yet.`)
  }
  if (coupon.endDate && now > new Date(`${coupon.endDate}T23:59:59`)) {
    return reject('expired', `${normalizedCode} has expired.`)
  }
  if (
    Number(coupon.usageLimit) > 0 &&
    Number(coupon.usageCount || 0) >= Number(coupon.usageLimit)
  ) {
    return reject('usage-limit-reached', `${normalizedCode} has reached its usage limit.`)
  }
  if (context.userKey && Number(coupon.perUserLimit) > 0) {
    const userUsage = Number(coupon.usageBy?.[normalize(context.userKey)] || 0)
    if (userUsage >= Number(coupon.perUserLimit)) {
      return reject(
        'user-limit-reached',
        `You have already used ${normalizedCode} the maximum number of times.`,
      )
    }
  }
  if (subtotal < Number(coupon.minimumOrder || 0)) {
    return reject(
      'minimum-not-reached',
      `Minimum order value of ₹${Number(coupon.minimumOrder).toLocaleString('en-IN')} is required.`,
    )
  }

  const eligibleSubtotal = Number(context.eligibleSubtotal ?? subtotal)
  if (eligibleSubtotal <= 0) {
    return reject('not-applicable', `${normalizedCode} is not applicable to these products.`)
  }

  const maximumDiscount = Number(coupon.maximumDiscount || Infinity)
  return {
    status: 'applied',
    code: normalizedCode,
    discount: Math.min(calculateRawDiscount(coupon, eligibleSubtotal), maximumDiscount, eligibleSubtotal),
    freeShipping: coupon.discountType === 'Free Shipping',
    message: `${normalizedCode} applied successfully.`,
    coupon,
  }
}

/* -------------------------------------------------------------------------- */
/* Cart pricing                                                               */
/* -------------------------------------------------------------------------- */

/** Spreads the coupon discount across lines; the last line absorbs rounding drift. */
const buildLineTaxes = (lines, couponDiscount, sellingSubtotal, supplyType) => {
  let allocatedDiscount = 0
  return lines.map(({ product, tier, rawGross }, index) => {
    const grossAmount = roundMoney(rawGross)
    const discount =
      index === lines.length - 1
        ? roundMoney(Math.max(0, couponDiscount - allocatedDiscount))
        : roundMoney(sellingSubtotal ? (couponDiscount * grossAmount) / sellingSubtotal : 0)
    allocatedDiscount = roundMoney(allocatedDiscount + discount)
    const taxableValue = roundMoney(Math.max(0, grossAmount - discount))
    const gstRate = normalizeTaxRate(tier.taxRate, 0)
    return {
      productId: product.id,
      variantId: product.selectedVariantId || '',
      taxableValue,
      gstRate,
      ...taxComponentsFor(taxableValue, gstRate, supplyType),
    }
  })
}

/** Builds the GST breakdown for delivery charges according to the shipping tax treatment. */
const buildShippingTaxBreakdown = ({
  shipping,
  treatment,
  taxSettings,
  lineTaxes,
  taxableAmount,
  supplyType,
}) => {
  if (shipping <= 0) return []

  if (treatment === 'fixed') {
    const rate = normalizeTaxRate(taxSettings.shippingTaxRate, DEFAULT_TAX_RATE)
    return [
      {
        taxableValue: shipping,
        gstRate: rate,
        ...taxComponentsFor(shipping, rate, supplyType),
      },
    ]
  }

  if (treatment === 'product-rates') {
    let allocatedShipping = 0
    return lineTaxes.map((line, index) => {
      const taxableValue =
        index === lineTaxes.length - 1
          ? roundMoney(Math.max(0, shipping - allocatedShipping))
          : roundMoney(taxableAmount ? (shipping * line.taxableValue) / taxableAmount : 0)
      allocatedShipping = roundMoney(allocatedShipping + taxableValue)
      return {
        productId: line.productId,
        variantId: line.variantId,
        taxableValue,
        gstRate: line.gstRate,
        ...taxComponentsFor(taxableValue, line.gstRate, supplyType),
      }
    })
  }

  return []
}

export function calculateCartPricing(
  items,
  couponCode = '',
  now = new Date(),
  coupons = [],
  userKey = '',
  shippingSettings = {},
  taxSettings = {},
  supplyType = 'intra-state',
  deliveryId = 'office_pickup',
) {
  const normalizedSupplyType = normalizeSupplyType(supplyType)
  const normalizedCouponCode = String(couponCode || '').trim().toUpperCase()

  // Tier lookup and gross amount are computed once per item and reused below.
  const lines = items.map(({ product, quantity }) => {
    const tier = getApplicablePricingTier(product, quantity)
    return { product, tier, rawGross: tier.baseUnitPrice * Number(quantity || 0) }
  })

  const sellingSubtotal = roundMoney(lines.reduce((sum, line) => sum + line.rawGross, 0))
  const selectedCoupon = coupons.find(
    (coupon) => coupon.code.toUpperCase() === normalizedCouponCode,
  )
  const eligibleSubtotal = selectedCoupon
    ? roundMoney(
        lines.reduce(
          (sum, line) =>
            appliesToProduct(selectedCoupon, line.product) ? sum + line.rawGross : sum,
          0,
        ),
      )
    : sellingSubtotal

  const validatedCoupon = validateCartCoupon(couponCode, sellingSubtotal, now, coupons, {
    eligibleSubtotal,
    userKey,
  })
  const coupon = { ...validatedCoupon, discount: roundMoney(validatedCoupon.discount) }

  const normalizedDeliveryId = DELIVERY_IDS.includes(deliveryId) ? deliveryId : 'office_pickup'
  const configuredShippingCharge =
    normalizedDeliveryId === 'standard_delivery'
      ? Number(shippingSettings.standardCharge ?? STANDARD_SHIPPING_CHARGE)
      : 0
  const shipping = Number.isFinite(configuredShippingCharge)
    ? roundMoney(Math.max(0, configuredShippingCharge))
    : 0

  const lineTaxes = buildLineTaxes(lines, coupon.discount, sellingSubtotal, normalizedSupplyType)
  const taxableAmount = roundMoney(sumField(lineTaxes, 'taxableValue'))
  const productTax = roundMoney(sumField(lineTaxes, 'gstAmount'))

  const configuredTreatment = SHIPPING_TAX_TREATMENTS.includes(taxSettings.shippingTaxTreatment)
    ? taxSettings.shippingTaxTreatment
    : 'product-rates'
  const shippingTaxTreatment = shipping > 0 ? configuredTreatment : 'exempt'
  const shippingTaxBreakdown = buildShippingTaxBreakdown({
    shipping,
    treatment: shippingTaxTreatment,
    taxSettings,
    lineTaxes,
    taxableAmount,
    supplyType: normalizedSupplyType,
  })

  const shippingTax = roundMoney(sumField(shippingTaxBreakdown, 'gstAmount'))
  const shippingTaxRate =
    shippingTaxTreatment === 'fixed' ? Number(shippingTaxBreakdown[0]?.gstRate || 0) : 0
  const tax = roundMoney(productTax + shippingTax)
  const taxTotal = (key) =>
    roundMoney(sumField(lineTaxes, key) + sumField(shippingTaxBreakdown, key))

  return {
    sellingSubtotal,
    taxableSubtotal: taxableAmount,
    couponDiscount: coupon.discount,
    shipping,
    productTax,
    lineTaxes,
    shippingTax,
    shippingTaxRate,
    shippingTaxTreatment,
    shippingTaxBreakdown,
    tax,
    cgst: taxTotal('cgst'),
    sgst: taxTotal('sgst'),
    igst: taxTotal('igst'),
    supplyType: normalizedSupplyType,
    deliveryId: normalizedDeliveryId,
    preTaxTotal: roundMoney(Math.max(0, taxableAmount + shipping)),
    total: roundMoney(Math.max(0, taxableAmount + shipping + tax)),
    coupon,
  }
}
