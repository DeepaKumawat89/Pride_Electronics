import {
  Check,
  CheckCircle2,
  CreditCard,
  Download,
  Headphones,
  ImagePlus,
  MapPin,
  Package,
  ReceiptText,
  RotateCcw,
  Star,
  Truck,
  XCircle,
} from 'lucide-react'
import { memo, useCallback, useMemo, useState } from 'react'
import { formatCurrency, parsePrice } from '../../utils/currency'
import downloadInvoicePdf from './InvoicePdf'
import { initialInvoiceSettings } from '../../../data/invoice'
import { getCustomerOrderInvoice } from '../../../firebase/customerData'
import { getOrderDeliverySnapshot } from '../../../utils/orderDelivery'
import { getOrderDisplayId } from '../../../utils/orderIdentifiers'
import {
  formatOrderDate,
  formatOrderTime,
  getOrderDeliveredAt,
  getOrderPlacedMoment,
  getStatusMoment,
} from '../../../utils/orderTimestamps'
import {
  getProductReturnPolicyDisplay,
  getReturnPolicyDeadline,
  isReturnPolicyEligible,
} from '../../../utils/productReturnPolicy'
import BackButton from '../common/BackButton'

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_RETURN_IMAGES = 3
const SUPPORT_EMAIL = 'support@pridecircuit.in'
const STAR_VALUES = [1, 2, 3, 4, 5]

const RETURN_REASONS = [
  'Product is damaged',
  'Wrong product received',
  'Product does not match description',
  'Missing parts or accessories',
  'No longer needed',
]
const CANCELLABLE_STATUSES = ['Pending', 'Confirmed', 'Processing']
const POLICY_VISIBLE_STATUSES = ['Delivered', 'Returned', 'Refunded']
const PAID_STATUSES = ['paid', 'successful', 'captured']
const FAILED_PAYMENT_STATUSES = ['failed', 'cancelled']
const SHIPPING_METHODS = ['standard_delivery', 'delivery_express']

const STAGE_BY_STATUS = {
  Pending: 0,
  Ordered: 0,
  Confirmed: 0,
  Processing: 0,
  Packed: 0,
  Shipped: 1,
  'Out for Delivery': 2,
  Delivered: 3,
  Returned: 3,
  Refunded: 3,
}

const CANCEL_ACTION = ['Cancel Order', XCircle]
const STATIC_HELP_ACTIONS = [
  ['Report an Issue', Package],
  ['Billing & Payment Help', CreditCard],
  ['Delivery Help', Truck],
  ['Contact Support', Headphones],
]

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const findLastEvent = (history, predicate) => {
  for (let index = (history?.length || 0) - 1; index >= 0; index -= 1) {
    if (predicate(history[index])) return history[index]
  }
  return undefined
}

const pricesExcludeTaxFor = (order) =>
  order.pricingModel === 'gst-exclusive-v1' ||
  (Number(order.invoice?.schemaVersion || 0) >= 4 &&
    order.invoice?.tax?.pricesIncludeTax === false)

const getFinancials = (order, taxSettings) => {
  if (order.invoice?.generatedBy === 'server') {
    const amounts = order.invoice.amounts || {}
    return {
      itemTotal: parsePrice(amounts.subtotal),
      discount: parsePrice(amounts.couponDiscount),
      delivery: parsePrice(amounts.shipping),
      tax: parsePrice(amounts.totalGst),
      total: parsePrice(amounts.total),
      gstBreakdown: order.invoice.tax || null,
    }
  }

  const items = order.items || []
  const itemTotal = items.reduce(
    (sum, item) => sum + parsePrice(item.price) * Number(item.qty || 1),
    0,
  )
  const discount = parsePrice(order.discount || 0)
  const delivery = parsePrice(order.deliveryCharges || 0)
  const calculatedProductTax = items.reduce((sum, item) => {
    const gross = parsePrice(item.price) * Number(item.qty || 1)
    const allocatedDiscount = itemTotal > 0 ? (discount * gross) / itemTotal : 0
    const lineTaxableValue = Math.max(0, gross - allocatedDiscount)
    const rate = Math.max(0, Math.min(100, Number(item.taxRate || 0)))
    return sum + (lineTaxableValue * rate) / 100
  }, 0)
  const tax =
    taxSettings.gstEnabled === false
      ? 0
      : parsePrice(order.taxAmount || 0) || Math.round(calculatedProductTax)
  const total =
    parsePrice(order.total) ||
    Math.max(0, itemTotal - discount + delivery + (taxSettings.pricesIncludeTax ? 0 : tax))
  return { itemTotal, discount, delivery, tax, total }
}

