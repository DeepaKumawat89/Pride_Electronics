import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  CreditCard,
  Info,
} from 'lucide-react'
import { getOrderDisplayId } from '../../../utils/orderIdentifiers'
import { getCashfreePaymentOutcome } from '../../utils/cashfreeCheckout'

// ---- Constants ----
// Visual style per tone, including the result icon.
const RESULT_STYLES = {
  green: {
    surface: 'bg-[#dcebdd]',
    glow: 'bg-[#9bcaa6]/45',
    icon: 'bg-[#397a4a] text-white shadow-xl shadow-[#397a4a]/25',
    eyebrow: 'text-[#397a4a]',
    Icon: Check,
    iconSize: 31,
    iconStroke: 3,
  },
  amber: {
    surface: 'bg-amber-50',
    glow: 'bg-amber-200/45',
    icon: 'bg-amber-100 text-amber-700',
    eyebrow: 'text-amber-700',
    Icon: Info,
    iconSize: 28,
    iconStroke: 2,
  },
  blue: {
    surface: 'bg-blue-50',
    glow: 'bg-blue-200/45',
    icon: 'bg-blue-100 text-blue-700',
    eyebrow: 'text-blue-700',
    Icon: Info,
    iconSize: 28,
    iconStroke: 2,
  },
  red: {
    surface: 'bg-red-50',
    glow: 'bg-red-200/40',
    icon: 'bg-red-100 text-red-700',
    eyebrow: 'text-red-700',
    Icon: AlertCircle,
    iconSize: 28,
    iconStroke: 2,
  },
}

// Text shown for each payment result.
const RESULT_CONTENT = {
  paid: {
    eyebrow: 'Payment verified',
    heading: 'Order placed successfully',
    description: 'Your payment was successful and your order is confirmed.',
  },
  refunded: {
    eyebrow: 'Refund completed',
    heading: 'Payment refunded',
    description: 'Your refund has been completed successfully.',
  },
  partially_refunded: {
    eyebrow: 'Partial refund completed',
    heading: 'Payment partially refunded',
    description: 'The confirmed refund has been returned. The remaining paid amount stays linked to this order.',
  },
  incomplete: {
    eyebrow: 'Payment cancelled',
    heading: 'Payment not completed',
    description: "You can try again whenever you're ready.",
  },
  failed: {
    eyebrow: 'Payment failed',
    heading: 'Payment failed',
    description: 'Your payment could not be completed.',
  },
  refund_pending: {
    eyebrow: 'Refund in progress',
    heading: 'Refund processing',
    description: 'Your refund is being processed. We will update the order when it is complete.',
  },
  refund_action_required: {
    eyebrow: 'Refund needs attention',
    heading: 'Refund requires review',
    description: 'We could not complete the refund automatically. Our support team will review it.',
  },
  pending: {
    eyebrow: 'Verifying payment',
    heading: 'Payment confirmation pending',
    description: 'We are checking the payment status. Please wait before trying again.',
  },
}

// Raw gateway statuses meaning the customer left or the session ran out.
const INCOMPLETE_PAYMENT_STATES = new Set(['cancelled', 'canceled', 'user_dropped', 'expired'])
const BLUE_OUTCOMES = new Set(['pending', 'refund_pending', 'partially_refunded'])
// Outcomes that are final (or handled by support), so "Check payment status" is hidden.
const SETTLED_OUTCOMES = new Set(['paid', 'refunded', 'partially_refunded', 'refund_pending', 'refund_action_required'])

const LINK_BUTTON_CLASS = 'text-xs font-extrabold text-[#397a4a] underline underline-offset-4'

// ---- Helpers ----
// Precedence must stay in this order.
const getResultTone = (outcome, paymentIncomplete) => {
  if (outcome === 'paid' || outcome === 'refunded') return 'green'
  if (paymentIncomplete) return 'amber'
  if (BLUE_OUTCOMES.has(outcome)) return 'blue'
  return 'red'
}

// Precedence must stay in this order.
const getResultContentKey = (outcome, paymentIncomplete) => {
  if (outcome === 'paid' || outcome === 'refunded' || outcome === 'partially_refunded') return outcome
  if (paymentIncomplete) return 'incomplete'
  if (outcome === 'failed' || outcome === 'refund_pending' || outcome === 'refund_action_required') return outcome
  return 'pending'
}

