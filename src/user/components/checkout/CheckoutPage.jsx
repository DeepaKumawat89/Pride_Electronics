import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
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
  minimumOrderAmountIsMet,
} from '../../utils/cart'
import { getAddressValidationError, normalizeAddress } from '../../utils/address'
import { getIndianStateCode } from '../../utils/indianLocations'
import { initialShippingSettings } from '../../../data/shipping'
import {
  getGstDetailsError,
  initialInvoiceSettings,
  normalizeGstin,
} from '../../../data/invoice'
import BackButton from '../common/BackButton'

// =============================================================================
// Constants
// =============================================================================
const PAGE = { ADDRESS: 'address', SUMMARY: 'summary' }
const PRIMARY_ACTION_LABEL = 'Pay Now'
const CASHFREE_PAYMENTS_ENABLED = import.meta.env.VITE_CASHFREE_PAYMENTS_ENABLED === 'true'

const PORTER_NOTICE = 'Please book Porter yourself and pay the delivery charges directly to Porter. No delivery charges will be collected by Pride Circuit.'
const OFFICE_PICKUP_ADDRESS = 'Office No. 237, 2nd Floor, XION Mall, Hinjawadi, Pune – 411057'
const DEFAULT_DELIVERY_ID = 'standard_delivery'
const CHECKOUT_DELIVERY_IDS = new Set(['office_pickup', 'porter', 'standard_delivery'])

// Address fields trimmed before saving.
const ADDRESS_TEXT_FIELDS = ['fullName', 'phone', 'houseFlat', 'street', 'area', 'landmark', 'city', 'state', 'pincode']

const ADDRESS_TYPE_OPTIONS = [
  { value: 'Home', label: 'Home' },
  { value: 'Office', label: 'Work' },
  { value: 'Other', label: 'Other' },
]

const VERIFICATION_PENDING_NOTICE = {
  tone: 'blue',
  heading: 'Payment verification in progress',
  description: 'We could not confirm the payment yet. Please check its status before trying again.',
}

const PAYMENT_NOTICE_CLASSES = {
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
  blue: 'border-blue-200 bg-blue-50 text-blue-900',
  red: 'border-red-200 bg-red-50 text-red-800',
}

// Shared class strings
const CARD_LG_CLASS = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6'
const CARD_MD_CLASS = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm'
const CARD_SM_CLASS = 'rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm'
const FORM_INPUT_CLASS = 'h-10 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-semibold outline-none'
const FORM_LABEL_CLASS = 'block text-[11px] font-bold text-slate-700'
const OPTION_SELECTED_CLASS = 'border-[#397a4a] bg-[#f5f9f5]'
const OPTION_IDLE_CLASS = 'border-slate-100 bg-[#fafbfa] hover:border-slate-300'
const DARK_BUTTON_CLASS = 'bg-[#253329] text-white transition hover:bg-[#397a4a]'
const LINK_BUTTON_CLASS = 'text-xs font-bold text-[#397a4a] hover:underline'
const GST_LABEL_CLASS = 'grid gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-500'
const GST_INPUT_CLASS = 'h-11 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs text-slate-900 outline-none'

// =============================================================================
// Helpers
// =============================================================================
const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const formatCheckoutCurrency = (value) => currencyFormatter.format(Number(value) || 0)

const createCheckoutRequestId = () =>
  globalThis.crypto?.randomUUID?.() ||
  `checkout_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`

const createEstimatedDeliveryDate = (days) => {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

const digitsOnly = (value, maxLength) => value.replace(/\D/g, '').slice(0, maxLength)
const displayAddressLabel = (label) => (label === 'Office' ? 'Work' : label)
const includesAny = (text, terms) => terms.some((term) => text.includes(term))

const trimAddressFields = (form) =>
  normalizeAddress({
    ...form,
    ...Object.fromEntries(ADDRESS_TEXT_FIELDS.map((field) => [field, String(form[field] ?? '').trim()])),
  })

// Applies a field's sanitizer, then builds the state patch for that change.
const buildFieldPatch = ({ field, sanitize, toPatch }, rawValue) => {
  const value = sanitize ? sanitize(rawValue) : rawValue
  return toPatch ? toPatch(value) : { [field]: value }
}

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

// Maps a payment error to a user-facing notice. Check order matters.
const paymentNoticeForError = (error) => {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '').toLowerCase()
  const paymentState = String(error?.details?.paymentState || '').toLowerCase()

  if (error?.details?.retrySafe === true || paymentState === 'not-started') {
    return {
      tone: 'amber',
      heading: 'Payment not started',
      description: 'No payment session was created. You can safely try again.',
      retrySafe: true,
    }
  }
  if (includesAny(message, ['cancelled', 'canceled'])) {
    return { tone: 'amber', heading: 'Payment not completed', description: "You can try again whenever you're ready." }
  }
  if (message.includes('browser could not be verified')) {
    return { tone: 'red', heading: 'Payment authentication failed', description: 'Refresh the page and try again.' }
  }
  if (code.includes('unauthenticated') || includesAny(message, ['sign in', 'session expired'])) {
    return { tone: 'red', heading: 'Session expired', description: 'Please sign in again to continue with your payment.' }
  }
  if (
    includesAny(code, ['unavailable', 'deadline']) ||
    includesAny(message, ['network', 'connection', 'timed out', 'confirm', 'verify'])
  ) {
    return { ...VERIFICATION_PENDING_NOTICE }
  }
  if (includesAny(message, ['cashfree', 'gateway'])) {
    return { tone: 'red', heading: 'Payment service unavailable', description: 'The payment service is temporarily unavailable. Please try again shortly.' }
  }
  return { tone: 'red', heading: 'Payment failed', description: 'We could not complete your payment. Please check the payment status before trying again.' }
}

