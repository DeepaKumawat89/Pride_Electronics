import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  ImageIcon,
  PackageCheck,
  RotateCcw,
  Truck,
} from 'lucide-react'
import SelectMenu from '../../components/ui/SelectMenu'
import {
  EmptyState,
  Modal,
  PageHeader,
  StatCard,
} from '../components/ui/AdminUI'
import { formatAdminCurrency, getInitials, statusTone } from '../utils/adminFormatters'
import { getOrderDeliverySnapshot } from '../../utils/orderDelivery'
import { getOrderDisplayId } from '../../utils/orderIdentifiers'
import { getOrderPlacedMoment, getStatusMoment } from '../../utils/orderTimestamps'
import { isBackendVerifiedPayment } from '../utils/payments'

const COPY_FEEDBACK_MS = 1800
const PRODUCT_CHIP_LIMIT = 2
const EMPTY_LIST = []

const statuses = [
  'All',
  'Confirmed',
  'Shipped',
  'Out for Delivery',
  'Delivered',
  'Cancelled',
  'Returned',
  'Refunded',
]
const statusOptions = statuses.slice(1).map((status) => ({
  value: status,
  label: status,
}))
const IN_PROGRESS_STATUSES = ['Confirmed', 'Shipped', 'Out for Delivery']
const TABLE_HEADS = [
  'Order',
  'Customer',
  'Date',
  'Products',
  'Delivery',
  'Total',
  'Status',
  'Details',
]
const PAID_PAYMENT_STATUSES = ['paid', 'successful', 'captured']
const FAILED_PAYMENT_STATUSES = ['failed', 'cancelled']

// Pending / processing / packed orders are all shown as "Confirmed" to admins.
const statusForAdmin = (status) => {
  const normalizedStatus = String(status || '').trim().toLowerCase()
  if (['pending', 'processing', 'packed', 'confirmed'].includes(normalizedStatus)) {
    return 'Confirmed'
  }
  return (
    statuses.find(
      (candidate) => candidate !== 'All' && candidate.toLowerCase() === normalizedStatus,
    ) || String(status || '').trim()
  )
}

