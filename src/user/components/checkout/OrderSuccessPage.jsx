import { ArrowRight, Check, CheckCircle2, CreditCard } from 'lucide-react'
import { getOrderDisplayId } from '../../../utils/orderIdentifiers'
import { getCashfreePaymentOutcome } from '../../utils/cashfreeCheckout'

export default function OrderSuccessPage({
  order,
  onVerifyPayment,
  onRetryPayment,
  paymentRetrying = false,
  onContinueShopping,
  onViewOrders,
}) {
  const paymentState = String(order.paymentStatus || 'Pending')
  const outcome = getCashfreePaymentOutcome(order)
  const paymentConfirmed = outcome === 'paid'
  const refundComplete = outcome === 'refunded'
  const partiallyRefunded = outcome === 'partially_refunded'
  const paymentFailed = outcome === 'failed'
  const paymentMessage = {
    paid: 'Cashfree confirmed your payment and your order is confirmed.',
    refunded: 'Cashfree confirmed that your payment has been refunded.',
    partially_refunded: 'Cashfree confirmed a partial refund. The remaining paid amount is still associated with this order.',
    failed: 'Cashfree reports that this payment did not complete. Check the status before starting another payment.',
    pending: 'We could not confirm the payment yet. Your order is not confirmed. Check the payment status again shortly.',
    refund_pending: 'Payment was received, but this order is not being fulfilled. Its refund is being reconciled.',
    refund_action_required: 'Payment was received, but this order is not being fulfilled. Our team needs to review the refund.',
  }[outcome]
  const paymentExpiry = Date.parse(order.paymentExpiresAt || '')
  const canRetryPayment = paymentFailed && order.status === 'Pending' &&
    Number.isFinite(paymentExpiry) && paymentExpiry > Date.now()
  const orderDisplayId = getOrderDisplayId(order)
  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f7f8f5]">
      <div className="mx-auto max-w-[1120px] px-4 py-7 sm:px-6 sm:py-10 lg:px-10 lg:py-14">
        <section className="relative isolate overflow-hidden rounded-[32px] bg-[#dcebdd] px-5 py-8 text-center shadow-sm sm:px-8 sm:py-11">
          <div className="absolute -right-16 -top-24 -z-10 size-72 rounded-full bg-[#9bcaa6]/45 blur-3xl" />
          <div className="absolute inset-x-0 bottom-0 -z-10 h-28 bg-gradient-to-t from-[#aacfb3]/45 to-transparent" />
          <span className={`mx-auto grid size-18 place-items-center rounded-full ${paymentFailed ? 'bg-amber-100 text-amber-700' : paymentConfirmed || refundComplete ? 'bg-[#397a4a] text-white shadow-xl shadow-[#397a4a]/25' : 'bg-amber-100 text-amber-700'}`}>{paymentConfirmed || refundComplete ? <Check size={31} strokeWidth={3} /> : <CreditCard size={28} />}</span>
          <p className="mt-5 text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#397a4a]">{paymentConfirmed ? 'Payment Successful' : refundComplete ? 'Refund Completed' : paymentFailed ? `Payment ${paymentState}` : `Payment status: ${paymentState}`}</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-[-0.045em] text-slate-950 sm:text-5xl">{paymentConfirmed ? 'Order Placed Successfully' : refundComplete ? 'Payment Refunded' : partiallyRefunded ? 'Payment Partially Refunded' : paymentFailed ? 'Payment Needs Attention' : outcome === 'refund_pending' ? 'Refund Processing' : outcome === 'refund_action_required' ? 'Refund Needs Review' : 'Payment Confirmation Pending'}</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-6 text-slate-600">{paymentMessage}</p>
          <div className="mx-auto mt-6 flex w-fit flex-wrap items-center justify-center gap-2 rounded-full bg-white/75 px-4 py-2.5 text-[10px] font-bold text-slate-600 backdrop-blur"><CheckCircle2 size={14} className="text-[#397a4a]" /> Order {orderDisplayId}<span className="size-1 rounded-full bg-slate-300" />Payment {paymentState}</div>
        </section>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-center">
          <button type="button" onClick={onContinueShopping} className="flex h-12 items-center justify-center rounded-full border border-slate-200 bg-white px-6 text-xs font-extrabold text-slate-700 transition hover:border-slate-950 hover:bg-slate-950 hover:text-white">Continue shopping</button>
          <button type="button" onClick={onViewOrders} className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#397a4a] px-6 text-xs font-extrabold text-white transition hover:bg-[#2f663d]">View Order <ArrowRight size={15} /></button>
        </div>
        {!paymentConfirmed && !refundComplete && !partiallyRefunded && !['refund_pending', 'refund_action_required'].includes(outcome) && (
          <div className="mt-4 text-center">
            <button type="button" onClick={onVerifyPayment} className="text-xs font-extrabold text-[#397a4a] underline underline-offset-4">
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
              className="text-xs font-extrabold text-[#397a4a] underline underline-offset-4 disabled:opacity-50"
            >
              {paymentRetrying ? 'Verifying previous attempt…' : 'Retry payment'}
            </button>
          </div>
        )}
        <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-[9px] font-semibold text-slate-400"><CreditCard size={12} /> {paymentConfirmed || refundComplete ? 'Payment status verified by Cashfree' : 'Payment state is updated from server verification and Cashfree webhooks'}</p>
      </div>
    </div>
  )
}