// Form field definitions (rendered in order).
const DELIVERY_FORM_FIELDS = [
  { field: 'fullName', label: 'Full Name *', placeholder: 'e.g. Rahul Sharma' },
  { field: 'phone', label: 'Mobile Number *', placeholder: 'e.g. 9876543210', inputMode: 'tel', pattern: '[6-9][0-9]{9}', sanitize: (value) => digitsOnly(value, 10) },
  { field: 'pincode', label: 'PIN Code *', placeholder: '6-digit PIN code', inputMode: 'numeric', pattern: '[1-9][0-9]{5}', autoComplete: 'postal-code', sanitize: (value) => digitsOnly(value, 6) },
  { field: 'city', label: 'City *', placeholder: 'City', autoComplete: 'address-level2' },
  { field: 'state', label: 'State *', placeholder: 'State', autoComplete: 'address-level1' },
  {
    field: 'line1',
    label: 'Flat / House No., Building, Street *',
    placeholder: 'Flat 102, Green Apartments, MG Road',
    autoComplete: 'street-address',
    wide: true,
    // Single-line entry replaces the structured parts.
    toPatch: (value) => ({ houseFlat: value, street: '', area: '', line1: value }),
  },
  { field: 'landmark', label: 'Landmark (Optional)', placeholder: 'Near a well-known place', wide: true },
]

const BILLING_FORM_FIELDS = [
  { field: 'fullName', placeholder: 'Full Name *' },
  { field: 'phone', placeholder: '10-digit Phone Number *', sanitize: (value) => digitsOnly(value, 10) },
  { field: 'houseFlat', placeholder: 'House / Flat / Building *' },
  { field: 'street', placeholder: 'Street / Area *', autoComplete: 'street-address', toPatch: (value) => ({ street: value, line1: '' }) },
  { field: 'area', placeholder: 'Locality / Area *' },
  { field: 'state', placeholder: 'State *', autoComplete: 'address-level1' },
  { field: 'city', placeholder: 'City *', autoComplete: 'address-level2' },
  { field: 'pincode', placeholder: '6-digit PIN code *', inputMode: 'numeric', pattern: '[1-9][0-9]{5}', autoComplete: 'postal-code', wide: true, sanitize: (value) => digitsOnly(value, 6) },
]

// =============================================================================
// Skeleton
// =============================================================================
export function CheckoutPageSkeleton() {
  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f8faf7] text-slate-800" aria-live="polite" aria-busy="true">
      <div className="mx-auto max-w-[960px] px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
          <BackButton disabled>Back to Cart</BackButton>
        </div>
        <div className="mt-5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">Page 1 of 2</span>
          <h1 className="mt-1 text-2xl font-black text-slate-900">Address &amp; GST Details</h1>
        </div>
        <div className="mt-6 space-y-6">
          <section className={CARD_LG_CLASS}>
            <h2 className="text-base font-extrabold text-slate-900">Delivery Address</h2>
            <div className="mt-5 grid gap-3 sm:grid-cols-2">
              {[0, 1, 2, 3].map((item) => (
                <div key={item} className="storefront-skeleton h-12 rounded-xl" />
              ))}
            </div>
          </section>
          <section className={CARD_LG_CLASS}>
            <h2 className="text-base font-extrabold text-slate-900">Billing Address</h2>
            <div className="storefront-skeleton mt-5 h-16 rounded-2xl" />
          </section>
          <section className={CARD_LG_CLASS}>
            <h2 className="text-base font-extrabold text-slate-900">GST Details</h2>
            <div className="storefront-skeleton mt-5 h-12 rounded-xl" />
          </section>
        </div>
      </div>
    </div>
  )
}