const getProgress = (order) => {
  const statusMoment = (statuses, fallbackDate, fallbackTime) => {
    const event = findLastEvent(order.statusHistory, (item) => statuses.includes(item.status))
    return getStatusMoment(event, fallbackDate, fallbackTime)
  }
  const confirmed = statusMoment(
    ['Confirmed', 'Processing', 'Packed', 'Pending', 'Ordered'],
    order.confirmedDate || order.date,
    order.confirmedTime || order.orderTime,
  )
  const shipped = statusMoment(['Shipped'], order.shippedDate, order.shippedTime)
  const outForDelivery = statusMoment(
    ['Out for Delivery'],
    order.outForDeliveryDate,
    order.outForDeliveryTime,
  )
  const delivered = statusMoment(
    ['Delivered'],
    order.status === 'Delivered' ? order.deliveryDate : undefined,
    order.deliveredTime,
  )
  return {
    stages: [
      { label: 'Order Confirmed', ...confirmed },
      { label: 'Shipped', ...shipped },
      { label: 'Out for Delivery', ...outForDelivery },
      { label: 'Delivered', ...delivered },
    ],
    current: STAGE_BY_STATUS[order.status] ?? 0,
  }
}

const paymentStatusTone = (status) => {
  const value = String(status || '').toLowerCase()
  if (PAID_STATUSES.includes(value)) return 'text-emerald-700'
  if (FAILED_PAYMENT_STATUSES.includes(value)) return 'text-red-600'
  return 'text-amber-700'
}

const supportLink = (subject) =>
  `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`

/* -------------------------------------------------------------------------- */
/* Small shared components                                                    */
/* -------------------------------------------------------------------------- */

