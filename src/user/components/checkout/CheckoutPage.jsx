import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Edit3,
  FileText,
  Info,
  LockKeyhole,
  MapPin,
  Minus,
  Package,
  Store,
  Truck,
  Pencil,
  Plus,
  ShoppingBag,
  Tag,
  Trash2,
} from 'lucide-react'
import { formatCurrency, hasValidPrice } from '../../utils/currency'
import { getApplicablePricingTier } from '../../../utils/productPricing'
import {
  getMinimumOrderQuantityMessage,
  getProductMinimumOrderQuantity,
  productMeetsMinimumOrderQuantity,
} from '../../../utils/productMoq'
import {
  calculateCartPricing,
  MINIMUM_ORDER_MESSAGE,
  MINIMUM_ORDER_VALUE,
} from '../../utils/cart'
import { getAddressValidationError, normalizeAddress } from '../../utils/address'
import { getIndianStateCode } from '../../utils/indianLocations'
import { initialShippingSettings } from '../../../data/shipping'
import {
  getGstDetailsError,
  initialInvoiceSettings,
  normalizeGstin,
} from '../../../data/invoice'
const createCheckoutRequestId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `checkout_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`

const createEstimatedDeliveryDate = (days) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

const formatCheckoutCurrency = (value) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0)

const PORTER_NOTICE = 'Please book Porter yourself and pay the delivery charges directly to Porter. No delivery charges will be collected by Pride Circuit.'
const OFFICE_PICKUP_ADDRESS = 'Office No. 237, 2nd Floor, XION Mall, Hinjawadi, Pune – 411057'
const CHECKOUT_DELIVERY_IDS = new Set(['office_pickup', 'porter', 'standard_delivery'])

const createDeliveryMethods = (shippingSettings) => [
  {
    id: 'standard_delivery',
    name: 'Standard Delivery',
    icon: Truck,
    description: `${shippingSettings.standardMinDays || 3}–${shippingSettings.standardMaxDays || 5} business days after dispatch.`,
    detail: `₹${Number(shippingSettings.standardCharge ?? 80).toLocaleString('en-IN')} plus applicable GST.`,
    enabled: shippingSettings.standardEnabled !== false,
  },
  {
    id: 'porter',
    name: 'Through Porter',
    icon: Package,
    description: 'Arrange a Porter pickup after we confirm that your order is ready.',
    detail: PORTER_NOTICE,
    enabled: shippingSettings.porter?.enabled !== false,
  },
  {
    id: 'office_pickup',
    name: 'Collect From Office',
    icon: Store,
    description: `Ready within ${Number(shippingSettings.pickup?.processingHours || 12)} hours; collect after confirmation.`,
    detail: `${shippingSettings.pickup?.address || OFFICE_PICKUP_ADDRESS}. ${shippingSettings.pickup?.schedule || 'Monday–Saturday, 10:00 AM–6:00 PM'}.`,
    enabled: shippingSettings.pickup?.enabled !== false,
  },
]

const createCheckoutAddress = (user, address = {}) => {
  const normalizedAddress = normalizeAddress(address)
  return {
    id: normalizedAddress.id || '',
    type: normalizedAddress.type || 'Shipping',
    label: normalizedAddress.label || 'Home',
    fullName: normalizedAddress.fullName || user?.name || '',
    phone: normalizedAddress.phone || user?.mobile || '',
    houseFlat: normalizedAddress.houseFlat || '',
    street: normalizedAddress.street || '',
    area: normalizedAddress.area || '',
    line1: normalizedAddress.line1 || '',
    landmark: normalizedAddress.landmark || '',
    city: normalizedAddress.city || '',
    state: normalizedAddress.state || '',
    pincode: normalizedAddress.pincode || '',
    isDefault: Boolean(normalizedAddress.isDefault),
  }
}

const paymentNoticeForError = (error) => {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '').toLowerCase()
  if (
    message.includes('expired') ||
    message.includes('cancelled') ||
    message.includes('canceled')
  ) {
    return {
      tone: 'amber',
      heading: 'Payment not completed',
      description: "You can try again whenever you're ready.",
    }
  }
  if (message.includes('browser could not be verified')) {
    return {
      tone: 'red',
      heading: 'Payment authentication failed',
      description: 'Refresh the page and try again.',
    }
  }
  if (
    code.includes('unauthenticated') ||
    message.includes('sign in') ||
    message.includes('session expired')
  ) {
    return {
      tone: 'red',
      heading: 'Session expired',
      description: 'Please sign in again to continue with your payment.',
    }
  }
  if (
    code.includes('unavailable') ||
    code.includes('deadline') ||
    message.includes('network') ||
    message.includes('connection') ||
    message.includes('timed out') ||
    message.includes('confirm') ||
    message.includes('verify')
  ) {
    return {
      tone: 'blue',
      heading: 'Payment verification in progress',
      description: 'We could not confirm the payment yet. Please check its status before trying again.',
    }
  }
  if (message.includes('cashfree') || message.includes('gateway')) {
    return {
      tone: 'red',
      heading: 'Payment service unavailable',
      description: 'The payment service is temporarily unavailable. Please try again shortly.',
    }
  }
  return {
    tone: 'red',
    heading: 'Payment failed',
    description: 'We could not complete your payment. Please check the payment status before trying again.',
  }
}

const paymentNoticeClasses = {
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
  blue: 'border-blue-200 bg-blue-50 text-blue-900',
  red: 'border-red-200 bg-red-50 text-red-800',
}

export function CheckoutPageSkeleton() {
  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f8faf7] text-slate-800" aria-live="polite" aria-busy="true">
      <div className="mx-auto max-w-[960px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
          <span className="inline-flex items-center gap-2 text-xs font-bold text-slate-700">
            <ArrowLeft size={16} /> Back to Cart
          </span>
        </div>
        <div className="mt-5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">Page 1 of 2</span>
          <h1 className="mt-1 text-2xl font-black text-slate-900">Address &amp; GST Details</h1>
        </div>
        <div className="mt-6 space-y-6">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-base font-extrabold text-slate-900">Delivery Address</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="storefront-skeleton h-12 rounded-xl" />
              ))}
            </div>
          </section>
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-base font-extrabold text-slate-900">Billing Address</h2>
            <div className="storefront-skeleton mt-5 h-16 rounded-2xl" />
          </section>
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
            <h2 className="text-base font-extrabold text-slate-900">GST Details</h2>
            <div className="storefront-skeleton mt-5 h-12 rounded-xl" />
          </section>
        </div>
      </div>
    </div>
  )
}