// =============================================================================
// Page 1 pieces
// =============================================================================
function SavedDeliveryAddressOption({ address, selected, onSelect, onEdit }) {
  return (
    <label className={`block cursor-pointer rounded-xl border-2 p-4 transition ${selected ? OPTION_SELECTED_CLASS : OPTION_IDLE_CLASS}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <input
            type="radio"
            name="delivery-address"
            value={address.id}
            checked={selected}
            onChange={onSelect}
            className="mt-0.5 size-4 border-slate-300 text-[#397a4a]"
          />
          <div>
            <strong className="text-xs font-extrabold text-slate-900">{displayAddressLabel(address.label)} — {address.fullName}</strong>
            <span className="ml-2 text-[11px] font-semibold text-slate-500">({address.phone})</span>
            <p className="mt-1 text-xs leading-5 text-slate-600">
              {address.line1 || address.houseFlat || address.street}, {address.city}, {address.state} — <strong>{address.pincode}</strong>
            </p>
            {address.landmark && <p className="mt-0.5 text-[11px] text-slate-500">Landmark: {address.landmark}</p>}
          </div>
        </div>

        <button
          type="button"
          onClick={(event) => {
            // Don't let the edit click also select the radio.
            event.preventDefault()
            event.stopPropagation()
            onEdit()
          }}
          className="p-1 text-slate-400 hover:text-[#397a4a]"
          title="Edit Address"
        >
          <Pencil size={14} />
        </button>
      </div>
    </label>
  )
}

function SavedBillingAddressOption({ address, selected, onSelect }) {
  return (
    <label className={`block cursor-pointer rounded-xl border-2 p-3 transition ${selected ? OPTION_SELECTED_CLASS : OPTION_IDLE_CLASS}`}>
      <div className="flex items-center gap-2.5">
        <input
          type="radio"
          name="billing-address"
          value={address.id}
          checked={selected}
          onChange={onSelect}
          className="size-4 border-slate-300 text-[#397a4a]"
        />
        <div>
          <strong className="text-xs font-bold text-slate-900">{displayAddressLabel(address.label)} — {address.fullName}</strong>
          <p className="text-xs text-slate-600">
            {address.line1 || address.houseFlat || address.street}, {address.city} ({address.pincode})
          </p>
        </div>
      </div>
    </label>
  )
}

function DeliveryAddressForm({ form, error, showActions, onChange, onCancel, onSave }) {
  return (
    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <h3 className="text-sm font-extrabold text-slate-900">
          {form.id ? 'Edit Delivery Address' : 'Add Delivery Address'}
        </h3>
      </div>

      {DELIVERY_FORM_FIELDS.map(({ field, label, wide, sanitize, toPatch, ...inputProps }) => (
        <div key={field} className={wide ? 'sm:col-span-2' : undefined}>
          <label className={`mb-1 ${FORM_LABEL_CLASS}`}>{label}</label>
          <input
            {...inputProps}
            value={form[field]}
            onChange={(event) => onChange(buildFieldPatch({ field, sanitize, toPatch }, event.target.value))}
            className={`w-full ${FORM_INPUT_CLASS}`}
          />
        </div>
      ))}

      <div className="sm:col-span-2">
        <label className={`mb-2 ${FORM_LABEL_CLASS}`}>Address Type</label>
        <select
          value={form.label}
          onChange={(event) => onChange({ label: event.target.value })}
          className={`w-full ${FORM_INPUT_CLASS}`}
        >
          {ADDRESS_TYPE_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>

      <div className="sm:col-span-2">
        {error && <p className="mb-2 text-xs font-bold text-red-600">{error}</p>}

        {showActions && (
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-200 px-4 py-1.5 text-xs font-bold text-slate-600 transition hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSave}
              className={`rounded-lg px-4 py-1.5 text-xs font-bold ${DARK_BUTTON_CLASS}`}
            >
              Save Address
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function BillingAddressForm({ form, error, onChange }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {BILLING_FORM_FIELDS.map(({ field, wide, sanitize, toPatch, ...inputProps }) => (
        <input
          key={field}
          {...inputProps}
          value={form[field]}
          onChange={(event) => onChange(buildFieldPatch({ field, sanitize, toPatch }, event.target.value))}
          className={wide ? `${FORM_INPUT_CLASS} sm:col-span-2` : FORM_INPUT_CLASS}
        />
      ))}
      {error && <p className="text-xs font-bold text-red-600 sm:col-span-2">{error}</p>}
    </div>
  )
}

// Optional GST details; combined with independent billing/delivery addresses this
// supports all four personal/business invoice cases.
function GstDetailsSection({ gstEnabled, businessPurchase, onToggle, gstDetails, onChange, error }) {
  return (
    <section className={CARD_LG_CLASS}>
      <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
        <Building2 size={18} className="text-[#397a4a]" />
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Business GST Details</h2>
          <p className="text-[11px] text-slate-500">Optional — add these details only when claiming input tax credit.</p>
        </div>
      </div>

      <label className={`mt-4 flex items-center gap-3 rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3.5 ${gstEnabled ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}>
        <input
          type="checkbox"
          disabled={!gstEnabled}
          checked={businessPurchase}
          onChange={(event) => onToggle(event.target.checked)}
          className="size-4 rounded border-slate-300 text-[#397a4a]"
        />
        <div>
          <strong className="text-xs font-bold text-slate-900">This is a business purchase</strong>
          <p className="text-[11px] text-slate-500">
            {gstEnabled
              ? 'Your GSTIN and registered name will appear on the tax invoice.'
              : 'Business GST invoicing is unavailable while GST is disabled by the store.'}
          </p>
        </div>
      </label>

      {businessPurchase && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className={GST_LABEL_CLASS}>
            Registered legal name <span className="sr-only">required</span>
            <input
              required
              maxLength={200}
              value={gstDetails.legalName}
              onChange={(event) => onChange({ legalName: event.target.value })}
              placeholder="Business name as registered under GST"
              className={`${GST_INPUT_CLASS} font-semibold normal-case tracking-normal`}
            />
          </label>
          <label className={GST_LABEL_CLASS}>
            GSTIN <span className="sr-only">required</span>
            <input
              required
              inputMode="text"
              autoCapitalize="characters"
              maxLength={15}
              value={gstDetails.gstin}
              onChange={(event) => onChange({ gstin: normalizeGstin(event.target.value) })}
              placeholder="27ABCDE1234F1Z5"
              className={`${GST_INPUT_CLASS} font-mono font-bold uppercase tracking-wider`}
            />
          </label>
          <label className={`${GST_LABEL_CLASS} sm:col-span-2`}>
            Trade name <span className="font-semibold normal-case tracking-normal text-slate-400">(optional)</span>
            <input
              maxLength={200}
              value={gstDetails.tradeName}
              onChange={(event) => onChange({ tradeName: event.target.value })}
              placeholder="Brand or trading name"
              className={`${GST_INPUT_CLASS} font-semibold normal-case tracking-normal`}
            />
          </label>
          <p className="text-[10px] leading-4 text-slate-500 sm:col-span-2">
            The GSTIN state code must match the selected billing address. The delivery state determines CGST/SGST or IGST.
          </p>
          {error && <p className="text-xs font-bold text-red-600 sm:col-span-2">{error}</p>}
        </div>
      )}
    </section>
  )
}