const StatusPill = memo(function StatusPill({ status }) {
  const tone =
    status === 'Delivered'
      ? 'bg-emerald-50 text-emerald-700'
      : status === 'Cancelled'
        ? 'bg-red-50 text-red-600'
        : 'bg-amber-50 text-amber-700'
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-wider ${tone}`}>
      <span className="size-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
})

const SectionTitle = memo(function SectionTitle({ children, icon: Icon }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
      {Icon && <Icon size={17} className="text-[#536a50]" />}
      {children}
    </h2>
  )
})

const SummaryRow = memo(function SummaryRow({ label, value, muted = false }) {
  return (
    <div className="flex items-center justify-between gap-4 py-2 text-[11px]">
      <span className="text-slate-500">{label}</span>
      <strong className={muted ? 'text-emerald-700' : 'text-slate-800'}>{value}</strong>
    </div>
  )
})

/* -------------------------------------------------------------------------- */
/* Progress tracker                                                           */
/* -------------------------------------------------------------------------- */

const OrderProgress = memo(function OrderProgress({ cancelled, progress }) {
  return (
    <section aria-label="Order progress" className="overflow-x-auto pb-2">
      {cancelled ? (
        <div className="flex min-w-fit items-center gap-3 rounded-2xl bg-red-50 px-4 py-3 text-[10px] font-bold text-red-600">
          <span className="grid size-7 place-items-center rounded-full bg-red-100">×</span>
          This order was cancelled. Any applicable refund is being processed.
        </div>
      ) : (
        <ol className="flex min-w-[520px] items-start px-1 pt-1">
          {progress.stages.map((stage, index) => {
            const completed = index <= progress.current
            return (
              <li key={stage.label} className="relative flex-1 text-center">
                {index > 0 && (
                  <span className={`absolute left-0 top-3.5 h-0.5 w-1/2 ${index <= progress.current ? 'bg-[#75916f]' : 'bg-slate-200'}`} />
                )}
                {index < progress.stages.length - 1 && (
                  <span className={`absolute right-0 top-3.5 h-0.5 w-1/2 ${index < progress.current ? 'bg-[#75916f]' : 'bg-slate-200'}`} />
                )}
                <span className={`relative z-10 mx-auto grid size-7 place-items-center rounded-full border-2 ${completed ? 'border-[#75916f] bg-[#75916f] text-white' : 'border-slate-200 bg-white text-slate-300'}`}>
                  {completed ? <Check size={13} strokeWidth={3} /> : <span className="size-1.5 rounded-full bg-current" />}
                </span>
                <strong className={`mt-2 block text-[9px] ${completed ? 'text-slate-800' : 'text-slate-400'}`}>
                  {stage.label}
                </strong>
                {(stage.date || stage.time) && completed && (
                  <span className="mt-1 block text-[8px] text-slate-400">
                    {[stage.date, stage.time].filter(Boolean).join(' · ')}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
})

/* -------------------------------------------------------------------------- */
/* Products                                                                   */
/* -------------------------------------------------------------------------- */

const ProductRow = memo(function ProductRow({
  item,
  pricesExcludeTax,
  showPolicy,
  deliveredDate,
  returnPolicy,
  requestStatus,
  onRequest,
  now,
}) {
  const quantity = Number(item.qty || 1)
  const unitPrice = parsePrice(item.price)
  const total = Math.max(0, unitPrice * quantity)
  const policyDeadline = getReturnPolicyDeadline(deliveredDate, returnPolicy)

  return (
    <div className="grid gap-4 py-5 first:pt-1 sm:grid-cols-[76px_minmax(0,1fr)_auto] sm:items-center">
      <img
        src={item.image}
        alt={item.productName}
        loading="lazy"
        decoding="async"
        className="size-19 rounded-xl object-cover"
      />
      <div className="min-w-0">
        <h3 className="text-xs font-extrabold leading-5 text-slate-900 sm:text-sm">{item.productName}</h3>
        {(item.variant || item.specification) && (
          <p className="mt-1 text-[9px] text-slate-400">{item.variant || item.specification}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[9px] text-slate-500">
          <span>Quantity: <strong className="text-slate-700">{quantity}</strong></span>
          <span>Unit price: <strong className="text-slate-700">{formatCurrency(unitPrice)}{pricesExcludeTax ? ' (Excl. GST)' : ''}</strong></span>
        </div>
        {showPolicy && (
          <div className="mt-2 text-[9px] leading-4 text-slate-500">
            <strong className="text-slate-700">{returnPolicy.label}</strong>
            {returnPolicy.days > 0 && policyDeadline && (
              <span>
                {' '}· {returnPolicy.days} days · {policyDeadline.getTime() >= now ? 'Eligible until' : 'Eligibility ended'} {formatOrderDate(policyDeadline)} at {formatOrderTime(policyDeadline)}
              </span>
            )}
            <span className="block">{returnPolicy.conditions}</span>
            <span className="block">{returnPolicy.customerRights}</span>
          </div>
        )}
        {showPolicy && requestStatus && (
          <span className="mt-2 inline-flex rounded-full bg-amber-50 px-2.5 py-1 text-[8px] font-extrabold text-amber-700">
            {requestStatus}
          </span>
        )}
        {showPolicy && !requestStatus && isReturnPolicyEligible(deliveredDate, returnPolicy, now) && (
          <button
            type="button"
            onClick={() => onRequest(returnPolicy.type, item)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-[#253329] px-3 py-2 text-[8px] font-extrabold text-white transition hover:bg-[#397a4a]"
          >
            <RotateCcw size={12} />
            {returnPolicy.type === 'replacement' ? 'Request Replacement' : 'Request Return'}
          </button>
        )}
      </div>
      <div className="sm:text-right">
        <span className="block text-[8px] font-bold uppercase tracking-wider text-slate-400">Total price{pricesExcludeTax ? ' (Excl. GST)' : ''}</span>
        <strong className="mt-1 block text-sm text-slate-950">{formatCurrency(total)}</strong>
      </div>
    </div>
  )
})

/* -------------------------------------------------------------------------- */
/* Delivery, payment and summary                                              */
/* -------------------------------------------------------------------------- */

const DeliveryAndPayment = memo(function DeliveryAndPayment({ order, deliveryMethod, delivered, deliveredDate }) {
  return (
    <div>
      <SectionTitle icon={MapPin}>Delivery</SectionTitle>
      <dl className="mt-4 space-y-3 text-[10px]">
        {deliveryMethod ? (
          <>
            <div><dt className="text-slate-400">Delivery Method</dt><dd className="mt-0.5 font-bold text-[#397a4a]">{deliveryMethod.label}</dd></div>
            {deliveryMethod.method === 'office_pickup' && (
              <div><dt className="text-slate-400">Office address</dt><dd className="mt-0.5 max-w-md font-semibold leading-5 text-slate-600">Office No. 237, 2nd Floor, XION Mall, Hinjawadi, Pune – 411057.</dd></div>
            )}
          </>
        ) : (
          <div><dt className="text-slate-400">Delivery Method</dt><dd className="mt-0.5 font-semibold text-slate-500">Not recorded for this order</dd></div>
        )}
        <div><dt className="text-slate-400">{delivered ? 'Delivered on' : 'Estimated delivery'}</dt><dd className="mt-0.5 font-bold text-slate-700">{delivered && deliveredDate ? formatOrderDate(deliveredDate) : order.deliveryDate || 'Being scheduled'}</dd></div>
      </dl>
      <div className="mt-6 border-t border-slate-100 pt-6">
        <SectionTitle icon={CreditCard}>Payment Details</SectionTitle>
        <dl className="mt-4 space-y-3 text-[10px]">
          <div><dt className="text-slate-400">Payment method</dt><dd className="mt-0.5 font-bold text-slate-700">{order.paymentMethod || 'Online payment'}</dd></div>
          <div><dt className="text-slate-400">Payment status</dt><dd className={`mt-0.5 font-bold ${paymentStatusTone(order.paymentStatus)}`}>{order.paymentStatus || 'Pending'}</dd></div>
          {order.transactionId && (
            <div><dt className="text-slate-400">Cashfree transaction ID</dt><dd className="mt-0.5 break-all font-mono text-[9px] font-semibold text-slate-600">{order.transactionId}</dd></div>
          )}
          {order.trackingId && (
            <div><dt className="text-slate-400">Tracking ID</dt><dd className="mt-0.5 break-all font-mono text-[9px] font-semibold text-slate-600">{order.trackingId}</dd></div>
          )}
        </dl>
      </div>
    </div>
  )
})

const OrderSummary = memo(function OrderSummary({
  financials,
  deliveryMethod,
  pricesExcludeTax,
  pricesIncludeTax,
}) {
  const { gstBreakdown } = financials
  return (
    <div className="max-w-md md:ml-auto md:w-full">
      <SectionTitle icon={ReceiptText}>Order Summary</SectionTitle>
      <div className="mt-3">
        <SummaryRow label={`Item total${pricesExcludeTax ? ' (Excl. GST)' : ''}`} value={formatCurrency(financials.itemTotal)} />
        {financials.discount > 0 && (
          <SummaryRow label="Coupon discount" value={`− ${formatCurrency(financials.discount)}`} muted />
        )}
        {SHIPPING_METHODS.includes(deliveryMethod?.method) && financials.delivery > 0 && (
          <SummaryRow label="Delivery charges" value={formatCurrency(financials.delivery)} />
        )}
        {gstBreakdown?.supplyType === 'intra-state' ? (
          <>
            <SummaryRow label="CGST" value={formatCurrency(gstBreakdown.cgst)} />
            <SummaryRow label="SGST" value={formatCurrency(gstBreakdown.sgst)} />
          </>
        ) : gstBreakdown?.supplyType === 'inter-state' ? (
          <SummaryRow label="IGST" value={formatCurrency(gstBreakdown.igst)} />
        ) : (
          <SummaryRow label={`GST / Taxes (${pricesIncludeTax ? 'included' : 'added'})`} value={formatCurrency(financials.tax)} />
        )}
        <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-4">
          <strong className="text-sm text-slate-900">Grand Total</strong>
          <strong className="text-xl text-[#253329]">{formatCurrency(financials.total)}</strong>
        </div>
      </div>
    </div>
  )
})

/* -------------------------------------------------------------------------- */
/* Feedback                                                                   */
/* -------------------------------------------------------------------------- */

function FeedbackSection({ order, onSubmitFeedback }) {
  const [rating, setRating] = useState(0)
  const [review, setReview] = useState('')
  const [submittedFeedback, setSubmittedFeedback] = useState(order.feedback || null)
  const [isEditingReview, setIsEditingReview] = useState(false)

  const startEditing = () => {
    setRating(submittedFeedback.rating)
    setReview(submittedFeedback.review || '')
    setIsEditingReview(true)
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!rating || !review.trim()) return

    const previousFeedback = submittedFeedback
    const wasEditing = isEditingReview
    const productId = order.items?.[0]?.productId || ''
    const feedback = { rating, review: review.trim(), productId }

    // Optimistic update; rolled back if the save fails.
    setSubmittedFeedback(feedback)
    setIsEditingReview(false)
    try {
      await onSubmitFeedback?.(order.id, feedback, productId)
    } catch {
      setSubmittedFeedback(previousFeedback)
      setIsEditingReview(wasEditing)
    }
  }

  return (
    <section className="border-t border-slate-100 py-6">
      <SectionTitle icon={Star}>Rate your purchase</SectionTitle>
      {submittedFeedback && !isEditingReview ? (
        <div className="mt-4">
          <div className="flex items-center gap-1" aria-label={`${submittedFeedback.rating} out of 5 stars`}>
            {STAR_VALUES.map((value) => (
              <Star key={value} size={17} className={value <= submittedFeedback.rating ? 'text-[#ffb000]' : 'text-slate-200'} fill={value <= submittedFeedback.rating ? 'currentColor' : 'none'} />
            ))}
          </div>
          <p className="mt-3 max-w-3xl text-[11px] leading-5 text-slate-600">{submittedFeedback.review}</p>
          <div className="mt-3 flex items-center gap-3">
            <p className="inline-flex items-center gap-1.5 text-[9px] font-bold text-emerald-700"><CheckCircle2 size={13} /> Feedback submitted</p>
            <button
              type="button"
              onClick={startEditing}
              className="rounded-full bg-slate-100 px-3 py-1 text-[9px] font-extrabold text-slate-600 transition hover:bg-[#397a4a] hover:text-white"
            >
              Edit Review
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 max-w-3xl">
          <div className="flex gap-1" role="radiogroup" aria-label="Purchase rating">
            {STAR_VALUES.map((value) => (
              <button key={value} type="button" role="radio" aria-checked={rating === value} onClick={() => setRating(value)} className="grid size-9 place-items-center rounded-full transition hover:bg-amber-50" aria-label={`${value} star${value > 1 ? 's' : ''}`}>
                <Star size={19} className={value <= rating ? 'text-[#ffb000]' : 'text-slate-300'} fill={value <= rating ? 'currentColor' : 'none'} />
              </button>
            ))}
          </div>
          <label htmlFor="order-feedback" className="mt-4 block text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Write your feedback</label>
          <textarea id="order-feedback" required value={review} onChange={(event) => setReview(event.target.value)} rows={4} placeholder="Tell us about the product and delivery experience..." className="mt-2 w-full resize-y rounded-xl border border-slate-200 p-3 text-xs outline-none transition" />
          <div className="mt-3 flex items-center gap-2">
            <button disabled={!rating || !review.trim()} className="rounded-full bg-[#253329] px-5 py-2.5 text-[10px] font-extrabold text-white transition hover:bg-[#ff5c35] disabled:cursor-not-allowed disabled:opacity-40">
              {isEditingReview ? 'Update Review' : 'Submit Feedback'}
            </button>
            {isEditingReview && (
              <button type="button" onClick={() => setIsEditingReview(false)} className="rounded-full border border-slate-200 px-4 py-2 text-[10px] font-extrabold text-slate-500 hover:bg-slate-100">
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}

/* -------------------------------------------------------------------------- */
/* Return form                                                                */
/* -------------------------------------------------------------------------- */

function ReturnPanel({ order, requestType, eligibleItems, initialItem, onSubmitReturn, onClose }) {
  const [reason, setReason] = useState('')
  const [description, setDescription] = useState('')
  const [images, setImages] = useState([])
  const [selection, setSelection] = useState(() => ({
    [`${initialItem.productId}::${initialItem.variantId || ''}`]: 1,
  }))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const selectImages = (event) => {
    const files = [...event.target.files].slice(0, MAX_RETURN_IMAGES)
    const invalid = files.find((file) => !file.type.startsWith('image/') || file.size > 8 * 1024 * 1024)
    if (invalid) {
      setError('Upload image files smaller than 8 MB each.')
      event.target.value = ''
      return
    }
    setError('')
    setImages(files)
  }

  const toggleItem = (item) => {
    const key = `${item.productId}::${item.variantId || ''}`
    setSelection((current) => {
      const next = { ...current }
      if (next[key]) delete next[key]
      else next[key] = 1
      return next
    })
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!reason || !description.trim() || submitting) return
    const items = eligibleItems
      .filter(({ item }) => selection[`${item.productId}::${item.variantId || ''}`])
      .map(({ item }) => ({
        productId: item.productId,
        variantId: item.variantId || '',
        quantity: Number(selection[`${item.productId}::${item.variantId || ''}`]),
      }))
    if (!items.length) {
      setError('Select at least one product.')
      return
    }
    setSubmitting(true)
    setError('')
    try {
      const request = await onSubmitReturn?.(order.id, {
        requestType,
        items,
        reason,
        description: description.trim(),
        images,
      })
      if (request) onClose()
      else setError('The request could not be submitted. Please try again.')
    } catch (submitError) {
      setError(submitError.message || 'The request could not be submitted.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mt-5 border-t border-slate-100 pt-5">
      <div className="flex items-center justify-between gap-3">
        <strong className="text-xs text-slate-900">Request {requestType === 'replacement' ? 'Replacement' : 'Return'}</strong>
        <button type="button" onClick={onClose} className="text-[9px] font-extrabold text-slate-500">Close</button>
      </div>
      <form onSubmit={submit} className="mt-4 grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 sm:col-span-2">
          {eligibleItems.map(({ item }) => {
            const key = `${item.productId}::${item.variantId || ''}`
            const maximum = Number(item.qty || item.quantity || 1)
            return (
              <div key={key} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 p-3">
                <input type="checkbox" checked={Boolean(selection[key])} onChange={() => toggleItem(item)} />
                <span className="min-w-0 flex-1 text-[10px] font-bold text-slate-700">{item.productName}{item.variant ? ` · ${item.variant}` : ''}</span>
                {selection[key] && <input type="number" min="1" max={maximum} value={selection[key]} onChange={(event) => setSelection((current) => ({ ...current, [key]: event.target.value }))} className="h-9 w-20 rounded-xl border border-slate-200 px-3 text-xs" aria-label={`Quantity for ${item.productName}`} />}
              </div>
            )
          })}
        </div>
        <label className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Reason
          <select required value={reason} onChange={(event) => setReason(event.target.value)} className="mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold normal-case tracking-normal text-slate-700 outline-none">
            <option value="">Select a reason</option>
            {RETURN_REASONS.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Supporting images
          <span className="mt-2 flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold normal-case tracking-normal text-slate-500"><ImagePlus size={14} />{images.length ? `${images.length} image(s) selected` : 'Attach up to 3 images'}</span>
          <input type="file" accept="image/*" multiple onChange={selectImages} className="sr-only" />
        </label>
        <label className="text-[9px] font-extrabold uppercase tracking-wider text-slate-500 sm:col-span-2">Description
          <textarea required maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-2 min-h-24 w-full rounded-xl border border-slate-200 p-3 text-xs font-medium normal-case tracking-normal text-slate-700 outline-none" />
        </label>
        {error && <p role="alert" className="text-[9px] font-bold text-red-600 sm:col-span-2">{error}</p>}
        <button disabled={submitting} className="h-11 rounded-full bg-[#253329] px-5 text-[10px] font-extrabold text-white disabled:cursor-wait disabled:opacity-60 sm:col-span-2">{submitting ? 'Submitting…' : `Submit ${requestType === 'replacement' ? 'Replacement' : 'Return'} Request`}</button>
      </form>
      <p className="mt-3 text-[9px] leading-4 text-slate-400">Requests are reviewed before collection. Refunds begin only after receipt and inspection.</p>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Help & actions                                                             */
/* -------------------------------------------------------------------------- */

function HelpActions({
  order,
  orderDisplayId,
  cancellable,
  onCancelOrder,
}) {
  const [activeAction, setActiveAction] = useState('')

  const helpActions = useMemo(
    () => [
      ...(cancellable ? [CANCEL_ACTION] : []),
      ...STATIC_HELP_ACTIONS,
    ],
    [cancellable],
  )

  const toggleAction = (label) =>
    setActiveAction((current) => (current === label ? '' : label))

  return (
    <div className="py-6">
      <SectionTitle icon={Headphones}>Help & Actions</SectionTitle>
      <div className="mt-4 flex flex-wrap gap-2">
        {helpActions.map(([label, Icon]) =>
          label === 'Contact Support' ? (
            <a key={label} href={supportLink(`Help with order ${orderDisplayId}`)} className="inline-flex items-center gap-2 rounded-full border border-slate-200 px-4 py-2.5 text-[9px] font-extrabold text-slate-600 transition hover:border-[#75916f] hover:text-[#253329]"><Icon size={14} />{label}</a>
          ) : (
            <button key={label} type="button" onClick={() => toggleAction(label)} className={`inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-[9px] font-extrabold transition ${activeAction === label ? 'border-[#75916f] bg-[#eef4e8] text-[#253329]' : 'border-slate-200 text-slate-600 hover:border-[#75916f]'}`}><Icon size={14} />{label}</button>
          ),
        )}
      </div>

      {activeAction === 'Cancel Order' && cancellable && (
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <div><p className="text-[10px] font-extrabold text-slate-800">Cancel this order?</p><p className="mt-1 text-[9px] leading-4 text-slate-400">Reserved stock will be released. Paid orders will move to refund processing.</p></div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setActiveAction('')} className="rounded-full border border-slate-200 px-4 py-2.5 text-[9px] font-extrabold text-slate-500">Keep Order</button>
            <button type="button" onClick={() => { if (onCancelOrder?.(order.id) !== false) setActiveAction('') }} className="rounded-full bg-red-600 px-4 py-2.5 text-[9px] font-extrabold text-white">Confirm Cancellation</button>
          </div>
        </div>
      )}

      {activeAction && activeAction !== 'Cancel Order' && (
        <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] leading-5 text-slate-500">Tell our support team about your {activeAction.toLowerCase()} request for order {orderDisplayId}.</p>
          <a href={supportLink(`${activeAction} - ${orderDisplayId}`)} className="w-fit rounded-full bg-[#253329] px-4 py-2.5 text-[9px] font-extrabold text-white">Contact Support</a>
        </div>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Invoice                                                                    */
/* -------------------------------------------------------------------------- */

function InvoiceSection({ order }) {
  const [downloading, setDownloading] = useState(false)

  const download = useCallback(async () => {
    setDownloading(true)
    try {
      const invoice = await getCustomerOrderInvoice(order.id)
      await downloadInvoicePdf({ ...order, invoice })
    } catch {
      // Invoice download failures are intentionally silent in this view.
    } finally {
      setDownloading(false)
    }
  }, [order])

  const gst = order.invoice?.buyer?.gst

  return (
    <div className="flex flex-col gap-4 border-t border-slate-100 py-6 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <SectionTitle icon={ReceiptText}>Invoice</SectionTitle>
        <p className="mt-1 text-[9px] text-slate-400">
          Invoice {order.invoice?.invoiceNumber || order.invoiceNumber || 'being prepared'}
          {' · '}
          {new Date(order.invoice?.invoiceDate || order.invoiceDate || order.date).toLocaleDateString('en-IN')}
        </p>
        {gst && (
          <div className="mt-3 max-w-xl rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2.5 text-[9px] leading-4 text-emerald-950">
            <strong className="block text-[10px]">{gst.legalName}</strong>
            <span>GSTIN: {gst.gstin}</span>
            <span className="block text-emerald-800">{gst.address}</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={download} disabled={downloading} aria-busy={downloading} className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#253329] px-5 text-[10px] font-extrabold text-white transition hover:bg-[#ff5c35] disabled:cursor-wait disabled:opacity-60">
          <Download size={15} />
          {downloading ? 'Preparing PDF...' : 'Download Invoice'}
        </button>
      </div>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Main view                                                                  */
/* -------------------------------------------------------------------------- */

export default function OrderDetailsView({
  order,
  returnRequests = [],
  onSubmitReturn,
  onCancelOrder,
  onSubmitFeedback,
  onBack,
  invoiceSettings = initialInvoiceSettings,
  returnPolicyDefaults = {},
}) {
  // Captured once per mount so eligibility checks stay stable while the view is open.
  const [now] = useState(() => Date.now())
  const [returnDraft, setReturnDraft] = useState(null)

  const financials = useMemo(
    () => getFinancials(order, invoiceSettings.tax),
    [order, invoiceSettings.tax],
  )
  const progress = useMemo(() => getProgress(order), [order])
  const deliveredDate = useMemo(() => getOrderDeliveredAt(order), [order])
  const policyItems = useMemo(
    () => (order.items || []).map((item) => ({
      item,
      returnPolicy: getProductReturnPolicyDisplay(
        item.returnPolicy,
        returnPolicyDefaults,
      ),
    })),
    [order.items, returnPolicyDefaults],
  )
  const deliveryMethod = useMemo(() => getOrderDeliverySnapshot(order), [order])

  const pricesExcludeTax = pricesExcludeTaxFor(order)
  const pricesIncludeTax = financials.gstBreakdown?.pricesIncludeTax ?? !pricesExcludeTax
  const orderDisplayId = getOrderDisplayId(order)
  const placedMoment = getOrderPlacedMoment(order)
  const history = order.statusHistory || []
  const latestStatusEvent =
    findLastEvent(history, (event) => event.status === order.status) || history.at(-1)
  const latestStatusMoment = latestStatusEvent ? getStatusMoment(latestStatusEvent) : null

  const delivered = order.status === 'Delivered'
  const showItemPolicies =
    Boolean(deliveredDate) && POLICY_VISIBLE_STATUSES.includes(order.status)
  const cancellable = CANCELLABLE_STATUSES.includes(order.status)
  const requestForItem = (item) => returnRequests.find((request) =>
    request.status !== 'Rejected' && (request.items || []).some((requested) =>
      String(requested.productId) === String(item.productId) &&
      String(requested.variantId || '') === String(item.variantId || ''),
    ),
  )
  const openReturnRequest = (requestType, item) => {
    setReturnDraft({ requestType, item })
  }
  const eligibleDraftItems = returnDraft
    ? policyItems.filter(({ item, returnPolicy }) =>
        returnPolicy.type === returnDraft.requestType &&
        isReturnPolicyEligible(deliveredDate, returnPolicy, now) &&
        !requestForItem(item),
      )
    : []

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-3">
      <header>
        <BackButton onClick={onBack}>Back to Orders</BackButton>
        <div className="mt-5 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
              Order #{orderDisplayId}
            </h1>
            <p className="mt-1.5 text-[10px] text-slate-400 sm:text-xs">
              Ordered on {placedMoment.date}
              {placedMoment.time ? ` at ${placedMoment.time}` : ''}
            </p>
          </div>
          <div className="shrink-0 text-right">
            <StatusPill status={order.status} />
            {latestStatusMoment?.date && (
              <p className="mt-2 text-[8px] font-semibold text-slate-400">
                Updated {latestStatusMoment.date}
                {latestStatusMoment.time ? ` at ${latestStatusMoment.time}` : ''}
              </p>
            )}
          </div>
        </div>
      </header>

      <OrderProgress cancelled={order.status === 'Cancelled'} progress={progress} />

      <main className="overflow-hidden rounded-[24px] border border-slate-100 bg-white px-4 shadow-[0_12px_35px_rgba(40,68,48,0.07)] sm:px-7">
        <section className="py-6">
          <SectionTitle icon={Package}>Products</SectionTitle>
          <div className="mt-4 divide-y divide-slate-100">
            {policyItems.map(({ item, returnPolicy }, index) => (
              <ProductRow
                key={`${item.productName}-${index}`}
                item={item}
                pricesExcludeTax={pricesExcludeTax}
                showPolicy={showItemPolicies}
                deliveredDate={deliveredDate}
                returnPolicy={returnPolicy}
                requestStatus={requestForItem(item)?.status || ''}
                onRequest={openReturnRequest}
                now={now}
              />
            ))}
          </div>
          {returnDraft && eligibleDraftItems.length > 0 && (
            <ReturnPanel
              order={order}
              requestType={returnDraft.requestType}
              eligibleItems={eligibleDraftItems}
              initialItem={returnDraft.item}
              onSubmitReturn={onSubmitReturn}
              onClose={() => setReturnDraft(null)}
            />
          )}
        </section>

        <section className="grid gap-8 border-t border-slate-100 py-6 md:grid-cols-2 md:gap-12">
          <DeliveryAndPayment order={order} deliveryMethod={deliveryMethod} delivered={delivered} deliveredDate={deliveredDate} />
          <OrderSummary
            financials={financials}
            deliveryMethod={deliveryMethod}
            pricesExcludeTax={pricesExcludeTax}
            pricesIncludeTax={pricesIncludeTax}
          />
        </section>

        {delivered && <FeedbackSection order={order} onSubmitFeedback={onSubmitFeedback} />}
      </main>

      <section className="overflow-hidden rounded-[24px] border border-slate-100 bg-white px-4 shadow-[0_10px_30px_rgba(40,68,48,0.06)] sm:px-7">
        <HelpActions
          order={order}
          orderDisplayId={orderDisplayId}
          cancellable={cancellable}
          onCancelOrder={onCancelOrder}
        />
        {delivered && <InvoiceSection order={order} />}
      </section>
    </div>
  )
}