// Retry is only allowed for a failed, still-pending order whose payment window is open.
const canRetryOrderPayment = (order, outcome, paymentIncomplete) => {
  if (outcome !== 'failed' || paymentIncomplete || order.status !== 'Pending') return false
  const paymentExpiry = Date.parse(order.paymentExpiresAt || '')
  return Number.isFinite(paymentExpiry) && paymentExpiry > Date.now()
}

// ---- Component ----
export default function OrderSuccessPage({
  order,
  onVerifyPayment,
  onRetryPayment,
  paymentRetrying = false,
  onContinueShopping,
  onViewOrders,
}) {
  const paymentState = String(order.paymentStatus || 'Pending')
  const paymentIncomplete = INCOMPLETE_PAYMENT_STATES.has(paymentState.trim().toLowerCase())
  const outcome = getCashfreePaymentOutcome(order)

  const tone = getResultTone(outcome, paymentIncomplete)
  const styles = RESULT_STYLES[tone]
  const content = RESULT_CONTENT[getResultContentKey(outcome, paymentIncomplete)]
  const canRetryPayment = canRetryOrderPayment(order, outcome, paymentIncomplete)
  const showVerifyPayment = !SETTLED_OUTCOMES.has(outcome)
  const orderDisplayId = getOrderDisplayId(order)
  const { Icon: ResultIcon } = styles

  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f7f8f5]">
      <div className="mx-auto max-w-[1120px] px-4 py-7 sm:px-6 sm:py-10 lg:px-10 lg:py-14">
        {/* Result card */}
        <section className={`relative isolate overflow-hidden rounded-[32px] px-5 py-8 text-center shadow-sm sm:px-8 sm:py-11 ${styles.surface}`}>
          <div className={`absolute -right-16 -top-24 -z-10 size-72 rounded-full blur-3xl ${styles.glow}`} />
          <span className={`mx-auto grid size-18 place-items-center rounded-full ${styles.icon}`}>
            <ResultIcon size={styles.iconSize} strokeWidth={styles.iconStroke} />
          </span>
          <p className={`mt-5 text-[10px] font-extrabold uppercase tracking-[0.2em] ${styles.eyebrow}`}>
            {content.eyebrow}
          </p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-[-0.045em] text-slate-950 sm:text-5xl">
            {content.heading}
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-600">
            {content.description}
          </p>
          {canRetryPayment && (
            <p className="mx-auto mt-2 max-w-xl text-xs font-semibold text-slate-500">
              You can safely select Pay Now to try again.
            </p>
          )}
          <div className="mx-auto mt-6 flex w-fit flex-wrap items-center justify-center gap-2 rounded-full bg-white/75 px-4 py-2.5 text-[10px] font-bold text-slate-600 backdrop-blur">
            <CheckCircle2 size={14} className={styles.eyebrow} /> Order {orderDisplayId}
            <span className="size-1 rounded-full bg-slate-300" /> Payment {paymentState}
          </div>
        </section>

        {/* Primary actions */}
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={onContinueShopping}
            className="flex h-12 items-center justify-center rounded-full border border-slate-200 bg-white px-6 text-xs font-extrabold text-slate-700 transition hover:border-slate-950 hover:bg-slate-950 hover:text-white"
          >
            Continue shopping
          </button>
          <button
            type="button"
            onClick={onViewOrders}
            className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#397a4a] px-6 text-xs font-extrabold text-white transition hover:bg-[#2f663d]"
          >
            View Order <ArrowRight size={15} />
          </button>
        </div>

        {/* Secondary payment actions */}
        {showVerifyPayment && (
          <div className="mt-4 text-center">
            <button type="button" onClick={onVerifyPayment} className={LINK_BUTTON_CLASS}>
              Check payment status
            </button>
          </div>
        )}
        {canRetryPayment && (
          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={onRetryPayment}
              disabled={paymentRetrying}
              className={`${LINK_BUTTON_CLASS} disabled:cursor-not-allowed disabled:opacity-50`}
            >
              Pay Now
            </button>
          </div>
        )}

        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[9px] font-semibold text-slate-400">
          <CreditCard size={12} /> Payment status is securely verified.
        </p>
      </div>
    </div>
  )
}