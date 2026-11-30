import { useMemo, useState } from 'react'
import {
  CheckCircle2,
  RotateCcw,
} from 'lucide-react'
import { EmptyState, PageHeader, StatCard } from '../components/ui/AdminUI'
import { createPaymentRecords } from '../utils/payments'

const paymentTone = {
  Successful: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  Failed: 'bg-red-50 text-red-700 ring-red-200',
  Cancelled: 'bg-slate-100 text-slate-600 ring-slate-200',
  Pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  Refunded: 'bg-violet-50 text-violet-700 ring-violet-200',
  'Refund Pending': 'bg-amber-50 text-amber-700 ring-amber-200',
  'Refund Action Required': 'bg-red-50 text-red-700 ring-red-200',
  'Partially Refunded': 'bg-sky-50 text-sky-700 ring-sky-200',
}

const formatDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value || 'Not available'
    : date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
}

export default function PaymentsPage({
  orders = [],
  refunds = [],
  searchQuery = '',
  onAuditRefundInventory,
}) {
  const [audit, setAudit] = useState(null)
  const [auditError, setAuditError] = useState('')
  const [auditing, setAuditing] = useState(false)
  const payments = useMemo(
    () => createPaymentRecords(orders, refunds),
    [orders, refunds],
  )
  const filtered = payments.filter(
    (payment) =>
      !searchQuery ||
        `${payment.transactionId} ${payment.orderId} ${payment.customer} ${payment.email} ${payment.method}`
          .toLowerCase()
          .includes(searchQuery.toLowerCase()),
  )
  const count = (status) =>
    payments.filter((payment) => payment.status === status).length

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Finance operations"
        title={`${payments.length} payment records`}
        description="Review every payment and refund with its originating order."
      />

      <section className="rounded-2xl border border-slate-100 bg-white p-4 text-[9px] text-slate-500">
        <button
          type="button"
          disabled={auditing}
          onClick={async () => {
            setAuditing(true)
            setAuditError('')
            try {
              setAudit(await onAuditRefundInventory?.())
            } catch (error) {
              setAuditError(error.message || 'Unable to audit refunded inventory.')
            } finally {
              setAuditing(false)
            }
          }}
          className="rounded-full bg-slate-900 px-4 py-2 font-extrabold text-white disabled:opacity-50"
        >
          {auditing ? 'Auditing…' : 'Audit refunded inventory'}
        </button>
        {audit && <span className="ml-3">Read-only audit checked {audit.checked} refunds and found {audit.issueCount} issue(s).</span>}
        {auditError && <span className="ml-3 font-bold text-red-600">{auditError}</span>}
        {audit?.issues?.length > 0 && (
          <div className="mt-3 space-y-1 font-mono text-red-700">
            {audit.issues.map((issue) => <div key={`${issue.refundId}-${issue.issue}`}>{issue.orderId || 'Missing order'} · {issue.issue}</div>)}
          </div>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3">
        <StatCard icon={CheckCircle2} label="Successful" value={count('Successful')} detail="Verified payments" />
        <StatCard icon={RotateCcw} label="Refunded" value={count('Refunded')} detail="Linked refund records" tone="violet" />
      </section>

      {!filtered.length ? (
        <EmptyState title="No matching payments" />
      ) : (
        <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] border-collapse text-left">
              <thead className="bg-[#f3f7f2]">
                <tr>
                  {['Transaction ID', 'Order ID', 'Customer', 'Amount', 'Method', 'Status', 'Refunds', 'Date'].map((head) => (
                    <th key={head} className="px-5 py-4 text-[8px] font-extrabold uppercase tracking-[0.14em] text-slate-500">{head}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((payment) => (
                  <tr key={payment.rowId} className="transition hover:bg-[#fafcf9]">
                    <td className="px-5 py-4 font-mono text-[9px] font-bold text-[#397a4a]">{payment.transactionId || 'Not verified'}</td>
                    <td className="px-5 py-4 text-[9px] font-extrabold text-slate-700">{payment.orderId}</td>
                    <td className="px-5 py-4"><strong className="block text-[10px] text-slate-800">{payment.customer}</strong><span className="mt-1 block text-[8px] text-slate-400">{payment.email}</span></td>
                    <td className="px-5 py-4 text-xs font-extrabold text-slate-900">{payment.amount}</td>
                    <td className="px-5 py-4 text-[9px] font-semibold text-slate-500">{payment.method}</td>
                    <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1.5 text-[8px] font-extrabold ring-1 ring-inset ${paymentTone[payment.status]}`}>{payment.status}</span></td>
                    <td className="px-5 py-4">
                      {payment.refunds.length ? payment.refunds.map((refund, index) => (
                        <div key={refund.id || `${refund.providerRefundId || refund.refundId || 'refund'}-${index}`} className="mb-2 text-[8px] leading-4 text-slate-500 last:mb-0">
                          <strong className="block break-all font-mono text-slate-700">Cashfree: {refund.providerRefundId || refund.cf_refund_id || 'Pending'}</strong>
                          {refund.refundId && <span className="block break-all font-mono">Merchant: {refund.refundId}</span>}
                          <span>{refund.status || refund.providerStatus || 'Pending'} · {formatAdminRefundAmount(refund)}</span>
                          <span className="block">{formatDate(refund.refundProcessedAt || refund.processed_at || refund.updatedAt || refund.createdAt)}</span>
                          {refund.refundArn && <span className="block break-all font-mono">ARN {refund.refundArn}</span>}
                        </div>
                      )) : <span className="text-[8px] text-slate-400">None</span>}
                    </td>
                    <td className="px-5 py-4 text-[9px] font-semibold text-slate-500">{formatDate(payment.date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

    </div>
  )
}

function formatAdminRefundAmount(refund) {
  const amount = Number.isSafeInteger(Number(refund.refundAmountPaise ?? refund.amountPaise))
    ? Number(refund.refundAmountPaise ?? refund.amountPaise) / 100
    : Number(refund.amount || 0)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}
