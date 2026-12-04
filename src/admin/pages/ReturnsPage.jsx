import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Eye,
  Image,
  PackageCheck,
  RotateCcw,
  Truck,
  XCircle,
} from 'lucide-react'
import { EmptyState, Modal, PageHeader, StatCard } from '../components/ui/AdminUI'

const filters = ['All', 'Requested', 'In Progress', 'Completed', 'Rejected']

const statusTone = (status) => {
  if (status === 'Completed') return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
  if (status === 'Rejected') return 'bg-red-50 text-red-700 ring-red-200'
  if (status === 'Requested') return 'bg-amber-50 text-amber-700 ring-amber-200'
  return 'bg-violet-50 text-violet-700 ring-violet-200'
}

const matchesFilter = (request, filter) =>
  filter === 'All' ||
  request.status === filter ||
  (filter === 'In Progress' &&
    !['Requested', 'Completed', 'Rejected'].includes(request.status))

const formatDate = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value || 'Not available'
    : date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
}

export default function ReturnsPage({
  returns = [],
  searchQuery = '',
  onUpdateReturn,
  pickupSettings,
}) {
  const [filter, setFilter] = useState('All')
  const [selectedId, setSelectedId] = useState(null)
  const [remarks, setRemarks] = useState('')
  const [pickupReference, setPickupReference] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const selectedReturn = returns.find((request) => request.id === selectedId)

  useEffect(() => {
    if (!selectedReturn) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [selectedReturn])

  const filtered = useMemo(
    () =>
      returns.filter(
        (request) =>
          matchesFilter(request, filter) &&
          (!searchQuery ||
            `${request.id} ${request.orderId} ${request.customer} ${request.email} ${request.reason}`
              .toLowerCase()
              .includes(searchQuery.toLowerCase())),
      ),
    [returns, filter, searchQuery],
  )
  const count = (status) =>
    returns.filter((request) => matchesFilter(request, status)).length
  const update = async (action, options = {}) => {
    setActionBusy(true)
    setActionError('')
    try {
      await onUpdateReturn(selectedReturn.id, action, {
        ...options,
        remarks,
        pickupReference,
      })
      setRemarks('')
    } catch (error) {
      setActionError(error.message || 'Unable to update this request.')
    } finally {
      setActionBusy(false)
    }
  }
  const closeReview = () => {
    setSelectedId(null)
    setRemarks('')
    setPickupReference('')
    setActionError('')
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Reverse logistics"
        title={`${returns.length} return requests`}
        description="Review customer evidence, coordinate pickup and inspection, and complete refunds or replacements."
      />
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={RotateCcw} label="Requested" value={count('Requested')} detail="Awaiting admin review" tone="amber" />
        <StatCard icon={Truck} label="In progress" value={count('In Progress')} detail="Pickup or inspection" tone="violet" />
        <StatCard icon={CheckCircle2} label="Completed" value={count('Completed')} detail="Resolved requests" />
        <StatCard icon={XCircle} label="Rejected" value={count('Rejected')} detail="Declined requests" tone="orange" />
      </section>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {filters.map((status) => (
          <button key={status} type="button" onClick={() => setFilter(status)} className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[9px] font-extrabold transition ${filter === status ? 'bg-[#397a4a] text-white' : 'border border-slate-200 bg-white text-slate-500'}`}>{status}<span className={`rounded-full px-1.5 py-0.5 text-[7px] ${filter === status ? 'bg-white/15' : 'bg-slate-100'}`}>{count(status)}</span></button>
        ))}
      </div>
      {!filtered.length ? (
        <EmptyState title="No matching return requests" />
      ) : (
        <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] border-collapse text-left">
              <thead className="bg-[#f3f7f2]"><tr>{['Return ID', 'Order ID', 'Customer', 'Reason', 'Requested', 'Status', 'Resolution', 'Action'].map((head) => <th key={head} className={`px-5 py-4 text-[8px] font-extrabold uppercase tracking-[0.14em] text-slate-500 ${head === 'Action' ? 'text-right' : ''}`}>{head}</th>)}</tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((request) => (
                  <tr key={request.id} className="transition hover:bg-[#fafcf9]">
                    <td className="px-5 py-4 font-mono text-[9px] font-bold text-[#397a4a]">{request.id}</td>
                    <td className="px-5 py-4 text-[9px] font-extrabold text-slate-700">{request.orderId}</td>
                    <td className="px-5 py-4"><strong className="block text-[10px] text-slate-800">{request.customer}</strong><span className="mt-1 block text-[8px] text-slate-400">{request.email}</span></td>
                    <td className="px-5 py-4"><span className="block max-w-48 truncate text-[9px] font-semibold text-slate-500">{request.reason}</span></td>
                    <td className="px-5 py-4 text-[9px] font-semibold text-slate-500">{formatDate(request.requestedAt)}</td>
                    <td className="px-5 py-4"><span className={`inline-flex rounded-full px-2.5 py-1.5 text-[8px] font-extrabold ring-1 ring-inset ${statusTone(request.status)}`}>{request.status}</span></td>
                    <td className="px-5 py-4 text-[9px] font-semibold text-slate-500">{request.resolution || 'Not decided'}</td>
                    <td className="px-5 py-4 text-right"><button type="button" onClick={() => setSelectedId(request.id)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#17251c] px-3 text-[8px] font-extrabold text-white transition hover:bg-[#397a4a]"><Eye size={12} /> Review</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selectedReturn)}
        onClose={closeReview}
        eyebrow="Return review"
        title={selectedReturn?.id || ''}
        maxWidth="h-[100dvh] max-w-6xl sm:h-[94dvh] sm:w-[calc(100vw-2.5rem)]"
        scrollBody
        footer={selectedReturn ? (
          <div className="space-y-3">
            {actionError && <p className="rounded-2xl bg-red-50 p-3 text-[10px] font-semibold text-red-600">{actionError}</p>}
            <div className="flex flex-wrap gap-2">
              <ReturnActions request={selectedReturn} onUpdate={update} pickupEnabled={pickupSettings?.enabled !== false} disabled={actionBusy} />
            </div>
          </div>
        ) : null}
      >
        {selectedReturn && (
          <div className="space-y-5 p-4 sm:p-7">
            <div className="grid gap-4 border-b border-slate-200 pb-5 sm:grid-cols-2 lg:grid-cols-4">
              <Detail label="Order ID" value={selectedReturn.orderId} />
              <Detail label="Customer" value={selectedReturn.customer} />
              <Detail label="Request type" value={selectedReturn.requestType === 'replacement' ? 'Replacement' : 'Return'} />
              <Detail label="Refundable amount" value={`₹${Number(selectedReturn.amount || 0).toFixed(2)}`} />
              <Detail label="Status" value={selectedReturn.status} />
              <Detail label="Return reason" value={selectedReturn.reason} />
              <Detail label="Customer description" value={selectedReturn.description} />
              <Detail label="Inspection" value={selectedReturn.inspectionResult || 'Pending'} />
              <Detail label="Resolution" value={selectedReturn.resolution || 'Not decided'} />
              <Detail label="Refund status" value={selectedReturn.refundStatus} />
              <Detail
                label="Pickup service"
                value={
                  pickupSettings?.enabled
                    ? `${pickupSettings.processingHours}h · ${pickupSettings.address}`
                    : 'Disabled in shipping settings'
                }
              />
            </div>
            <section>
              <h4 className="text-xs font-extrabold text-slate-900">Selected products</h4>
              <div className="mt-3 space-y-2">
                {(selectedReturn.items || []).map((item, index) => (
                  <div key={`${item.productId}-${item.variantId || ''}-${index}`} className="rounded-2xl border border-slate-100 bg-slate-50 p-3">
                    <strong className="text-[10px] text-slate-800">{item.name || item.productName || 'Product'}</strong>
                    <p className="mt-1 text-[9px] text-slate-500">Quantity: {item.requestedQuantity || item.qty || 1}{item.variantName ? ` · ${item.variantName}` : ''}</p>
                  </div>
                ))}
              </div>
            </section>
            <section>
              <h4 className="flex items-center gap-2 text-xs font-extrabold text-slate-900"><Image size={15} className="text-[#397a4a]" /> Customer images</h4>
              {selectedReturn.images?.length ? (
                <div className="mt-3 flex flex-wrap gap-3">{selectedReturn.images.map((image, index) => <a key={`${image.name}-${index}`} href={image.url} target="_blank" rel="noreferrer"><img src={image.url} alt={image.name || `Return evidence ${index + 1}`} className="size-24 rounded-2xl border border-slate-200 object-cover" /></a>)}</div>
              ) : <p className="mt-3 text-[10px] text-slate-400">No customer images were attached.</p>}
            </section>
            <section className="border-t border-slate-100 pt-5">
              <h4 className="text-xs font-extrabold text-slate-900">Return progress</h4>
              <div className="mt-3 divide-y divide-slate-100">{selectedReturn.history?.map((event, index) => <div key={`${event.timestamp}-${index}`} className="flex items-start justify-between gap-4 py-3"><div><strong className="text-[10px] text-slate-700">{event.status}</strong><p className="mt-1 text-[8px] text-slate-400">{event.note}</p></div><span className="shrink-0 text-[8px] text-slate-400">{formatDate(event.timestamp)}</span></div>)}</div>
            </section>
            {!['Completed', 'Rejected', 'Refund Processing'].includes(selectedReturn.status) && (
              <section className="space-y-3 border-t border-slate-100 pt-5">
                <label className="block text-[9px] font-extrabold uppercase tracking-wider text-slate-500">Admin remarks</label>
                <textarea value={remarks} onChange={(event) => setRemarks(event.target.value)} rows={3} maxLength={1000} placeholder="Record the review, rejection, or inspection remarks" className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-[10px] outline-none focus:border-[#397a4a]" />
                {selectedReturn.status === 'Approved' && (
                  <input value={pickupReference} onChange={(event) => setPickupReference(event.target.value)} maxLength={200} placeholder="Pickup reference (optional)" className="h-11 w-full rounded-full border border-slate-200 px-4 text-[10px] outline-none focus:border-[#397a4a]" />
                )}
              </section>
            )}
          </div>
        )}
      </Modal>
    </div>
  )
}

function ReturnActions({ request, onUpdate, pickupEnabled, disabled }) {
  const button = 'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-full px-4 text-[9px] font-extrabold transition'
  if (request.status === 'Requested') return <><button disabled={disabled} type="button" onClick={() => onUpdate('approve')} className={`${button} bg-[#397a4a] text-white hover:bg-[#2f663d] disabled:opacity-40`}><CheckCircle2 size={14} /> Approve</button><button disabled={disabled} type="button" onClick={() => onUpdate('reject')} className={`${button} bg-red-50 text-red-600 hover:bg-red-100 disabled:opacity-40`}><XCircle size={14} /> Reject</button></>
  if (request.status === 'Approved') return <button type="button" disabled={disabled || !pickupEnabled} onClick={() => onUpdate('schedule_pickup')} className={`${button} bg-[#17251c] text-white disabled:cursor-not-allowed disabled:opacity-40`}><Truck size={14} /> {pickupEnabled ? 'Schedule pickup' : 'Pickup disabled'}</button>
  if (request.status === 'Pickup Scheduled') return <button disabled={disabled} type="button" onClick={() => onUpdate('receive_product')} className={`${button} bg-[#397a4a] text-white disabled:opacity-40`}><PackageCheck size={14} /> Product received</button>
  if (request.status === 'Product Received') return <><button disabled={disabled} type="button" onClick={() => onUpdate('inspect', { inspectionResult: 'Sellable' })} className={`${button} bg-[#397a4a] text-white disabled:opacity-40`}><CheckCircle2 size={14} /> Pass inspection</button><button disabled={disabled} type="button" onClick={() => onUpdate('inspect', { inspectionResult: 'Damaged' })} className={`${button} bg-red-50 text-red-600 disabled:opacity-40`}><XCircle size={14} /> Mark damaged</button></>
  if (request.status === 'Inspected' && request.requestType === 'replacement') return <button disabled={disabled} type="button" onClick={() => onUpdate('create_replacement')} className={`${button} bg-[#397a4a] text-white disabled:opacity-40`}><PackageCheck size={14} /> Create replacement</button>
  if (['Inspected', 'Refund Requested', 'Refund Processing', 'Refund Action Required'].includes(request.status) && request.requestType !== 'replacement') return <button disabled={disabled} type="button" onClick={() => onUpdate('approve_refund')} className={`${button} bg-[#17251c] text-white disabled:opacity-40`}><RotateCcw size={14} /> {['Refund Processing', 'Refund Action Required'].includes(request.status) ? 'Check / retry verified refund' : 'Approve & issue refund'}</button>
  if (request.status === 'Replacement Processing') return <button disabled={disabled} type="button" onClick={() => onUpdate('complete_replacement')} className={`${button} bg-[#397a4a] text-white disabled:opacity-40`}><CheckCircle2 size={14} /> Complete replacement</button>
  return <p className="text-[10px] font-bold text-slate-400">No further action is required.</p>
}

function Detail({ label, value }) {
  return <div><p className="text-[8px] font-extrabold uppercase tracking-wider text-slate-400">{label}</p><strong className="mt-1.5 block break-words text-[10px] text-slate-800">{value || 'Not available'}</strong></div>
}