export default function CheckoutPage({
  items = [],
  initialCouponCode = '',
  coupons = [],
  savedAddresses = [],
  user,
  onSaveAddress,
  onPrepareCheckout,
  onBack,
  onPlaceOrder,
  onUpdateQuantity,
  onRemoveItem,
  onOpenPolicy,
  checkoutMode = 'cart',
  shippingSettings = initialShippingSettings,
  taxSettings = initialInvoiceSettings.tax,
  initialDraft = null,
  onDraftChange,
}) {
  useEffect(() => {
    const top = Math.max(0, Number(initialDraft?.scrollPosition) || 0)
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, top))
    return () => window.cancelAnimationFrame(frame)
  }, [initialDraft?.scrollPosition])

  const checkoutRequestId = useRef(createCheckoutRequestId())
  const paymentInFlight = useRef(false)
  const [orderConfirmationAttempt, setOrderConfirmationAttempt] = useState(null)

  // 2 separate page view state ('address' = Page 1: Address & GST, 'summary' = Page 2: Order Summary)
  const [activePage, setActivePage] = useState(initialDraft?.activePage === 'summary' ? 'summary' : 'address')
  const [checkoutAddresses, setCheckoutAddresses] = useState(initialDraft?.checkoutAddresses || null)

  // Delivery Address State
  const defaultDeliveryAddress = savedAddresses.find((address) => address.isDefault) || savedAddresses[0]
  const [deliveryAddressId, setDeliveryAddressId] = useState(initialDraft?.deliveryAddressId || defaultDeliveryAddress?.id || '')
  const [useManualDeliveryAddress, setUseManualDeliveryAddress] = useState(initialDraft?.useManualDeliveryAddress ?? savedAddresses.length === 0)
  const [deliveryAddressForm, setDeliveryAddressForm] = useState(() => createCheckoutAddress(user, initialDraft?.deliveryAddressForm))
  const [deliveryAddressError, setDeliveryAddressError] = useState('')

  // Billing Address State
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(initialDraft?.billingSameAsDelivery ?? true)
  const [billingAddressId, setBillingAddressId] = useState(initialDraft?.billingAddressId || defaultDeliveryAddress?.id || '')
  const [useManualBillingAddress, setUseManualBillingAddress] = useState(Boolean(initialDraft?.useManualBillingAddress))
  const [billingAddressForm, setBillingAddressForm] = useState(() => createCheckoutAddress(user, initialDraft?.billingAddressForm))
  const [billingAddressError, setBillingAddressError] = useState('')

  // Optional business tax identity. Billing and delivery remain independent,
  // which covers both bill-to/ship-to GST purchase variants.
  const [businessPurchase, setBusinessPurchase] = useState(
    initialDraft?.businessPurchase ?? Boolean(taxSettings.gstEnabled && user?.gstDetails?.gstin),
  )
  const [gstDetails, setGstDetails] = useState({
    legalName: initialDraft?.gstDetails?.legalName || user?.gstDetails?.legalName || '',
    tradeName: initialDraft?.gstDetails?.tradeName || user?.gstDetails?.tradeName || '',
    gstin: normalizeGstin(initialDraft?.gstDetails?.gstin || user?.gstDetails?.gstin),
  })
  const [gstDetailsError, setGstDetailsError] = useState('')

  // Page 1 global error
  const [page1Error, setPage1Error] = useState('')

  // Coupon & Payment State
  const [coupon, setCoupon] = useState(initialDraft?.coupon ?? initialCouponCode)
  const [appliedCoupon, setAppliedCoupon] = useState(initialDraft?.appliedCoupon ?? initialCouponCode)
  const [couponAttempted, setCouponAttempted] = useState(initialDraft?.couponAttempted ?? Boolean(initialCouponCode))
  const [paymentError, setPaymentError] = useState('')
  const [paymentNotice, setPaymentNotice] = useState(null)
  const [paying, setPaying] = useState(false)
  const [deliveryId, setDeliveryId] = useState(
    CHECKOUT_DELIVERY_IDS.has(initialDraft?.deliveryId)
      ? initialDraft.deliveryId
      : 'standard_delivery',
  )

  useEffect(() => {
    onDraftChange?.({
      activePage,
      checkoutAddresses,
      deliveryAddressId,
      useManualDeliveryAddress,
      deliveryAddressForm,
      billingSameAsDelivery,
      billingAddressId,
      useManualBillingAddress,
      billingAddressForm,
      businessPurchase,
      gstDetails,
      coupon,
      appliedCoupon,
      couponAttempted,
      deliveryId,
    })
  }, [
    activePage, appliedCoupon, billingAddressForm, billingAddressId,
    billingSameAsDelivery, businessPurchase, checkoutAddresses, coupon,
    couponAttempted, deliveryAddressForm, deliveryAddressId, deliveryId,
    gstDetails, onDraftChange, useManualBillingAddress,
    useManualDeliveryAddress,
  ])

  useEffect(() => {
    let frame = 0
    const rememberScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        onDraftChange?.({ scrollPosition: window.scrollY })
      })
    }
    window.addEventListener('scroll', rememberScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', rememberScroll)
      if (frame) window.cancelAnimationFrame(frame)
      onDraftChange?.({ scrollPosition: window.scrollY })
    }
  }, [onDraftChange])

  const cashfreePaymentsEnabled = import.meta.env.VITE_CASHFREE_PAYMENTS_ENABLED === 'true'
  const primaryActionLabel = 'Pay Now'

  // Active delivery address computation
  const selectedDeliveryAddress = useManualDeliveryAddress
    ? normalizeAddress(deliveryAddressForm)
    : (savedAddresses.find((address) => address.id === deliveryAddressId) || defaultDeliveryAddress)
  const deliveryMethods = useMemo(
    () => createDeliveryMethods(shippingSettings)
      .filter((method) => method.enabled),
    [shippingSettings],
  )

  useEffect(() => {
    const selectedMethod = deliveryMethods.find((method) => method.id === deliveryId)
    if (selectedMethod) return
    const fallback = deliveryMethods.find((method) => method.id === 'standard_delivery')
      || deliveryMethods[0]
    if (fallback) setDeliveryId(fallback.id)
  }, [deliveryId, deliveryMethods])

  // Active billing address computation
  const selectedBillingAddress = billingSameAsDelivery
    ? selectedDeliveryAddress
    : (useManualBillingAddress
        ? normalizeAddress(billingAddressForm)
        : (savedAddresses.find((address) => address.id === billingAddressId) || selectedDeliveryAddress))

  const sellerStateCode = String(taxSettings.stateCode || taxSettings.gstin?.slice(0, 2) || '')
    .padStart(2, '0')
  const placeOfSupplyStateCode = getIndianStateCode(selectedDeliveryAddress?.state)
  const supplyType = placeOfSupplyStateCode && sellerStateCode
    ? placeOfSupplyStateCode === sellerStateCode ? 'intra-state' : 'inter-state'
    : 'intra-state'

  // Pricing computation
  const pricing = calculateCartPricing(
    items,
    appliedCoupon,
    new Date(),
    coupons,
    user?.email,
    shippingSettings,
    taxSettings,
    supplyType,
    deliveryId,
  )

  const checkoutPricing = pricing
  const checkoutTotal = checkoutPricing.total
  const minimumOrderNotMet = checkoutPricing.taxableSubtotal < MINIMUM_ORDER_VALUE
  const minimumQuantityViolation = items.find(
    ({ product, quantity }) =>
      !productMeetsMinimumOrderQuantity(product, quantity),
  )
  const minimumQuantityError = minimumQuantityViolation
    ? getMinimumOrderQuantityMessage(minimumQuantityViolation.product)
    : ''

  const hasUnavailableItems = items.some(
    ({ product, quantity }) =>
      !hasValidPrice(product.price) ||
      Number(product.stock) <= 0 ||
      quantity > Number(product.stock) ||
      !productMeetsMinimumOrderQuantity(product, quantity),
  )

  // Coupon handling
  const handleApplyCoupon = (codeToApply = coupon) => {
    const trimmed = String(codeToApply || '').trim().toUpperCase()
    setCoupon(trimmed)
    setAppliedCoupon(trimmed)
    setCouponAttempted(true)
  }

  const handleClearCoupon = () => {
    setCoupon('')
    setAppliedCoupon('')
    setCouponAttempted(false)
  }

  const updateCheckoutQuantity = (itemKey, delta) => {
    onUpdateQuantity?.(itemKey, delta)
  }

  const removeCheckoutItem = (itemKey) => {
    onRemoveItem?.(itemKey)
  }

  // Address form toggles
  const openDeliveryAddressForm = (address) => {
    setDeliveryAddressForm(createCheckoutAddress(user, address))
    setDeliveryAddressError('')
    setUseManualDeliveryAddress(true)
  }

  const closeDeliveryAddressForm = () => {
    setDeliveryAddressForm(createCheckoutAddress(user))
    setDeliveryAddressError('')
    if (savedAddresses.length > 0) {
      setUseManualDeliveryAddress(false)
    }
  }

  const openBillingAddressForm = (address) => {
    setBillingAddressForm(createCheckoutAddress(user, address))
    setBillingAddressError('')
    setGstDetailsError('')
    setUseManualBillingAddress(true)
  }

  const closeBillingAddressForm = () => {
    setBillingAddressForm(createCheckoutAddress(user))
    setBillingAddressError('')
    setUseManualBillingAddress(false)
  }

  const editCheckoutDetails = () => {
    const deliveryAddress = checkoutAddresses?.delivery
    const billingAddress = checkoutAddresses?.billing

    if (deliveryAddress) {
      setDeliveryAddressId(deliveryAddress.id || '')
      setDeliveryAddressForm(createCheckoutAddress(user, deliveryAddress))
      setDeliveryAddressError('')
      setUseManualDeliveryAddress(true)
    }

    if (!billingSameAsDelivery && billingAddress) {
      setBillingAddressId(billingAddress.id || '')
      setBillingAddressForm(createCheckoutAddress(user, billingAddress))
      setBillingAddressError('')
      setUseManualBillingAddress(true)
    }

    setCheckoutAddresses(null)
    setPage1Error('')
    setActivePage('address')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Save Delivery Address inline
  const saveDeliveryAddressInline = () => {
    const validationError = getAddressValidationError(deliveryAddressForm, {
      requireStructured: true,
      addressType: 'delivery',
    })
    if (validationError) {
      setDeliveryAddressError(validationError)
      return null
    }
    const saved = onSaveAddress?.(normalizeAddress({
      ...deliveryAddressForm,
      fullName: deliveryAddressForm.fullName.trim(),
      phone: deliveryAddressForm.phone.trim(),
      houseFlat: deliveryAddressForm.houseFlat.trim(),
      street: deliveryAddressForm.street.trim(),
      area: deliveryAddressForm.area.trim(),
      landmark: deliveryAddressForm.landmark.trim(),
      city: deliveryAddressForm.city.trim(),
      state: deliveryAddressForm.state.trim(),
      pincode: deliveryAddressForm.pincode.trim(),
    }))
    if (saved?.id) {
      setDeliveryAddressId(saved.id)
      setDeliveryAddressForm(createCheckoutAddress(user, saved))
      setDeliveryAddressError('')
      setUseManualDeliveryAddress(false)
      return saved
    }
    return null
  }

  // Save Billing Address inline
  const saveBillingAddressInline = () => {
    const validationError = getAddressValidationError(billingAddressForm, {
      requireStructured: true,
      addressType: 'billing',
    })
    if (validationError) {
      setBillingAddressError(validationError)
      return null
    }
    const saved = onSaveAddress?.(normalizeAddress({
      ...billingAddressForm,
      fullName: billingAddressForm.fullName.trim(),
      phone: billingAddressForm.phone.trim(),
      houseFlat: billingAddressForm.houseFlat.trim(),
      street: billingAddressForm.street.trim(),
      area: billingAddressForm.area.trim(),
      landmark: billingAddressForm.landmark.trim(),
      city: billingAddressForm.city.trim(),
      state: billingAddressForm.state.trim(),
      pincode: billingAddressForm.pincode.trim(),
    }))
    if (saved?.id) {
      setBillingAddressId(saved.id)
      setBillingAddressForm(createCheckoutAddress(user, saved))
      setBillingAddressError('')
      setUseManualBillingAddress(false)
      return saved
    }
    return null
  }

  // Validate Page 1 & Navigate to Page 2
  const handleProceedToSummary = () => {
    setDeliveryAddressError('')
    setBillingAddressError('')
    setGstDetailsError('')
    setPage1Error('')

    if (minimumQuantityError) {
      setPage1Error(minimumQuantityError)
      return
    }
    if (minimumOrderNotMet) {
      setPage1Error(MINIMUM_ORDER_MESSAGE)
      return
    }
    // Capture immutable checkout addresses before Firebase account snapshots or
    // later form edits can change the saved-address collection beneath step 2.
    let checkoutDeliveryAddress = selectedDeliveryAddress
    if (useManualDeliveryAddress) {
      const saved = saveDeliveryAddressInline()
      if (!saved) {
        setPage1Error('Please fix delivery address errors before proceeding.')
        return
      }
      checkoutDeliveryAddress = saved
    } else {
      if (!checkoutDeliveryAddress) {
        setPage1Error('Please select a delivery address.')
        return
      }
      const validationError = getAddressValidationError(checkoutDeliveryAddress)
      if (validationError) {
        setPage1Error(validationError)
        return
      }
    }

    let checkoutBillingAddress = checkoutDeliveryAddress
    if (!billingSameAsDelivery) {
      if (useManualBillingAddress) {
        const saved = saveBillingAddressInline()
        if (!saved) {
          setPage1Error('Please fix billing address errors before proceeding.')
          return
        }
        checkoutBillingAddress = saved
      } else if (!selectedBillingAddress) {
        setPage1Error('Please select a billing address.')
        return
      } else {
        const validationError = getAddressValidationError(selectedBillingAddress, {
          addressType: 'billing',
        })
        if (validationError) {
          setPage1Error(validationError)
          return
        }
        checkoutBillingAddress = selectedBillingAddress
      }
    }


    let gstProfile = null
    if (businessPurchase) {
      const validationError = getGstDetailsError(gstDetails)
      if (validationError) {
        setGstDetailsError(validationError)
        setPage1Error('Please fix the GST details before proceeding.')
        return
      }
      gstProfile = {
        legalName: gstDetails.legalName.trim(),
        tradeName: gstDetails.tradeName.trim(),
        gstin: normalizeGstin(gstDetails.gstin),
      }
    }

    setCheckoutAddresses({
      delivery: normalizeAddress(checkoutDeliveryAddress),
      billing: normalizeAddress(checkoutBillingAddress),
      gstProfile,
    })
    setActivePage('summary')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  // Submit Order (Page 2)
  const submitOrder = async (event) => {
    if (event) event.preventDefault()
    if (paymentInFlight.current) return
    setPaymentError('')
    setPaymentNotice(null)

    const checkoutDeliveryAddress = checkoutAddresses?.delivery
    const checkoutBillingAddress = checkoutAddresses?.billing
    if (!checkoutDeliveryAddress) {
      setPaymentError('Select or save a delivery address before placing your order.')
      setActivePage('address')
      return
    }
    const addressValidationError = getAddressValidationError(checkoutDeliveryAddress)
    if (addressValidationError) {
      setPaymentError(addressValidationError)
      setActivePage('address')
      return
    }
    const billingValidationError = getAddressValidationError(checkoutBillingAddress, {
      addressType: 'billing',
    })
    if (billingValidationError) {
      setPaymentError(billingValidationError)
      setActivePage('address')
      return
    }

    if (orderConfirmationAttempt) {
      paymentInFlight.current = true
      setPaying(true)
      try {
        await onPlaceOrder(orderConfirmationAttempt)
      } catch (error) {
        setOrderConfirmationAttempt(orderConfirmationAttempt)
        setPaymentNotice(paymentNoticeForError(error))
        paymentInFlight.current = false
        setPaying(false)
      }
      return
    }

    if (minimumQuantityError) {
      setPaymentError(minimumQuantityError)
      return
    }
    if (!items.length || hasUnavailableItems) {
      setPaymentError('Your cart contains unavailable or invalid items. Return to your cart and review them before placing the order.')
      return
    }
    if (minimumOrderNotMet) {
      setPaymentError(MINIMUM_ORDER_MESSAGE)
      return
    }

    const checkoutDetails = {
      requestId: checkoutRequestId.current,
      checkoutMode: checkoutMode === 'buy-now' ? 'buy-now' : 'cart',
      address: checkoutDeliveryAddress,
      billingAddress: checkoutBillingAddress,
      gstProfile: checkoutAddresses?.gstProfile || null,
      payment: { type: 'Cashfree' },
      discount: checkoutPricing.couponDiscount,
      shipping: checkoutPricing.shipping,
      tax: checkoutPricing.tax,
      total: checkoutTotal,
      expectedTotalPaise: Math.round(checkoutTotal * 100),
      couponCode: pricing.coupon.status === 'applied' ? appliedCoupon : '',
      delivery: {
        id: deliveryId,
        name: deliveryMethods.find((method) => method.id === deliveryId)?.name,
        estimatedDate: deliveryId === 'standard_delivery'
          ? createEstimatedDeliveryDate(Number(shippingSettings.standardMaxDays || 5))
          : 'To be coordinated',
        ...(deliveryId === 'office_pickup' ? { pickupAddress: OFFICE_PICKUP_ADDRESS } : {}),
        ...(deliveryId === 'porter' ? { instructions: PORTER_NOTICE } : {}),
      },
    }

    paymentInFlight.current = true
    setPaying(true)

    try {
      await onPrepareCheckout?.()
    } catch (error) {
      setPaymentError(error.message || 'Unable to save your checkout details. Please try again.')
      paymentInFlight.current = false
      setPaying(false)
      return
    }

    const selectedCheckout = {
      ...checkoutDetails,
      paymentMethod: 'Cashfree',
    }
    try {
      const result = await onPlaceOrder(selectedCheckout)
      if (result?.keepCheckoutOpen) {
        if (result.restartCheckout) {
          checkoutRequestId.current = createCheckoutRequestId()
          setOrderConfirmationAttempt(null)
        }
        setPaymentNotice(result.notice || {
          tone: 'blue',
          heading: 'Payment verification in progress',
          description: 'We could not confirm the payment yet. Please check its status before trying again.',
        })
        paymentInFlight.current = false
        setPaying(false)
      }
    } catch (error) {
      setOrderConfirmationAttempt(selectedCheckout)
      setPaymentNotice(paymentNoticeForError(error))
      paymentInFlight.current = false
      setPaying(false)
    }
  }

  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f8faf7] text-slate-800">
      <div className="mx-auto max-w-[960px] px-4 py-6 sm:px-6 sm:py-8">

        {/* Top Header Bar */}
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
          {activePage === 'address' ? (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-[#397a4a] transition"
            >
              <ArrowLeft size={16} /> Back to Cart
            </button>
          ) : (
            <button
              type="button"
              onClick={editCheckoutDetails}
              className="inline-flex items-center gap-2 text-xs font-extrabold text-[#397a4a] hover:underline transition"
            >
              <ArrowLeft size={16} /> Back to Address & GST Details
            </button>
          )}
        </div>

        {/* Page Title & Subtitle */}
        <div className="mt-5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">
            {activePage === 'address' ? 'Page 1 of 2' : 'Page 2 of 2'}
          </span>
          <h1 className="text-2xl font-black text-slate-900 mt-1">
            {activePage === 'address' ? 'Address & GST Details' : 'Order Summary & Checkout'}
          </h1>
        </div>

        {/* ========================================================================= */}
        {/* PAGE 1: ADDRESS & GST DETAILS                                             */}
        {/* ========================================================================= */}
        {activePage === 'address' && (
          <div className="mt-6 space-y-6">
            
            {/* Delivery Address Section (Mandatory) */}
            <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <MapPin size={18} className="text-[#397a4a]" />
                  <h2 className="text-base font-extrabold text-slate-900">Delivery Address <span className="text-xs font-bold text-red-600">*</span></h2>
                </div>

                {Boolean(savedAddresses.length) && (
                  <button
                    type="button"
                    onClick={() => useManualDeliveryAddress ? closeDeliveryAddressForm() : openDeliveryAddressForm()}
                    className="text-xs font-bold text-[#397a4a] hover:underline"
                  >
                    {useManualDeliveryAddress ? 'Select from saved addresses' : '+ Add new address'}
                  </button>
                )}
              </div>

              {/* Saved Addresses List */}
              {!useManualDeliveryAddress && Boolean(savedAddresses.length) && (
                <div className="mt-4 space-y-3">
                  {savedAddresses.map((address) => {
                    const isSelected = selectedDeliveryAddress?.id === address.id
                    return (
                      <label
                        key={address.id}
                        className={`block cursor-pointer rounded-xl border-2 p-4 transition ${
                          isSelected
                            ? 'border-[#397a4a] bg-[#f5f9f5]'
                            : 'border-slate-100 bg-[#fafbfa] hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="delivery-address"
                              value={address.id}
                              checked={isSelected}
                              onChange={() => {
                                setDeliveryAddressId(address.id)
                                setPage1Error('')
                              }}
                              className="mt-0.5 size-4 border-slate-300 text-[#397a4a]"
                            />
                            <div>
                              <strong className="text-xs font-extrabold text-slate-900">{address.label === 'Office' ? 'Work' : address.label} — {address.fullName}</strong>
                              <span className="ml-2 text-[11px] font-semibold text-slate-500">({address.phone})</span>
                              <p className="mt-1 text-xs leading-5 text-slate-600">
                                {address.line1 || address.houseFlat || address.street}, {address.city}, {address.state} — <strong>{address.pincode}</strong>
                              </p>
                              {address.landmark && <p className="mt-0.5 text-[11px] text-slate-500">Landmark: {address.landmark}</p>}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault()
                              e.stopPropagation()
                              openDeliveryAddressForm(address)
                            }}
                            className="p-1 text-slate-400 hover:text-[#397a4a]"
                            title="Edit Address"
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      </label>
                    )
                  })}
                </div>
              )}

              {/* Manual Delivery Address Form */}
              {(useManualDeliveryAddress || !savedAddresses.length) && (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {deliveryAddressForm.id ? 'Edit Delivery Address' : 'Add Delivery Address'}
                    </h3>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">Full Name *</label>
                    <input
                      value={deliveryAddressForm.fullName}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, fullName: e.target.value })}
                      placeholder="e.g. Rahul Sharma"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">Mobile Number *</label>
                    <input
                      value={deliveryAddressForm.phone}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                      inputMode="tel"
                      pattern="[6-9][0-9]{9}"
                      placeholder="e.g. 9876543210"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">PIN Code *</label>
                    <input
                      inputMode="numeric"
                      pattern="[1-9][0-9]{5}"
                      value={deliveryAddressForm.pincode}
                      onChange={(e) => setDeliveryAddressForm({
                        ...deliveryAddressForm,
                        pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                      })}
                      placeholder="6-digit PIN code"
                      autoComplete="postal-code"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">City *</label>
                    <input
                      value={deliveryAddressForm.city}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, city: e.target.value })}
                      placeholder="City"
                      autoComplete="address-level2"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">State *</label>
                    <input
                      value={deliveryAddressForm.state}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, state: e.target.value })}
                      placeholder="State"
                      autoComplete="address-level1"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">Flat / House No., Building, Street *</label>
                    <input
                      value={deliveryAddressForm.line1}
                      onChange={(e) => setDeliveryAddressForm({
                        ...deliveryAddressForm,
                        houseFlat: e.target.value,
                        street: '',
                        area: '',
                        line1: e.target.value,
                      })}
                      placeholder="Flat 102, Green Apartments, MG Road"
                      autoComplete="street-address"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-slate-700">Landmark (Optional)</label>
                    <input
                      value={deliveryAddressForm.landmark}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, landmark: e.target.value })}
                      placeholder="Near a well-known place"
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="mb-2 block text-[11px] font-bold text-slate-700">Address Type</label>
                    <select
                      value={deliveryAddressForm.label}
                      onChange={(e) => setDeliveryAddressForm({ ...deliveryAddressForm, label: e.target.value })}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                    >
                      <option value="Home">Home</option>
                      <option value="Office">Work</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    {deliveryAddressError && <p className="mb-2 text-xs font-bold text-red-600">{deliveryAddressError}</p>}

                    {Boolean(savedAddresses.length) && (
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={closeDeliveryAddressForm}
                          className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={saveDeliveryAddressInline}
                          className="rounded-lg bg-[#253329] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#397a4a]"
                        >
                          Save Address
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Billing Address Section (Optional) */}
            <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80 sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <FileText size={18} className="text-[#397a4a]" />
                <h2 className="text-base font-extrabold text-slate-900">Billing Address <span className="text-xs font-normal text-slate-400">(Optional)</span></h2>
              </div>

              {/* Checkbox toggle: Billing address same as delivery */}
              <div className="mt-4">
                <label className="flex items-center gap-3 cursor-pointer rounded-xl bg-[#f8faf7] p-3.5 border border-slate-200/60">
                  <input
                    type="checkbox"
                    checked={billingSameAsDelivery}
                    onChange={(e) => {
                      setBillingSameAsDelivery(e.target.checked)
                      setBillingAddressError('')
                    }}
                    className="size-4 rounded border-slate-300 text-[#397a4a]"
                  />
                  <div>
                    <strong className="text-xs font-bold text-slate-900">Billing address is same as delivery address</strong>
                    <p className="text-[11px] text-slate-500">Uncheck if you need the invoice sent to a different address.</p>
                  </div>
                </label>
              </div>

              {/* Separate Billing Address options when unchecked */}
              {!billingSameAsDelivery && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Select Billing Address</h3>
                    {Boolean(savedAddresses.length) && (
                      <button
                        type="button"
                        onClick={() => useManualBillingAddress ? closeBillingAddressForm() : openBillingAddressForm()}
                        className="text-xs font-bold text-[#397a4a] hover:underline"
                      >
                        {useManualBillingAddress ? 'Select saved address' : '+ Add custom billing address'}
                      </button>
                    )}
                  </div>

                  {!useManualBillingAddress && Boolean(savedAddresses.length) && (
                    <div className="space-y-2">
                      {savedAddresses.map((address) => {
                        const isSelected = selectedBillingAddress?.id === address.id
                        return (
                          <label
                            key={address.id}
                            className={`block cursor-pointer rounded-xl border-2 p-3 transition ${
                              isSelected
                                ? 'border-[#397a4a] bg-[#f5f9f5]'
                                : 'border-slate-100 bg-[#fafbfa] hover:border-slate-300'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <input
                                type="radio"
                                name="billing-address"
                                value={address.id}
                                checked={isSelected}
                                onChange={() => setBillingAddressId(address.id)}
                                className="size-4 border-slate-300 text-[#397a4a]"
                              />
                              <div>
                                <strong className="text-xs font-bold text-slate-900">{address.label === 'Office' ? 'Work' : address.label} — {address.fullName}</strong>
                                <p className="text-xs text-slate-600">
                                  {address.line1 || address.houseFlat || address.street}, {address.city} ({address.pincode})
                                </p>
                              </div>
                            </div>
                          </label>
                        )
                      })}
                    </div>
                  )}

                  {(useManualBillingAddress || !savedAddresses.length) && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        value={billingAddressForm.fullName}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, fullName: e.target.value })}
                        placeholder="Full Name *"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.phone}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })}
                        placeholder="10-digit Phone Number *"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.houseFlat}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, houseFlat: e.target.value })}
                        placeholder="House / Flat / Building *"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.street}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, street: e.target.value, line1: '' })}
                        placeholder="Street / Area *"
                        autoComplete="street-address"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.area}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, area: e.target.value })}
                        placeholder="Locality / Area *"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.state}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, state: e.target.value })}
                        placeholder="State *"
                        autoComplete="address-level1"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        value={billingAddressForm.city}
                        onChange={(e) => setBillingAddressForm({ ...billingAddressForm, city: e.target.value })}
                        placeholder="City *"
                        autoComplete="address-level2"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none"
                      />
                      <input
                        inputMode="numeric"
                        pattern="[1-9][0-9]{5}"
                        value={billingAddressForm.pincode}
                        onChange={(e) => setBillingAddressForm({
                          ...billingAddressForm,
                          pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                        })}
                        placeholder="6-digit PIN code *"
                        autoComplete="postal-code"
                        className="h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none sm:col-span-2"
                      />
                      {billingAddressError && <p className="text-xs font-bold text-red-600 sm:col-span-2">{billingAddressError}</p>}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* Optional GST details; combined with the two address choices this
                explicitly supports all four personal/business invoice cases. */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <Building2 size={18} className="text-[#397a4a]" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Business GST Details</h2>
                  <p className="text-[11px] text-slate-500">Optional — add these details only when claiming input tax credit.</p>
                </div>
              </div>

              <label className={`mt-4 flex items-center gap-3 rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3.5 ${taxSettings.gstEnabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
                <input
                  type="checkbox"
                  disabled={!taxSettings.gstEnabled}
                  checked={businessPurchase}
                  onChange={(event) => {
                    setBusinessPurchase(event.target.checked)
                    setGstDetailsError('')
                  }}
                  className="size-4 rounded border-slate-300 text-[#397a4a]"
                />
                <div>
                  <strong className="text-xs font-bold text-slate-900">This is a business purchase</strong>
                  <p className="text-[11px] text-slate-500">
                    {taxSettings.gstEnabled
                      ? 'Your GSTIN and registered name will appear on the tax invoice.'
                      : 'Business GST invoicing is unavailable while GST is disabled by the store.'}
                  </p>
                </div>
              </label>

              {businessPurchase && (
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="grid gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    Registered legal name <span className="sr-only">required</span>
                    <input
                      required
                      maxLength={200}
                      value={gstDetails.legalName}
                      onChange={(event) => setGstDetails((current) => ({ ...current, legalName: event.target.value }))}
                      placeholder="Business name as registered under GST"
                      className="h-11 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold normal-case tracking-normal text-slate-900 outline-none"
                    />
                  </label>
                  <label className="grid gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                    GSTIN <span className="sr-only">required</span>
                    <input
                      required
                      inputMode="text"
                      autoCapitalize="characters"
                      maxLength={15}
                      value={gstDetails.gstin}
                      onChange={(event) => setGstDetails((current) => ({ ...current, gstin: normalizeGstin(event.target.value) }))}
                      placeholder="27ABCDE1234F1Z5"
                      className="h-11 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 font-mono text-xs font-bold uppercase tracking-wider text-slate-900 outline-none"
                    />
                  </label>
                  <label className="grid gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500 sm:col-span-2">
                    Trade name <span className="font-semibold normal-case tracking-normal text-slate-400">(optional)</span>
                    <input
                      maxLength={200}
                      value={gstDetails.tradeName}
                      onChange={(event) => setGstDetails((current) => ({ ...current, tradeName: event.target.value }))}
                      placeholder="Brand or trading name"
                      className="h-11 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold normal-case tracking-normal text-slate-900 outline-none"
                    />
                  </label>
                  <p className="text-[10px] leading-4 text-slate-500 sm:col-span-2">
                    The GSTIN state code must match the selected billing address. The delivery state determines CGST/SGST or IGST.
                  </p>
                  {gstDetailsError && <p className="text-xs font-bold text-red-600 sm:col-span-2">{gstDetailsError}</p>}
                </div>
              )}
            </section>

            {/* Page 1 Global Error Notice */}
            {page1Error && (
              <div className="flex items-center gap-2.5 rounded-xl bg-red-50 p-3.5 text-xs font-bold text-red-700 border border-red-200">
                <AlertCircle size={16} className="shrink-0 text-red-600" />
                <span>{page1Error}</span>
              </div>
            )}
            {minimumQuantityError && !page1Error && (
              <div className="flex items-center gap-2.5 rounded-xl bg-amber-50 p-3.5 text-xs font-bold text-amber-800 border border-amber-200">
                <AlertCircle size={16} className="shrink-0" />
                <span>{minimumQuantityError}</span>
              </div>
            )}
            {minimumOrderNotMet && !minimumQuantityError && !page1Error && (
              <div className="flex items-center gap-2.5 rounded-xl bg-amber-50 p-3.5 text-xs font-bold text-amber-800 border border-amber-200">
                <AlertCircle size={16} className="shrink-0" />
                <span>{MINIMUM_ORDER_MESSAGE}</span>
              </div>
            )}

            {/* Proceed to Page 2 Button */}
            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={handleProceedToSummary}
                disabled={Boolean(minimumQuantityError) || minimumOrderNotMet}
                className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#253329] px-7 text-xs font-extrabold text-white shadow-md transition hover:bg-[#397a4a] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                Continue to Order Summary →
              </button>
            </div>

          </div>
        )}

        {/* ========================================================================= */}
        {/* PAGE 2: ORDER SUMMARY & PLACE ORDER                                       */}
        {/* ========================================================================= */}
        {activePage === 'summary' && (
          <div className="mt-6 space-y-6">

            {/* Delivery & Billing Address Snippet Box */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Address & Tax Details</span>
                <button
                  type="button"
                  onClick={editCheckoutDetails}
                  className="flex items-center gap-1 text-xs font-extrabold text-[#397a4a] hover:underline"
                >
                  <Edit3 size={13} /> Edit Address & GST
                </button>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2 text-xs">
                <div className="rounded-xl bg-[#f8faf7] p-3 border border-slate-200/60">
                  <span className="text-[9px] font-black uppercase tracking-wider text-[#397a4a]">Delivery Address</span>
                  <strong className="block font-bold text-slate-900 mt-0.5">
                    {checkoutAddresses?.delivery?.fullName} ({checkoutAddresses?.delivery?.phone})
                  </strong>
                  <p className="mt-0.5 text-slate-600 leading-4">
                    {checkoutAddresses?.delivery?.line1 || checkoutAddresses?.delivery?.street}, {checkoutAddresses?.delivery?.city}, {checkoutAddresses?.delivery?.state} — <strong>{checkoutAddresses?.delivery?.pincode}</strong>
                  </p>
                  {checkoutAddresses?.delivery?.landmark && <p className="mt-0.5 text-slate-500">Landmark: {checkoutAddresses.delivery.landmark}</p>}
                </div>

                <div className="rounded-xl bg-[#f8faf7] p-3 border border-slate-200/60">
                  <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Billing & Tax</span>
                  {billingSameAsDelivery ? (
                    <p className="font-bold text-slate-800 mt-0.5">Same as Delivery Address</p>
                  ) : (
                    <p className="text-slate-600 mt-0.5">
                      {checkoutAddresses?.billing?.fullName} — {checkoutAddresses?.billing?.line1 || checkoutAddresses?.billing?.street}, {checkoutAddresses?.billing?.city}
                    </p>
                  )}

                  {checkoutAddresses?.gstProfile ? (
                    <div className="mt-2 border-t border-slate-200 pt-2">
                      <p className="font-bold text-slate-900">{checkoutAddresses.gstProfile.legalName}</p>
                      <p className="mt-0.5 font-mono text-[10px] font-bold tracking-wide text-[#397a4a]">
                        GSTIN {checkoutAddresses.gstProfile.gstin}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      Personal purchase · {taxSettings.gstEnabled ? 'GST invoice without buyer GSTIN' : 'standard invoice'}
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* Cart Products List with Real-Time Quantity Controls */}
            <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Package size={18} className="text-[#397a4a]" />
                  <h2 className="text-base font-extrabold text-slate-900">Products in Order</h2>
                </div>
                <span className="rounded-full bg-[#f4f7f4] px-2.5 py-0.5 text-xs font-bold text-slate-700">
                  {items.length} {items.length === 1 ? 'Item' : 'Items'}
                </span>
              </div>

              <div className="mt-4 space-y-3">
                {!items.length && (
                  <div className="rounded-xl bg-amber-50 p-3.5 text-xs font-bold text-amber-800 border border-amber-200">
                    No items in checkout. Return to your cart or store.
                  </div>
                )}

                {items.map(({ key, product, quantity }) => {
                  const stock = Math.max(0, Number(product.stock) || 0)
                  const available = stock > 0
                  const applicableTier = getApplicablePricingTier(product, quantity)
                  const minimumOrderQuantity = getProductMinimumOrderQuantity(product)
                  const unitPrice = applicableTier.unitPrice
                  const validPrice = hasValidPrice(unitPrice)
                  const lineTotal = unitPrice * quantity

                  return (
                    <article
                      key={key}
                      className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-[#fafbfa] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex items-center gap-3.5">
                        <img
                          src={product.image}
                          alt={product.name}
                          loading="lazy"
                          decoding="async"
                          className="size-14 shrink-0 rounded-lg border border-slate-200/60 object-cover bg-white"
                        />
                        <div className="min-w-0 flex-1">
                          <h3 className="line-clamp-2 text-xs font-extrabold text-slate-900 sm:text-sm">
                            {product.name}
                          </h3>
                          {product.selectedVariantName && (
                            <span className="mt-0.5 inline-block rounded bg-[#e4f1e7] px-1.5 py-0.5 text-[9px] font-bold text-[#366643]">
                              Variant: {product.selectedVariantName}
                            </span>
                          )}
                          <p className="mt-0.5 text-[11px] font-bold text-slate-500">
                            Unit: {validPrice ? `${formatCurrency(unitPrice)} (Excl. GST)` : 'N/A'}
                            {applicableTier.isBulkTier && (
                              <span className="ml-1.5 rounded bg-[#e4f1e7] px-1.5 py-0.5 text-[9px] font-extrabold text-[#366643]">
                                Bulk Tier ({applicableTier.tierLabel})
                              </span>
                            )}
                          </p>
                          <p className="mt-0.5 text-[9px] font-bold text-[#397a4a]">
                            Minimum order quantity: {minimumOrderQuantity}
                          </p>
                        </div>
                      </div>

                      {/* Real-time Quantity Adjuster & Line Price */}
                      <div className="flex items-center justify-between gap-4 border-t border-slate-200/60 pt-2.5 sm:border-t-0 sm:pt-0 sm:justify-end">
                        
                        {/* Quantity Controls */}
                        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-0.5 shadow-sm">
                          <button
                            type="button"
                            onClick={() => {
                              if (quantity > minimumOrderQuantity) {
                                updateCheckoutQuantity(key, -1)
                              } else {
                                removeCheckoutItem(key)
                              }
                            }}
                            className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 sm:size-9"
                            title={quantity === minimumOrderQuantity ? 'Remove item' : 'Decrease quantity'}
                          >
                            {quantity === minimumOrderQuantity ? <Trash2 size={12} className="text-red-600" /> : <Minus size={12} />}
                          </button>
                          <span className="min-w-[1.5rem] text-center text-xs font-extrabold text-slate-900">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            disabled={quantity >= stock}
                            onClick={() => updateCheckoutQuantity(key, 1)}
                            className="grid size-11 place-items-center rounded-full bg-[#253329] text-white transition hover:bg-[#397a4a] disabled:opacity-30 sm:size-9"
                            title="Increase quantity"
                          >
                            <Plus size={12} />
                          </button>
                        </div>

                        {/* Line Total */}
                        <div className="text-right">
                          <strong className="block text-xs font-black text-slate-900 sm:text-sm">
                            {validPrice ? formatCurrency(lineTotal) : 'N/A'}
                          </strong>
                          <span className={`text-[9px] font-bold ${available ? 'text-emerald-700' : 'text-red-600'}`}>
                            (Excl. GST) · {available ? 'In Stock' : 'Out of Stock'}
                          </span>
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            </section>

            {/* Delivery Method Selection */}
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <Truck size={18} className="text-[#397a4a]" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Delivery Method</h2>
                  <p className="text-[10px] text-slate-500">Choose how you would like to receive your order.</p>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {deliveryMethods.map((method) => {
                  const Icon = method.icon
                  const selected = deliveryId === method.id
                  return (
                    <label
                      key={method.id}
                      className={`cursor-pointer rounded-2xl border-2 p-4 transition ${selected ? 'border-[#397a4a] bg-[#f3f8f3] shadow-sm' : 'border-slate-100 bg-[#fafbfa] hover:border-slate-300'}`}
                    >
                      <span className="flex items-start gap-3">
                        <input
                          type="radio"
                          name="delivery-method"
                          value={method.id}
                          checked={selected}
                          onChange={() => {
                            setDeliveryId(method.id)
                            setPaymentError('')
                          }}
                          className="mt-1 size-4 border-slate-300 text-[#397a4a]"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <strong className="flex items-center gap-1.5 text-xs text-slate-900"><Icon size={14} className="text-[#397a4a]" />{method.name}</strong>
                          </span>
                          <span className="mt-2 block text-[10px] font-semibold leading-4 text-slate-600">{method.description}</span>
                          <span className={`mt-2 block rounded-lg p-2.5 text-[9px] leading-4 ${method.id === 'porter' ? 'bg-amber-50 font-bold text-amber-800' : 'bg-white/80 text-slate-500'}`}>{method.detail}</span>
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </section>

            {/* Offers & Coupons Section */}
            <section className="rounded-2xl bg-white p-4 shadow-sm border border-slate-200/80">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Tag size={15} className="text-[#397a4a]" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">Apply Offers & Coupons</h3>
                </div>
                {pricing.coupon.status === 'applied' && (
                  <button
                    type="button"
                    onClick={handleClearCoupon}
                    className="text-xs font-bold text-red-600 hover:underline"
                  >
                    Remove Coupon
                  </button>
                )}
              </div>

              {/* Available Coupons Cards */}
              {Boolean(coupons.length) && (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {coupons.map((c) => {
                    const isApplied = appliedCoupon === c.code
                    return (
                      <div
                        key={c.code || c.id}
                        className={`flex shrink-0 items-center justify-between gap-3 rounded-xl border p-2.5 min-w-[200px] transition ${
                          isApplied ? 'border-[#397a4a] bg-[#e4f1e7]/40' : 'border-slate-200 bg-[#fbfdfb]'
                        }`}
                      >
                        <div>
                          <strong className="block text-xs font-extrabold uppercase text-[#397a4a]">{c.code}</strong>
                          <p className="text-[10px] font-semibold text-slate-500">{c.description || `${c.discountPercentage || 10}% Off`}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleApplyCoupon(c.code)}
                          className={`rounded-lg px-2.5 py-1 text-[10px] font-extrabold transition ${
                            isApplied
                              ? 'bg-emerald-700 text-white'
                              : 'bg-[#253329] text-white hover:bg-[#397a4a]'
                          }`}
                        >
                          {isApplied ? 'Applied' : 'Apply'}
                        </button>
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Promo Input */}
              <div className="mt-2.5 flex gap-2">
                <input
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value)}
                  placeholder="COUPON CODE"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-bold uppercase tracking-wider outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleApplyCoupon(coupon)}
                  className="rounded-lg bg-[#253329] px-4 text-xs font-extrabold text-white transition hover:bg-[#397a4a]"
                >
                  Apply
                </button>
              </div>

              {couponAttempted && pricing.coupon.message && (
                <p className={`mt-2 text-xs font-bold ${
                  pricing.coupon.status === 'applied' ? 'text-emerald-700' : 'text-red-600'
                }`}>
                  {pricing.coupon.message}
                </p>
              )}
            </section>

            {/* Price Breakdown Card */}
            <section className="rounded-2xl bg-white p-5 shadow-sm border border-slate-200/80">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">Price Breakdown</span>
                <ShoppingBag size={18} className="text-slate-400" />
              </div>

              {/* Complete Price Breakdown (Indian Rupees ₹) */}
              <div className="mt-4 space-y-2.5 text-xs text-slate-600">
                <SummaryRow label="Item Subtotal (excluding GST)" value={formatCheckoutCurrency(checkoutPricing.sellingSubtotal)} />

                {checkoutPricing.couponDiscount > 0 && (
                  <SummaryRow label="Coupon Discount" value={`−${formatCheckoutCurrency(checkoutPricing.couponDiscount)}`} accent />
                )}

                {checkoutPricing.shipping > 0 && (
                  <SummaryRow
                    label="Delivery Charges"
                    value={formatCheckoutCurrency(checkoutPricing.shipping)}
                  />
                )}

                <SummaryRow label="Product GST" value={formatCheckoutCurrency(checkoutPricing.productTax)} />
                {checkoutPricing.shippingTax > 0 && (
                  <SummaryRow label="Delivery GST" value={formatCheckoutCurrency(checkoutPricing.shippingTax)} />
                )}
              </div>

              <div className="my-4 h-px bg-slate-100" />

              {/* Final Payable Amount */}
              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-500">Total Payable Amount</span>
                  <p className="text-[10px] font-bold text-slate-400">Includes taxes & charges</p>
                </div>
                <strong className="text-2xl font-black tracking-tight text-slate-950">
                  {formatCheckoutCurrency(checkoutTotal)}
                </strong>
              </div>

              {/* Payment / Stock Errors */}
              {paymentNotice && (
                <div
                  className={`mt-4 flex items-start gap-3 rounded-xl border p-3.5 ${paymentNoticeClasses[paymentNotice.tone] || paymentNoticeClasses.blue}`}
                  role="status"
                >
                  {paymentNotice.tone === 'red' ? (
                    <AlertCircle size={17} className="mt-0.5 shrink-0" />
                  ) : (
                    <Info size={17} className="mt-0.5 shrink-0" />
                  )}
                  <div>
                    <strong className="block text-xs font-extrabold">
                      {paymentNotice.heading}
                    </strong>
                    <p className="mt-1 text-xs font-medium leading-5 opacity-85">
                      {paymentNotice.description}
                    </p>
                    {paymentNotice.retrySafe && (
                      <p className="mt-1.5 text-[10px] font-bold">
                        Select Pay Now when you are ready to try again.
                      </p>
                    )}
                  </div>
                </div>
              )}
              {paymentError && (
                <div className="mt-4 rounded-xl bg-red-50 p-3 text-xs font-bold leading-5 text-red-700 border border-red-200">
                  {paymentError}
                </div>
              )}
              {hasUnavailableItems && !minimumQuantityError && (
                <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-800 border border-amber-200">
                  Some products do not meet their stock or minimum quantity requirements. Please adjust your cart before placing your order.
                </div>
              )}
              {minimumQuantityError && (
                <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-800 border border-amber-200">
                  {minimumQuantityError}
                </div>
              )}
              {minimumOrderNotMet && (
                <div className="mt-4 rounded-xl bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-800 border border-amber-200">
                  {MINIMUM_ORDER_MESSAGE}
                </div>
              )}

              {/* Terms & Conditions / Privacy Policy Notice */}
              <div className="mt-4 rounded-xl bg-[#f8faf7] p-3 border border-slate-200/60 text-[11px] text-slate-600">
                <div className="flex items-start gap-2">
                  <LockKeyhole size={14} className="mt-0.5 shrink-0 text-[#397a4a]" />
                  <p className="leading-4">
                    By clicking <strong>{primaryActionLabel}</strong>, you agree to Pride Circuit&apos;s{' '}
                    <button
                      type="button"
                      onClick={() => onOpenPolicy?.('terms')}
                      className="font-bold text-[#397a4a] hover:underline"
                    >
                      Terms & Conditions
                    </button>{' '}
                    and{' '}
                    <button
                      type="button"
                      onClick={() => onOpenPolicy?.('privacy')}
                      className="font-bold text-[#397a4a] hover:underline"
                    >
                      Privacy Policy
                    </button>
                    .
                  </p>
                </div>
              </div>

              {/* Place Order Primary Action Button */}
              <button
                type="button"
                onClick={submitOrder}
                disabled={!cashfreePaymentsEnabled || !items.length || hasUnavailableItems || minimumOrderNotMet || paying}
                className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[#253329] px-6 text-sm font-extrabold text-white shadow-md transition hover:bg-[#397a4a] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                <LockKeyhole size={16} />
                {primaryActionLabel}
              </button>
            </section>

          </div>
        )}

      </div>
    </div>
  )
}

function SummaryRow({ label, value, accent = false }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <strong className={accent ? 'text-emerald-700 font-extrabold' : 'text-slate-900 font-bold'}>
        {value}
      </strong>
    </div>
  )
}