const finiteMoney = (value) => {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

// Normalizes the different item snapshot shapes saved over time.
const itemSnapshot = (item = {}) => {
  const quantity = Math.max(1, Number(item.quantity ?? item.qty) || 1)
  const unitPrice = finiteMoney(item.unitSellingPrice ?? item.unitPrice ?? item.price)
  const gstRate = finiteMoney(item.gstRate ?? item.taxRate)
  const gst = finiteMoney(item.lineTax ?? item.gstAmount) || finiteMoney(item.unitGst) * quantity
  const itemTotal = item.lineTotal != null
    ? finiteMoney(item.lineTotal)
    : item.productTotal != null
      ? finiteMoney(item.productTotal) + gst
      : unitPrice * quantity + gst
  return { quantity, unitPrice, gstRate, gst, itemTotal }
}

const getPaymentTone = (paymentStatus) => {
  const normalized = String(paymentStatus || '').toLowerCase()
  if (PAID_PAYMENT_STATUSES.includes(normalized)) return 'text-emerald-700'
  if (FAILED_PAYMENT_STATUSES.includes(normalized)) return 'text-red-600'
  return 'text-amber-700'
}

/* ---------- Table row ---------- */

const OrderRow = memo(function OrderRow({
  order,
  adminStatus,
  displayId,
  copied,
  onCopy,
  onStatusChange,
  onView,
}) {
  const delivery = getOrderDeliverySnapshot(order)
  const placedMoment = getOrderPlacedMoment(order)

  return (
    <tr className="transition hover:bg-[#fafcf9]">
      <td className="px-5 py-4">
        <div className="flex items-center gap-2">
          <strong className="text-[10px] text-[#397a4a]">{displayId}</strong>
          <button
            type="button"
            onClick={() => onCopy(displayId)}
            className="text-slate-400 hover:text-[#397a4a]"
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
          </button>
        </div>
        <span className="mt-1 block text-[8px] font-semibold text-slate-400">
          Invoice {order.invoiceNumber || 'not issued'}
        </span>
      </td>
      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#e4f1e7] text-[8px] font-extrabold text-[#397a4a]">
            {getInitials(order.customer)}
          </span>
          <span className="min-w-0">
            <strong className="block max-w-40 truncate text-[10px] text-slate-900">
              {order.customer}
            </strong>
            <span className="block max-w-40 truncate text-[8px] text-slate-400">
              {order.email}
            </span>
          </span>
        </div>
      </td>
      <td className="px-5 py-4 text-[9px] font-semibold text-slate-500">
        {placedMoment.date}
      </td>
      <td className="px-5 py-4">
        <div className="flex max-w-56 flex-wrap gap-1">
          {order.items?.slice(0, PRODUCT_CHIP_LIMIT).map((item, index) => (
            <span
              key={`${item.productId || item.productName}-${item.variantId || ''}-${index}`}
              className="max-w-40 truncate rounded-full bg-slate-100 px-2 py-1 text-[7px] font-bold text-slate-600"
            >
              {item.productName || 'Product'}{item.variant ? ` · ${item.variant}` : ''} ×{itemSnapshot(item).quantity}
            </span>
          ))}
          {(order.items?.length || 0) > PRODUCT_CHIP_LIMIT && (
            <span className="rounded-full bg-[#e4f1e7] px-2 py-1 text-[7px] font-extrabold text-[#397a4a]">
              +{order.items.length - PRODUCT_CHIP_LIMIT} more
            </span>
          )}
          {!order.items?.length && (
            <span className="text-[9px] text-slate-400">
              {order.itemsCount || 1} product(s)
            </span>
          )}
        </div>
      </td>
      <td className="px-5 py-4">
        <strong className="block text-[9px] text-[#397a4a]">{delivery?.label || 'Not recorded'}</strong>
      </td>
      <td className="px-5 py-4 text-xs font-extrabold text-slate-900">
        {order.total}
      </td>
      <td className="px-5 py-4">
        <SelectMenu
          value={adminStatus}
          onChange={(status) => onStatusChange(order, status)}
          options={statusOptions}
          ariaLabel={`Status for order ${displayId}`}
          className="w-32"
          menuWidth={176}
          buttonClassName={`rounded-full px-3 py-2 text-[8px] font-extrabold ring-1 ring-inset ${statusTone[adminStatus] || 'bg-slate-100 text-slate-600 ring-slate-200'}`}
        />
      </td>
      <td className="px-5 py-4 text-right">
        <button
          type="button"
          onClick={() => onView(order)}
          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#17251c] px-3 text-[8px] font-extrabold text-white transition hover:bg-[#397a4a]"
        >
          <Eye size={12} /> View order
        </button>
      </td>
    </tr>
  )
})

/* ---------- Order details modal ---------- */

function InfoCard({ label, children }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm">
      <span className="text-[8px] font-extrabold uppercase tracking-wider text-slate-400">{label}</span>
      {children}
    </div>
  )
}

const ITEM_GRID_COLUMNS = 'grid grid-cols-[minmax(260px,2fr)_120px_100px_130px_140px] gap-4'