// Page 1 alert banner with icon.
function PageAlert({ tone, children }) {
  const isRed = tone === 'red'
  return (
    <div className={`flex items-center gap-2.5 rounded-xl border p-3.5 text-xs font-bold ${isRed ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
      <AlertCircle size={16} className={isRed ? 'shrink-0 text-red-600' : 'shrink-0'} />
      <span>{children}</span>
    </div>
  )
}

// =============================================================================
// Page 2 pieces
// =============================================================================
function CheckoutAddressSummary({ addresses, billingSameAsDelivery, gstEnabled, onEdit }) {
  const delivery = addresses?.delivery
  const billing = addresses?.billing
  const gstProfile = addresses?.gstProfile

  return (
    <section className={CARD_SM_CLASS}>
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
        <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Address & Tax Details</span>
        <button
          type="button"
          onClick={onEdit}
          className="flex items-center gap-1 text-xs font-extrabold text-[#397a4a] hover:underline"
        >
          <Edit3 size={13} /> Edit Address & GST
        </button>
      </div>

      <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3">
          <span className="text-[9px] font-black uppercase tracking-wider text-[#397a4a]">Delivery Address</span>
          <strong className="mt-0.5 block font-bold text-slate-900">
            {delivery?.fullName} ({delivery?.phone})
          </strong>
          <p className="mt-0.5 leading-4 text-slate-600">
            {delivery?.line1 || delivery?.street}, {delivery?.city}, {delivery?.state} — <strong>{delivery?.pincode}</strong>
          </p>
          {delivery?.landmark && <p className="mt-0.5 text-slate-500">Landmark: {delivery.landmark}</p>}
        </div>

        <div className="rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3">
          <span className="text-[9px] font-black uppercase tracking-wider text-slate-500">Billing & Tax</span>
          {billingSameAsDelivery ? (
            <p className="mt-0.5 font-bold text-slate-800">Same as Delivery Address</p>
          ) : (
            <p className="mt-0.5 text-slate-600">
              {billing?.fullName} — {billing?.line1 || billing?.street}, {billing?.city}
            </p>
          )}

          {gstProfile ? (
            <div className="mt-2 border-t border-slate-200 pt-2">
              <p className="font-bold text-slate-900">{gstProfile.legalName}</p>
              <p className="mt-0.5 font-mono text-[10px] font-bold tracking-wide text-[#397a4a]">
                GSTIN {gstProfile.gstin}
              </p>
            </div>
          ) : (
            <p className="mt-0.5 text-[10px] text-slate-400">
              Personal purchase · {gstEnabled ? 'GST invoice without buyer GSTIN' : 'standard invoice'}
            </p>
          )}
        </div>
      </div>
    </section>
  )
}

function CheckoutItemRow({ itemKey, product, quantity, onUpdateQuantity, onRemoveItem }) {
  const stock = Math.max(0, Number(product.stock) || 0)
  const available = stock > 0
  const applicableTier = getApplicablePricingTier(product, quantity)
  const minimumOrderQuantity = getProductMinimumOrderQuantity(product)
  const unitPrice = applicableTier.unitPrice
  const validPrice = hasValidPrice(unitPrice)
  const atMinimum = quantity === minimumOrderQuantity

  // At the MOQ the minus button removes the item instead of going below it.
  const handleDecrease = () => {
    if (quantity > minimumOrderQuantity) onUpdateQuantity?.(itemKey, -1)
    else onRemoveItem?.(itemKey)
  }

  return (
    <article className="flex flex-col gap-3 rounded-xl border border-slate-100 bg-[#fafbfa] p-3.5 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3.5">
        <img
          src={product.image}
          alt={product.name}
          loading="lazy"
          decoding="async"
          className="size-14 shrink-0 rounded-lg border border-slate-200/60 bg-white object-cover"
        />
        <div className="min-w-0 flex-1">
          <h3 className="line-clamp-2 text-xs font-extrabold text-slate-900 sm:text-sm">{product.name}</h3>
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

      <div className="flex items-center justify-between gap-4 border-t border-slate-200/60 pt-2.5 sm:justify-end sm:border-t-0 sm:pt-0">
        <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-0.5 shadow-sm">
          <button
            type="button"
            onClick={handleDecrease}
            className="grid size-11 place-items-center rounded-full bg-slate-100 text-slate-700 transition hover:bg-slate-200 sm:size-9"
            title={atMinimum ? 'Remove item' : 'Decrease quantity'}
          >
            {atMinimum ? <Trash2 size={12} className="text-red-600" /> : <Minus size={12} />}
          </button>
          <span className="min-w-[1.5rem] text-center text-xs font-extrabold text-slate-900">{quantity}</span>
          <button
            type="button"
            disabled={quantity >= stock}
            onClick={() => onUpdateQuantity?.(itemKey, 1)}
            className={`grid size-11 place-items-center rounded-full ${DARK_BUTTON_CLASS} disabled:opacity-30 sm:size-9`}
            title="Increase quantity"
          >
            <Plus size={12} />
          </button>
        </div>

        <div className="text-right">
          <strong className="block text-xs font-black text-slate-900 sm:text-sm">
            {validPrice ? formatCurrency(unitPrice * quantity) : 'N/A'}
          </strong>
          <span className={`text-[9px] font-bold ${available ? 'text-emerald-700' : 'text-red-600'}`}>
            (Excl. GST) · {available ? 'In Stock' : 'Out of Stock'}
          </span>
        </div>
      </div>
    </article>
  )
}

function DeliveryMethodOption({ method, selected, onSelect }) {
  const Icon = method.icon
  return (
    <label className={`cursor-pointer rounded-2xl border-2 p-4 transition ${selected ? 'border-[#397a4a] bg-[#f3f8f3] shadow-sm' : OPTION_IDLE_CLASS}`}>
      <span className="flex items-start gap-3">
        <input
          type="radio"
          name="delivery-method"
          value={method.id}
          checked={selected}
          onChange={onSelect}
          className="mt-1 size-4 border-slate-300 text-[#397a4a]"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <strong className="flex items-center gap-1.5 text-xs text-slate-900">
              <Icon size={14} className="text-[#397a4a]" />
              {method.name}
            </strong>
          </span>
          <span className="mt-2 block text-[10px] font-semibold leading-4 text-slate-600">{method.description}</span>
          <span className={`mt-2 block rounded-lg p-2.5 text-[9px] leading-4 ${method.id === 'porter' ? 'bg-amber-50 font-bold text-amber-800' : 'bg-white/80 text-slate-500'}`}>
            {method.detail}
          </span>
        </span>
      </span>
    </label>
  )
}

function CouponCard({ coupon, applied, onApply }) {
  return (
    <div className={`flex min-w-[200px] shrink-0 items-center justify-between gap-3 rounded-xl border p-2.5 transition ${applied ? 'border-[#397a4a] bg-[#e4f1e7]/40' : 'border-slate-200 bg-[#fbfdfb]'}`}>
      <div>
        <strong className="block text-xs font-extrabold uppercase text-[#397a4a]">{coupon.code}</strong>
        <p className="text-[10px] font-semibold text-slate-500">{coupon.description || `${coupon.discountPercentage || 10}% Off`}</p>
      </div>
      <button
        type="button"
        onClick={onApply}
        className={`rounded-lg px-2.5 py-1 text-[10px] font-extrabold transition ${applied ? 'bg-emerald-700 text-white' : 'bg-[#253329] text-white hover:bg-[#397a4a]'}`}
      >
        {applied ? 'Applied' : 'Apply'}
      </button>
    </div>
  )
}

function PaymentNotice({ notice }) {
  return (
    <div
      className={`mt-4 flex items-start gap-3 rounded-xl border p-3.5 ${PAYMENT_NOTICE_CLASSES[notice.tone] || PAYMENT_NOTICE_CLASSES.blue}`}
      role="status"
    >
      {notice.tone === 'red' ? (
        <AlertCircle size={17} className="mt-0.5 shrink-0" />
      ) : (
        <Info size={17} className="mt-0.5 shrink-0" />
      )}
      <div>
        <strong className="block text-xs font-extrabold">{notice.heading}</strong>
        <p className="mt-1 text-xs font-medium leading-5 opacity-85">{notice.description}</p>
        {notice.retrySafe && (
          <p className="mt-1.5 text-[10px] font-bold">Select Pay Now when you are ready to try again.</p>
        )}
      </div>
    </div>
  )
}

// Page 2 plain alert box.
function SummaryAlert({ tone, children }) {
  return (
    <div className={`mt-4 rounded-xl border p-3 text-xs font-bold leading-5 ${tone === 'red' ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
      {children}
    </div>
  )
}

function PolicyNotice({ onOpenPolicy }) {
  return (
    <div className="mt-4 rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3 text-[11px] text-slate-600">
      <div className="flex items-start gap-2">
        <LockKeyhole size={14} className="mt-0.5 shrink-0 text-[#397a4a]" />
        <p className="leading-4">
          By clicking <strong>{PRIMARY_ACTION_LABEL}</strong>, you agree to Pride Circuit&apos;s{' '}
          <button type="button" onClick={() => onOpenPolicy?.('terms')} className="font-bold text-[#397a4a] hover:underline">
            Terms & Conditions
          </button>{' '}
          and{' '}
          <button type="button" onClick={() => onOpenPolicy?.('privacy')} className="font-bold text-[#397a4a] hover:underline">
            Privacy Policy
          </button>
          .
        </p>
      </div>
    </div>
  )
}

function SummaryRow({ label, value, accent = false }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <strong className={accent ? 'font-extrabold text-emerald-700' : 'font-bold text-slate-900'}>{value}</strong>
    </div>
  )
}

// =============================================================================
// Main component
// =============================================================================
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
  minimumOrderEnabled = true,
  initialDraft = null,
  onDraftChange,
}) {
  // Restore the saved scroll position when returning to checkout.
  useEffect(() => {
    const top = Math.max(0, Number(initialDraft?.scrollPosition) || 0)
    const frame = window.requestAnimationFrame(() => window.scrollTo(0, top))
    return () => window.cancelAnimationFrame(frame)
  }, [initialDraft?.scrollPosition])

  // Idempotency key for the order; regenerated only when checkout restarts.
  const checkoutRequestId = useRef(createCheckoutRequestId())
  // Synchronous lock so a payment can't be started twice.
  const paymentInFlight = useRef(false)
  const [orderConfirmationAttempt, setOrderConfirmationAttempt] = useState(null)

  // ---- Page state ----
  const [activePage, setActivePage] = useState(initialDraft?.activePage === PAGE.SUMMARY ? PAGE.SUMMARY : PAGE.ADDRESS)
  const [checkoutAddresses, setCheckoutAddresses] = useState(initialDraft?.checkoutAddresses || null)
  const [page1Error, setPage1Error] = useState('')

  // ---- Delivery address ----
  const defaultDeliveryAddress = useMemo(
    () => savedAddresses.find((address) => address.isDefault) || savedAddresses[0],
    [savedAddresses],
  )
  const [deliveryAddressId, setDeliveryAddressId] = useState(initialDraft?.deliveryAddressId || defaultDeliveryAddress?.id || '')
  const [useManualDeliveryAddress, setUseManualDeliveryAddress] = useState(initialDraft?.useManualDeliveryAddress ?? savedAddresses.length === 0)
  const [deliveryAddressForm, setDeliveryAddressForm] = useState(() => createCheckoutAddress(user, initialDraft?.deliveryAddressForm))
  const [deliveryAddressError, setDeliveryAddressError] = useState('')

  // ---- Billing address ----
  const [billingSameAsDelivery, setBillingSameAsDelivery] = useState(initialDraft?.billingSameAsDelivery ?? true)
  const [billingAddressId, setBillingAddressId] = useState(initialDraft?.billingAddressId || defaultDeliveryAddress?.id || '')
  const [useManualBillingAddress, setUseManualBillingAddress] = useState(Boolean(initialDraft?.useManualBillingAddress))
  const [billingAddressForm, setBillingAddressForm] = useState(() => createCheckoutAddress(user, initialDraft?.billingAddressForm))
  const [billingAddressError, setBillingAddressError] = useState('')

  // ---- GST (optional business purchase) ----
  const [businessPurchase, setBusinessPurchase] = useState(
    initialDraft?.businessPurchase ?? Boolean(taxSettings.gstEnabled && user?.gstDetails?.gstin),
  )
  const [gstDetails, setGstDetails] = useState(() => ({
    legalName: initialDraft?.gstDetails?.legalName || user?.gstDetails?.legalName || '',
    tradeName: initialDraft?.gstDetails?.tradeName || user?.gstDetails?.tradeName || '',
    gstin: normalizeGstin(initialDraft?.gstDetails?.gstin || user?.gstDetails?.gstin),
  }))
  const [gstDetailsError, setGstDetailsError] = useState('')

  // ---- Coupon, delivery method & payment ----
  const [coupon, setCoupon] = useState(initialDraft?.coupon ?? initialCouponCode)
  const [appliedCoupon, setAppliedCoupon] = useState(initialDraft?.appliedCoupon ?? initialCouponCode)
  const [couponAttempted, setCouponAttempted] = useState(initialDraft?.couponAttempted ?? Boolean(initialCouponCode))
  const [paymentError, setPaymentError] = useState('')
  const [paymentNotice, setPaymentNotice] = useState(null)
  const [paying, setPaying] = useState(false)
  const [deliveryId, setDeliveryId] = useState(
    CHECKOUT_DELIVERY_IDS.has(initialDraft?.deliveryId) ? initialDraft.deliveryId : DEFAULT_DELIVERY_ID,
  )

  // Persist the draft so checkout survives navigation/refresh.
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

  // Track scroll position (throttled to one update per animation frame).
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

  // ---- Derived values ----
  const selectedDeliveryAddress = useManualDeliveryAddress
    ? normalizeAddress(deliveryAddressForm)
    : (savedAddresses.find((address) => address.id === deliveryAddressId) || defaultDeliveryAddress)

  const selectedBillingAddress = billingSameAsDelivery
    ? selectedDeliveryAddress
    : useManualBillingAddress
      ? normalizeAddress(billingAddressForm)
      : (savedAddresses.find((address) => address.id === billingAddressId) || selectedDeliveryAddress)

  const deliveryMethods = useMemo(
    () => createDeliveryMethods(shippingSettings).filter((method) => method.enabled),
    [shippingSettings],
  )

  // If the selected delivery method gets disabled, fall back to an available one.
  useEffect(() => {
    if (deliveryMethods.some((method) => method.id === deliveryId)) return
    const fallback = deliveryMethods.find((method) => method.id === DEFAULT_DELIVERY_ID) || deliveryMethods[0]
    if (fallback) setDeliveryId(fallback.id)
  }, [deliveryId, deliveryMethods])

  // Same seller/buyer state → CGST+SGST (intra-state), otherwise IGST (inter-state).
  const sellerStateCode = String(taxSettings.stateCode || taxSettings.gstin?.slice(0, 2) || '').padStart(2, '0')
  const placeOfSupplyStateCode = getIndianStateCode(selectedDeliveryAddress?.state)
  const supplyType = placeOfSupplyStateCode && sellerStateCode
    ? placeOfSupplyStateCode === sellerStateCode ? 'intra-state' : 'inter-state'
    : 'intra-state'

  // Not memoized on purpose: coupon validity depends on the current time.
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
  const checkoutTotal = pricing.total
  const minimumOrderNotMet = !minimumOrderAmountIsMet(
    pricing.taxableSubtotal,
    minimumOrderEnabled,
  )

  const { minimumQuantityError, hasUnavailableItems } = useMemo(() => {
    const violation = items.find(({ product, quantity }) => !productMeetsMinimumOrderQuantity(product, quantity))
    return {
      minimumQuantityError: violation ? getMinimumOrderQuantityMessage(violation.product) : '',
      hasUnavailableItems: items.some(
        ({ product, quantity }) =>
          !hasValidPrice(product.price) ||
          Number(product.stock) <= 0 ||
          quantity > Number(product.stock) ||
          !productMeetsMinimumOrderQuantity(product, quantity),
      ),
    }
  }, [items])

  // ---- Coupon handlers ----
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

  // ---- Address form handlers ----
  const updateDeliveryForm = (patch) => setDeliveryAddressForm((current) => ({ ...current, ...patch }))
  const updateBillingForm = (patch) => setBillingAddressForm((current) => ({ ...current, ...patch }))
  const updateGstDetails = (patch) => setGstDetails((current) => ({ ...current, ...patch }))

  const openDeliveryAddressForm = (address) => {
    setDeliveryAddressForm(createCheckoutAddress(user, address))
    setDeliveryAddressError('')
    setUseManualDeliveryAddress(true)
  }

  const closeDeliveryAddressForm = () => {
    setDeliveryAddressForm(createCheckoutAddress(user))
    setDeliveryAddressError('')
    if (savedAddresses.length > 0) setUseManualDeliveryAddress(false)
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

  // Validates and saves an address form; returns the saved address or null.
  const saveAddressInline = (form, addressType, { setError, setId, setForm, setManual }) => {
    const validationError = getAddressValidationError(form, { requireStructured: true, addressType })
    if (validationError) {
      setError(validationError)
      return null
    }
    const saved = onSaveAddress?.(trimAddressFields(form))
    if (!saved?.id) return null
    setId(saved.id)
    setForm(createCheckoutAddress(user, saved))
    setError('')
    setManual(false)
    return saved
  }

  const saveDeliveryAddressInline = () =>
    saveAddressInline(deliveryAddressForm, 'delivery', {
      setError: setDeliveryAddressError,
      setId: setDeliveryAddressId,
      setForm: setDeliveryAddressForm,
      setManual: setUseManualDeliveryAddress,
    })

  const saveBillingAddressInline = () =>
    saveAddressInline(billingAddressForm, 'billing', {
      setError: setBillingAddressError,
      setId: setBillingAddressId,
      setForm: setBillingAddressForm,
      setManual: setUseManualBillingAddress,
    })

  // ---- Page navigation ----
  // Back from page 2: reopen the confirmed addresses as editable forms.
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
    setActivePage(PAGE.ADDRESS)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  // Validate page 1 and move to page 2.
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

    // Snapshot addresses now so later saved-address updates can't change page 2.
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
        const validationError = getAddressValidationError(selectedBillingAddress, { addressType: 'billing' })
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
    setActivePage(PAGE.SUMMARY)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  // ---- Payment ----
  const lockPayment = () => {
    paymentInFlight.current = true
    setPaying(true)
  }

  const unlockPayment = () => {
    paymentInFlight.current = false
    setPaying(false)
  }

  const submitOrder = async (event) => {
    event?.preventDefault()
    if (paymentInFlight.current) return
    setPaymentError('')
    setPaymentNotice(null)

    const checkoutDeliveryAddress = checkoutAddresses?.delivery
    const checkoutBillingAddress = checkoutAddresses?.billing
    if (!checkoutDeliveryAddress) {
      setPaymentError('Select or save a delivery address before placing your order.')
      setActivePage(PAGE.ADDRESS)
      return
    }
    const addressValidationError = getAddressValidationError(checkoutDeliveryAddress)
    if (addressValidationError) {
      setPaymentError(addressValidationError)
      setActivePage(PAGE.ADDRESS)
      return
    }
    const billingValidationError = getAddressValidationError(checkoutBillingAddress, { addressType: 'billing' })
    if (billingValidationError) {
      setPaymentError(billingValidationError)
      setActivePage(PAGE.ADDRESS)
      return
    }

    // A previous attempt failed mid-way: retry the exact same checkout (same request id).
    if (orderConfirmationAttempt) {
      lockPayment()
      try {
        const result = await onPlaceOrder(orderConfirmationAttempt)
        if (result?.keepCheckoutOpen) {
          if (result.restartCheckout) {
            checkoutRequestId.current = createCheckoutRequestId()
            setOrderConfirmationAttempt(null)
          }
          setPaymentNotice(result.notice || { ...VERIFICATION_PENDING_NOTICE })
          unlockPayment()
        }
      } catch (error) {
        const notice = paymentNoticeForError(error)
        if (notice.retrySafe) {
          checkoutRequestId.current = createCheckoutRequestId()
          setOrderConfirmationAttempt(null)
        }
        setPaymentNotice(notice)
        unlockPayment()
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

    const selectedCheckout = {
      requestId: checkoutRequestId.current,
      checkoutMode: checkoutMode === 'buy-now' ? 'buy-now' : 'cart',
      address: checkoutDeliveryAddress,
      billingAddress: checkoutBillingAddress,
      gstProfile: checkoutAddresses?.gstProfile || null,
      payment: { type: 'Cashfree' },
      discount: pricing.couponDiscount,
      shipping: pricing.shipping,
      tax: pricing.tax,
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
      paymentMethod: 'Cashfree',
    }

    lockPayment()

    try {
      await onPrepareCheckout?.()
    } catch (error) {
      setPaymentError(error?.message || 'Unable to save your checkout details. Please try again.')
      unlockPayment()
      return
    }

    try {
      const result = await onPlaceOrder(selectedCheckout)
      // Parent asked to stay on checkout (e.g. payment pending/cancelled).
      if (result?.keepCheckoutOpen) {
        if (result.restartCheckout) {
          checkoutRequestId.current = createCheckoutRequestId()
          setOrderConfirmationAttempt(null)
        }
        setPaymentNotice(result.notice || { ...VERIFICATION_PENDING_NOTICE })
        unlockPayment()
      }
    } catch (error) {
      const notice = paymentNoticeForError(error)
      if (notice.retrySafe) {
        checkoutRequestId.current = createCheckoutRequestId()
        setOrderConfirmationAttempt(null)
      } else {
        // Ambiguous failures retry the same immutable order and idempotency key.
        setOrderConfirmationAttempt(selectedCheckout)
      }
      setPaymentNotice(notice)
      unlockPayment()
    }
  }

  const isAddressPage = activePage === PAGE.ADDRESS
  const hasSavedAddresses = savedAddresses.length > 0
  const payDisabled = !CASHFREE_PAYMENTS_ENABLED || !items.length || hasUnavailableItems || minimumOrderNotMet || paying

  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f8faf7] text-slate-800">
      <div className="mx-auto max-w-[960px] px-4 py-6 sm:px-6 sm:py-8">

        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
          {isAddressPage ? (
            <BackButton onClick={onBack}>Back to Cart</BackButton>
          ) : (
            <BackButton onClick={editCheckoutDetails}>
              Back to Address &amp; GST Details
            </BackButton>
          )}
        </div>

        <div className="mt-5">
          <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">
            {isAddressPage ? 'Page 1 of 2' : 'Page 2 of 2'}
          </span>
          <h1 className="mt-1 text-2xl font-black text-slate-900">
            {isAddressPage ? 'Address & GST Details' : 'Order Summary & Checkout'}
          </h1>
        </div>

        {/* ==================== PAGE 1: ADDRESS & GST ==================== */}
        {isAddressPage && (
          <div className="mt-6 space-y-6">

            {/* Delivery address (required) */}
            <section className={CARD_LG_CLASS}>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
                <div className="flex items-center gap-2.5">
                  <MapPin size={18} className="text-[#397a4a]" />
                  <h2 className="text-base font-extrabold text-slate-900">Delivery Address <span className="text-xs font-bold text-red-600">*</span></h2>
                </div>

                {hasSavedAddresses && (
                  <button
                    type="button"
                    onClick={() => (useManualDeliveryAddress ? closeDeliveryAddressForm() : openDeliveryAddressForm())}
                    className={LINK_BUTTON_CLASS}
                  >
                    {useManualDeliveryAddress ? 'Select from saved addresses' : '+ Add new address'}
                  </button>
                )}
              </div>

              {!useManualDeliveryAddress && hasSavedAddresses && (
                <div className="mt-4 space-y-3">
                  {savedAddresses.map((address) => (
                    <SavedDeliveryAddressOption
                      key={address.id}
                      address={address}
                      selected={selectedDeliveryAddress?.id === address.id}
                      onSelect={() => {
                        setDeliveryAddressId(address.id)
                        setPage1Error('')
                      }}
                      onEdit={() => openDeliveryAddressForm(address)}
                    />
                  ))}
                </div>
              )}

              {(useManualDeliveryAddress || !hasSavedAddresses) && (
                <DeliveryAddressForm
                  form={deliveryAddressForm}
                  error={deliveryAddressError}
                  showActions={hasSavedAddresses}
                  onChange={updateDeliveryForm}
                  onCancel={closeDeliveryAddressForm}
                  onSave={() => saveDeliveryAddressInline()}
                />
              )}
            </section>

            {/* Billing address (optional) */}
            <section className={CARD_LG_CLASS}>
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <FileText size={18} className="text-[#397a4a]" />
                <h2 className="text-base font-extrabold text-slate-900">Billing Address <span className="text-xs font-normal text-slate-400">(Optional)</span></h2>
              </div>

              <div className="mt-4">
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200/60 bg-[#f8faf7] p-3.5">
                  <input
                    type="checkbox"
                    checked={billingSameAsDelivery}
                    onChange={(event) => {
                      setBillingSameAsDelivery(event.target.checked)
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

              {!billingSameAsDelivery && (
                <div className="mt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">Select Billing Address</h3>
                    {hasSavedAddresses && (
                      <button
                        type="button"
                        onClick={() => (useManualBillingAddress ? closeBillingAddressForm() : openBillingAddressForm())}
                        className={LINK_BUTTON_CLASS}
                      >
                        {useManualBillingAddress ? 'Select saved address' : '+ Add custom billing address'}
                      </button>
                    )}
                  </div>

                  {!useManualBillingAddress && hasSavedAddresses && (
                    <div className="space-y-2">
                      {savedAddresses.map((address) => (
                        <SavedBillingAddressOption
                          key={address.id}
                          address={address}
                          selected={selectedBillingAddress?.id === address.id}
                          onSelect={() => setBillingAddressId(address.id)}
                        />
                      ))}
                    </div>
                  )}

                  {(useManualBillingAddress || !hasSavedAddresses) && (
                    <BillingAddressForm form={billingAddressForm} error={billingAddressError} onChange={updateBillingForm} />
                  )}
                </div>
              )}
            </section>

            <GstDetailsSection
              gstEnabled={taxSettings.gstEnabled}
              businessPurchase={businessPurchase}
              onToggle={(checked) => {
                setBusinessPurchase(checked)
                setGstDetailsError('')
              }}
              gstDetails={gstDetails}
              onChange={updateGstDetails}
              error={gstDetailsError}
            />

            {/* Only the most important page 1 message is shown */}
            {page1Error && <PageAlert tone="red">{page1Error}</PageAlert>}
            {minimumQuantityError && !page1Error && <PageAlert tone="amber">{minimumQuantityError}</PageAlert>}
            {minimumOrderNotMet && !minimumQuantityError && !page1Error && <PageAlert tone="amber">{MINIMUM_ORDER_MESSAGE}</PageAlert>}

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

        {/* ==================== PAGE 2: SUMMARY & PAYMENT ==================== */}
        {!isAddressPage && (
          <div className="mt-6 space-y-6">

            <CheckoutAddressSummary
              addresses={checkoutAddresses}
              billingSameAsDelivery={billingSameAsDelivery}
              gstEnabled={taxSettings.gstEnabled}
              onEdit={editCheckoutDetails}
            />

            {/* Products */}
            <section className={CARD_MD_CLASS}>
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
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-bold text-amber-800">
                    No items in checkout. Return to your cart or store.
                  </div>
                )}

                {items.map(({ key, product, quantity }) => (
                  <CheckoutItemRow
                    key={key}
                    itemKey={key}
                    product={product}
                    quantity={quantity}
                    onUpdateQuantity={onUpdateQuantity}
                    onRemoveItem={onRemoveItem}
                  />
                ))}
              </div>
            </section>

            {/* Delivery method */}
            <section className={CARD_LG_CLASS}>
              <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3.5">
                <Truck size={18} className="text-[#397a4a]" />
                <div>
                  <h2 className="text-base font-extrabold text-slate-900">Delivery Method</h2>
                  <p className="text-[10px] text-slate-500">Choose how you would like to receive your order.</p>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {deliveryMethods.map((method) => (
                  <DeliveryMethodOption
                    key={method.id}
                    method={method}
                    selected={deliveryId === method.id}
                    onSelect={() => {
                      setDeliveryId(method.id)
                      setPaymentError('')
                    }}
                  />
                ))}
              </div>
            </section>

            {/* Coupons */}
            <section className={CARD_SM_CLASS}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <Tag size={15} className="text-[#397a4a]" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">Apply Offers & Coupons</h3>
                </div>
                {pricing.coupon.status === 'applied' && (
                  <button type="button" onClick={handleClearCoupon} className="text-xs font-bold text-red-600 hover:underline">
                    Remove Coupon
                  </button>
                )}
              </div>

              {Boolean(coupons.length) && (
                <div className="mt-3 flex gap-2 overflow-x-auto pb-1 scrollbar-none">
                  {coupons.map((availableCoupon) => (
                    <CouponCard
                      key={availableCoupon.code || availableCoupon.id}
                      coupon={availableCoupon}
                      applied={appliedCoupon === availableCoupon.code}
                      onApply={() => handleApplyCoupon(availableCoupon.code)}
                    />
                  ))}
                </div>
              )}

              <div className="mt-2.5 flex gap-2">
                <input
                  value={coupon}
                  onChange={(event) => setCoupon(event.target.value)}
                  placeholder="COUPON CODE"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-slate-200 bg-[#fafbfa] px-3 text-xs font-bold uppercase tracking-wider outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleApplyCoupon(coupon)}
                  className={`rounded-lg px-4 text-xs font-extrabold ${DARK_BUTTON_CLASS}`}
                >
                  Apply
                </button>
              </div>

              {couponAttempted && pricing.coupon.message && (
                <p className={`mt-2 text-xs font-bold ${pricing.coupon.status === 'applied' ? 'text-emerald-700' : 'text-red-600'}`}>
                  {pricing.coupon.message}
                </p>
              )}
            </section>

            {/* Price breakdown & payment */}
            <section className={CARD_MD_CLASS}>
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#397a4a]">Price Breakdown</span>
                <ShoppingBag size={18} className="text-slate-400" />
              </div>

              <div className="mt-4 space-y-2.5 text-xs text-slate-600">
                <SummaryRow label="Item Subtotal (excluding GST)" value={formatCheckoutCurrency(pricing.sellingSubtotal)} />
                {pricing.couponDiscount > 0 && (
                  <SummaryRow label="Coupon Discount" value={`−${formatCheckoutCurrency(pricing.couponDiscount)}`} accent />
                )}
                {pricing.shipping > 0 && (
                  <SummaryRow label="Delivery Charges" value={formatCheckoutCurrency(pricing.shipping)} />
                )}
                <SummaryRow label="Product GST" value={formatCheckoutCurrency(pricing.productTax)} />
                {pricing.shippingTax > 0 && (
                  <SummaryRow label="Delivery GST" value={formatCheckoutCurrency(pricing.shippingTax)} />
                )}
              </div>

              <div className="my-4 h-px bg-slate-100" />

              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="text-xs font-bold text-slate-500">Total Payable Amount</span>
                  <p className="text-[10px] font-bold text-slate-400">Includes taxes & charges</p>
                </div>
                <strong className="text-2xl font-black tracking-tight text-slate-950">
                  {formatCheckoutCurrency(checkoutTotal)}
                </strong>
              </div>

              {paymentNotice && <PaymentNotice notice={paymentNotice} />}
              {paymentError && <SummaryAlert tone="red">{paymentError}</SummaryAlert>}
              {hasUnavailableItems && !minimumQuantityError && (
                <SummaryAlert tone="amber">
                  Some products do not meet their stock or minimum quantity requirements. Please adjust your cart before placing your order.
                </SummaryAlert>
              )}
              {minimumQuantityError && <SummaryAlert tone="amber">{minimumQuantityError}</SummaryAlert>}
              {minimumOrderNotMet && <SummaryAlert tone="amber">{MINIMUM_ORDER_MESSAGE}</SummaryAlert>}

              <PolicyNotice onOpenPolicy={onOpenPolicy} />

              <button
                type="button"
                onClick={submitOrder}
                disabled={payDisabled}
                className="mt-4 flex h-13 w-full items-center justify-center gap-2 rounded-full bg-[#253329] px-6 text-sm font-extrabold text-white shadow-md transition hover:bg-[#397a4a] disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
              >
                <LockKeyhole size={16} />
                {PRIMARY_ACTION_LABEL}
              </button>
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