function OrderItemRow({ item }) {
  const snapshot = itemSnapshot(item)

  return (
    <article className={`${ITEM_GRID_COLUMNS} items-center px-5 py-4`}>
      <div className="flex min-w-0 items-center gap-3">
        {item.image ? (
          <img src={item.image} alt={item.productName || 'Ordered product'} className="size-14 shrink-0 rounded-xl bg-slate-50 object-cover" />
        ) : (
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-400"><ImageIcon size={18} /></span>
        )}
        <div className="min-w-0">
          <strong className="block text-[10px] leading-4 text-slate-900">{item.productName || 'Product snapshot'}</strong>
          {(item.variant || item.variantName || item.specification) && (
            <span className="mt-1 block text-[8px] text-slate-400">{item.variant || item.variantName || item.specification}</span>
          )}
        </div>
      </div>
      <div className="text-[8px] leading-4">
        <strong className="block break-all text-slate-700">{item.sku || '—'}</strong>
        <span className="text-slate-400">HSN {item.hsnCode || '—'}</span>
      </div>
      <strong className="text-[10px] text-slate-800">{snapshot.quantity}</strong>
      <div className="text-[9px]">
        <strong className="block text-slate-800">{formatAdminCurrency(snapshot.unitPrice)}</strong>
        <span className="mt-1 block text-slate-400">GST {snapshot.gstRate}% · {formatAdminCurrency(snapshot.gst)}</span>
      </div>
      <strong className="text-right text-xs text-slate-950">{formatAdminCurrency(snapshot.itemTotal)}</strong>
    </article>
  )
}

function OrderDetails({ order, onRequestCashfreeRefund }) {
  const delivery = getOrderDeliverySnapshot(order)
  const placedMoment = getOrderPlacedMoment(order)
  const items = Array.isArray(order.items) ? order.items : EMPTY_LIST
  const latestStatusEvent = (order.statusHistory || []).at(-1)
  const latestStatusMoment = latestStatusEvent ? getStatusMoment(latestStatusEvent) : null
  const unitCount = order.itemsCount || items.reduce((sum, item) => sum + itemSnapshot(item).quantity, 0)

  return (
    <div className="space-y-6 p-4 sm:p-7">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <InfoCard label="Customer">
          <strong className="mt-1 block text-xs text-slate-900">{order.customer || 'Not recorded'}</strong>
          <span className="mt-1 block break-all text-[9px] text-slate-500">{order.email || 'No email'}</span>
        </InfoCard>
        <InfoCard label="Ordered">
          <strong className="mt-1 block text-xs text-slate-900">{placedMoment.date}</strong>
          <span className="mt-1 block text-[9px] text-slate-500">{placedMoment.time || `Invoice ${order.invoiceNumber || 'not issued'}`}</span>
        </InfoCard>
        <InfoCard label="Delivery method">
          <strong className="mt-1 block text-xs text-[#397a4a]">{delivery?.label || order.deliveryMethodLabel || order.deliveryOption || 'Not recorded'}</strong>
          <span className="mt-1 block text-[9px] text-slate-500">{order.deliveryDate || 'Being scheduled'}</span>
        </InfoCard>
        <InfoCard label="Current status">
          <strong className="mt-1 block text-xs text-slate-900">{statusForAdmin(order.status)}</strong>
          <span className="mt-1 block text-[9px] text-slate-500">{latestStatusMoment?.date ? `${latestStatusMoment.date}${latestStatusMoment.time ? ` at ${latestStatusMoment.time}` : ''}` : 'Update time not recorded'}</span>
        </InfoCard>
        <InfoCard label="Payment">
          <strong className="mt-1 block text-xs text-slate-900">{order.paymentMethod || 'Not recorded'}</strong>
          <span className={`mt-1 block text-[9px] font-bold ${getPaymentTone(order.paymentStatus)}`}>{order.paymentStatus || 'Pending'}</span>
          {order.transactionId && <span className="mt-1 block break-all font-mono text-[8px] text-slate-400">{order.transactionId}</span>}
          {order.paymentException && <span className="mt-2 block text-[8px] font-bold text-red-600">{order.paymentException}</span>}
          {order.duplicateCashfreePaymentIds?.map((paymentId) => (
            <div key={paymentId} className="mt-2 border-t border-red-100 pt-2">
              <span className="block break-all font-mono text-[8px] text-red-700">Extra payment {paymentId}</span>
              <button type="button" onClick={() => onRequestCashfreeRefund?.(order.id, paymentId)} className="mt-1 text-[9px] font-extrabold text-red-700 underline">Request refund for this payment</button>
            </div>
          ))}
        </InfoCard>
      </div>

      <section className="overflow-hidden rounded-[24px] border border-slate-100 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-6">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">Ordered products</h4>
            <p className="mt-1 text-[9px] text-slate-400">{items.length} separate item{items.length === 1 ? '' : 's'} from the saved order snapshot</p>
          </div>
          <span className="rounded-full bg-[#e4f1e7] px-3 py-1.5 text-[8px] font-extrabold text-[#397a4a]">{unitCount} units</span>
        </div>
        {items.length ? (
          <div className="touch-pan-x overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="min-w-[820px]">
              <div className={`${ITEM_GRID_COLUMNS} bg-[#f3f7f2] px-5 py-3 text-[8px] font-extrabold uppercase tracking-[0.12em] text-slate-500`}>
                <span>Product</span><span>SKU / HSN</span><span>Quantity</span><span>Unit price / GST</span><span className="text-right">Item total</span>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((item, index) => (
                  <OrderItemRow
                    key={`${item.productId || item.productName || 'item'}-${item.variantId || ''}-${index}`}
                    item={item}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-6"><EmptyState title="No item snapshots recorded" text="This historical order does not contain saved item details." /></div>
        )}
      </section>
    </div>
  )
}

/* ---------- Page ---------- */

export default function OrdersPage({
  orders = EMPTY_LIST,
  onUpdateOrderStatus,
  onRequestCashfreeRefund,
  searchQuery = '',
}) {
  const [statusFilter, setStatusFilter] = useState('All')
  const [returnOrder, setReturnOrder] = useState(null)
  const [selectedOrder, setSelectedOrder] = useState(null)
  const [copiedId, setCopiedId] = useState(null)
  const copyTimerRef = useRef(null)

  useEffect(() => () => clearTimeout(copyTimerRef.current), [])

  // Admin status and display id are resolved once per order, not per use.
  const entries = useMemo(
    () =>
      orders.filter(isBackendVerifiedPayment).map((order) => ({
        order,
        adminStatus: statusForAdmin(order.status),
        displayId: getOrderDisplayId(order),
      })),
    [orders],
  )

  const statusCounts = useMemo(() => {
    const counts = {}
    entries.forEach(({ adminStatus }) => {
      counts[adminStatus] = (counts[adminStatus] || 0) + 1
    })
    return counts
  }, [entries])

  const filtered = useMemo(() => {
    const normalizedQuery = searchQuery.toLowerCase()
    return entries.filter(
      ({ order, adminStatus }) =>
        (statusFilter === 'All' || adminStatus === statusFilter) &&
        (!searchQuery ||
          `${order.id} ${order.orderNumber || ''} ${order.invoiceNumber || ''} ${order.customer} ${order.email} ${order.trackingId || ''}`
            .toLowerCase()
            .includes(normalizedQuery)),
    )
  }, [entries, searchQuery, statusFilter])

  const inProgress = IN_PROGRESS_STATUSES.reduce(
    (sum, status) => sum + (statusCounts[status] || 0),
    0,
  )
  const delivered = statusCounts.Delivered || 0

  const copy = useCallback((text) => {
    navigator.clipboard?.writeText(text)
    setCopiedId(text)
    clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => setCopiedId(null), COPY_FEEDBACK_MS)
  }, [])

  // Returns need an inventory decision first; everything else updates directly.
  const updateOrderStatus = useCallback(
    (order, status, options) => {
      if (status === 'Returned' && !options?.returnDisposition) {
        setReturnOrder(order)
        return
      }
      onUpdateOrderStatus(order.id, status, options)
    },
    [onUpdateOrderStatus],
  )

  const chooseReturnDisposition = (returnDisposition) => {
    updateOrderStatus(returnOrder, 'Returned', { returnDisposition })
    setReturnOrder(null)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fulfillment centre"
        title={`${entries.length} customer orders`}
        description="Review order details and keep every delivery moving through the fulfillment pipeline."
      />
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          icon={PackageCheck}
          label="All orders"
          value={entries.length}
          detail="Across all statuses"
        />
        <StatCard
          icon={Truck}
          label="In progress"
          value={inProgress}
          detail="Confirmed or in delivery"
          tone="amber"
        />
        <StatCard
          icon={CheckCircle2}
          label="Delivered"
          value={delivered}
          detail="Completed successfully"
          tone="green"
        />
      </section>
      <div className="flex gap-2 overflow-x-auto pb-2">
        {statuses.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => setStatusFilter(status)}
            className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[9px] font-extrabold transition ${statusFilter === status ? 'bg-[#397a4a] text-white' : 'border border-slate-200 bg-white text-slate-500'}`}
          >
            {status}
            <span
              className={`rounded-full px-1.5 py-0.5 text-[7px] ${statusFilter === status ? 'bg-white/15' : 'bg-slate-100'}`}
            >
              {status === 'All' ? entries.length : statusCounts[status] || 0}
            </span>
          </button>
        ))}
      </div>
      {!filtered.length ? (
        <EmptyState title="No matching orders" />
      ) : (
        <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-left">
              <thead className="bg-[#f3f7f2]">
                <tr>
                  {TABLE_HEADS.map((head) => (
                    <th
                      key={head}
                      className="px-5 py-4 text-[8px] font-extrabold uppercase tracking-[0.14em] text-slate-500"
                    >
                      {head}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map(({ order, adminStatus, displayId }) => (
                  <OrderRow
                    key={order.id}
                    order={order}
                    adminStatus={adminStatus}
                    displayId={displayId}
                    copied={copiedId === displayId}
                    onCopy={copy}
                    onStatusChange={updateOrderStatus}
                    onView={setSelectedOrder}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        eyebrow="Order details"
        title={selectedOrder ? getOrderDisplayId(selectedOrder) : ''}
        maxWidth="h-[100dvh] max-w-6xl sm:h-[94dvh] sm:w-[calc(100vw-2.5rem)]"
        scrollBody
      >
        {selectedOrder && (
          <OrderDetails
            order={selectedOrder}
            onRequestCashfreeRefund={onRequestCashfreeRefund}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(returnOrder)}
        onClose={() => setReturnOrder(null)}
        eyebrow="Return inventory decision"
        title={returnOrder ? `Return ${returnOrder.id}` : ''}
        maxWidth="max-w-lg"
      >
        {returnOrder && (
          <div className="space-y-4 p-5 sm:p-7">
            <p className="text-xs leading-6 text-slate-500">
              Choose whether the accepted return should go back into sellable stock or be recorded as damaged.
            </p>
            <button
              type="button"
              onClick={() => chooseReturnDisposition('restock')}
              className="flex w-full items-center gap-3 rounded-[20px] bg-[#e4f1e7] p-4 text-left text-[#397a4a] transition hover:bg-[#d5e9d9]"
            >
              <span className="grid size-10 place-items-center rounded-2xl bg-white"><RotateCcw size={17} /></span>
              <span><strong className="block text-xs">Restock returned items</strong><span className="mt-1 block text-[9px] text-slate-500">Add the returned quantity back to available inventory.</span></span>
            </button>
            <button
              type="button"
              onClick={() => chooseReturnDisposition('damaged')}
              className="flex w-full items-center gap-3 rounded-[20px] bg-red-50 p-4 text-left text-red-600 transition hover:bg-red-100"
            >
              <span className="grid size-10 place-items-center rounded-2xl bg-white"><PackageCheck size={17} /></span>
              <span><strong className="block text-xs">Damaged / Don&apos;t restock</strong><span className="mt-1 block text-[9px] text-slate-500">Record the return without adding it to sellable inventory.</span></span>
            </button>
          </div>
        )}
      </Modal>
    </div>
  )
}
