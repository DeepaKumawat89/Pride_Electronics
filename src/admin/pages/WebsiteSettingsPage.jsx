import { useEffect, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  LoaderCircle,
  RotateCcw,
  Save,
  Settings2,
  ShoppingBasket,
  Wrench,
} from 'lucide-react'
import {
  PageHeader,
  SettingsField,
  settingsInputClass,
} from '../components/ui/AdminUI'
import {
  normalizeReturnPolicyDefaults,
  RETURN_POLICY_TYPES,
} from '../../utils/productReturnPolicy'

const POLICY_FIELDS = [
  {
    type: RETURN_POLICY_TYPES.RETURN,
    label: 'Return',
    description: 'Conditions applied to all products that can be returned.',
  },
  {
    type: RETURN_POLICY_TYPES.REPLACEMENT,
    label: 'Replacement',
    description: 'Conditions applied to all replacement-only products.',
  },
  {
    type: RETURN_POLICY_TYPES.NON_RETURNABLE,
    label: 'No Return',
    description: 'Conditions applied to all products that cannot be returned or replaced.',
  },
]

export default function WebsiteSettingsPage({
  maintenanceEnabled = false,
  maintenanceLoading = false,
  maintenanceError = '',
  onUpdateMaintenance,
  minimumOrderEnabled = true,
  onUpdateMinimumOrderEnabled,
  returnPolicyDefaults = {},
  onUpdateReturnPolicyDefaults,
}) {
  const [maintenanceSaving, setMaintenanceSaving] = useState(false)
  const [maintenanceFeedback, setMaintenanceFeedback] = useState({
    tone: '',
    text: '',
  })
  const [policyForm, setPolicyForm] = useState(() =>
    normalizeReturnPolicyDefaults(returnPolicyDefaults),
  )
  const [policySaving, setPolicySaving] = useState(false)
  const [policyFeedback, setPolicyFeedback] = useState({ tone: '', text: '' })
  const [minimumOrderSaving, setMinimumOrderSaving] = useState(false)
  const [minimumOrderFeedback, setMinimumOrderFeedback] = useState({
    tone: '',
    text: '',
  })

  useEffect(() => {
    if (maintenanceError) {
      setMaintenanceFeedback({ tone: 'error', text: maintenanceError })
    }
  }, [maintenanceError])

  useEffect(() => {
    setPolicyForm(normalizeReturnPolicyDefaults(returnPolicyDefaults))
  }, [returnPolicyDefaults])

  const toggleMaintenance = async () => {
    if (maintenanceSaving || maintenanceLoading || maintenanceError) return
    const nextEnabled = !maintenanceEnabled
    setMaintenanceSaving(true)
    setMaintenanceFeedback({ tone: '', text: '' })
    try {
      await onUpdateMaintenance(nextEnabled)
      setMaintenanceFeedback({
        tone: 'success',
        text: nextEnabled
          ? 'Maintenance Mode is enabled. Customer-facing pages are now hidden.'
          : 'Maintenance Mode is disabled. The storefront is available normally.',
      })
    } catch (error) {
      setMaintenanceFeedback({
        tone: 'error',
        text: error?.message || 'Unable to update Maintenance Mode. Please try again.',
      })
    } finally {
      setMaintenanceSaving(false)
    }
  }

  const savePolicyDefaults = async () => {
    const trimmedDefaults = Object.fromEntries(
      POLICY_FIELDS.map(({ type }) => [type, {
        days: type === RETURN_POLICY_TYPES.NON_RETURNABLE
          ? 0
          : Number(policyForm[type]?.days),
        conditions: String(policyForm[type]?.conditions || '').trim(),
      }]),
    )
    const invalidField = POLICY_FIELDS.find(
      ({ type }) =>
        !trimmedDefaults[type].conditions ||
        trimmedDefaults[type].conditions.length > 2000 ||
        (type !== RETURN_POLICY_TYPES.NON_RETURNABLE && (
          !Number.isInteger(trimmedDefaults[type].days) ||
          trimmedDefaults[type].days < 1 ||
          trimmedDefaults[type].days > 365
        )),
    )
    if (invalidField) {
      setPolicyFeedback({
        tone: 'error',
        text: `${invalidField.label} requires valid conditions and an eligibility period between 1 and 365 days where applicable.`,
      })
      return
    }

    setPolicySaving(true)
    setPolicyFeedback({ tone: '', text: '' })
    try {
      const savedDefaults = await onUpdateReturnPolicyDefaults(trimmedDefaults)
      setPolicyForm(normalizeReturnPolicyDefaults(savedDefaults || trimmedDefaults))
      setPolicyFeedback({
        tone: 'success',
        text: 'Return and replacement policy conditions saved successfully.',
      })
    } catch (error) {
      setPolicyFeedback({
        tone: 'error',
        text: error?.message || 'Unable to save policy defaults. Please try again.',
      })
    } finally {
      setPolicySaving(false)
    }
  }

  const toggleMinimumOrder = async () => {
    if (minimumOrderSaving) return
    const nextEnabled = !minimumOrderEnabled
    setMinimumOrderSaving(true)
    setMinimumOrderFeedback({ tone: '', text: '' })
    try {
      await onUpdateMinimumOrderEnabled(nextEnabled)
      setMinimumOrderFeedback({
        tone: 'success',
        text: nextEnabled
          ? 'The ₹100 minimum order amount is enabled.'
          : 'The minimum order amount is disabled. Orders below ₹100 are allowed.',
      })
    } catch (error) {
      setMinimumOrderFeedback({
        tone: 'error',
        text: error?.message || 'Unable to update the minimum order amount.',
      })
    } finally {
      setMinimumOrderSaving(false)
    }
  }

  const statusLabel = maintenanceLoading
    ? 'Loading status'
    : maintenanceError
      ? 'Unavailable'
      : maintenanceEnabled
        ? 'Enabled'
        : 'Disabled'
  const statusTone = maintenanceError
    ? 'bg-red-50 text-red-700'
    : maintenanceEnabled
      ? 'bg-amber-50 text-amber-700'
      : 'bg-[#e4f1e7] text-[#397a4a]'

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Settings"
        description="Manage store availability and centralized product policy conditions."
      />

      <section className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${statusTone}`}>
              {maintenanceLoading ? <LoaderCircle className="animate-spin" size={20} /> : maintenanceError ? <AlertCircle size={20} /> : <Wrench size={20} />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-950">Maintenance Mode</h3>
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] ${statusTone}`}>
                  {statusLabel}
                </span>
              </div>
              <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500">
                When enabled, all customer-facing URLs show the branded maintenance screen. The admin panel remains available so an administrator can turn it off.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={maintenanceEnabled}
            aria-label="Toggle Maintenance Mode"
            aria-busy={maintenanceSaving}
            disabled={maintenanceSaving || maintenanceLoading || Boolean(maintenanceError)}
            onClick={toggleMaintenance}
            className={`relative inline-flex h-12 w-[94px] shrink-0 items-center rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-55 ${maintenanceEnabled ? 'bg-[#ff5c35]' : 'bg-slate-200'}`}
          >
            <span className={`grid size-9 place-items-center rounded-full bg-white text-[9px] font-extrabold shadow-md transition-transform ${maintenanceEnabled ? 'translate-x-[46px] text-[#d84220]' : 'translate-x-0 text-slate-500'}`}>
              {maintenanceSaving ? <LoaderCircle className="animate-spin" size={15} /> : maintenanceEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        <div className="border-t border-slate-100 bg-[#f8faf7] px-5 py-4 sm:px-7">
          <div className="flex items-start gap-3">
            <Settings2 size={16} className="mt-0.5 shrink-0 text-slate-400" />
            <p className="text-[10px] leading-5 text-slate-500">
              Stored in <code className="rounded bg-white px-1.5 py-1 font-mono text-[9px] text-slate-700">settings/maintenance</code> as the Boolean field <code className="rounded bg-white px-1.5 py-1 font-mono text-[9px] text-slate-700">enabled</code>.
            </p>
          </div>
        </div>
      </section>

      {maintenanceFeedback.text && (
        <FeedbackMessage feedback={maintenanceFeedback} />
      )}

      <section className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
        <div className="flex flex-col gap-6 p-5 sm:p-7 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[#e4f1e7] text-[#397a4a]">
              <ShoppingBasket size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-950">Minimum Order Amount</h3>
                <span className={`rounded-full px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] ${minimumOrderEnabled ? 'bg-[#e4f1e7] text-[#397a4a]' : 'bg-slate-100 text-slate-600'}`}>
                  {minimumOrderEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p className="mt-2 max-w-2xl text-xs leading-5 text-slate-500">
                Enforces a fixed minimum product subtotal of ₹100 after discounts, excluding GST and delivery charges.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={minimumOrderEnabled}
            aria-label="Toggle Minimum Order Amount"
            aria-busy={minimumOrderSaving}
            disabled={minimumOrderSaving}
            onClick={toggleMinimumOrder}
            className={`relative inline-flex h-12 w-[94px] shrink-0 items-center rounded-full p-1.5 transition disabled:cursor-not-allowed disabled:opacity-55 ${minimumOrderEnabled ? 'bg-[#397a4a]' : 'bg-slate-200'}`}
          >
            <span className={`grid size-9 place-items-center rounded-full bg-white text-[9px] font-extrabold shadow-md transition-transform ${minimumOrderEnabled ? 'translate-x-[46px] text-[#397a4a]' : 'translate-x-0 text-slate-500'}`}>
              {minimumOrderSaving ? <LoaderCircle className="animate-spin" size={15} /> : minimumOrderEnabled ? 'ON' : 'OFF'}
            </span>
          </button>
        </div>

        <div className="border-t border-slate-100 bg-[#f8faf7] px-5 py-4 sm:px-7">
          <div className="flex items-start gap-3">
            <Settings2 size={16} className="mt-0.5 shrink-0 text-slate-400" />
            <p className="text-[10px] leading-5 text-slate-500">
              Stored in <code className="rounded bg-white px-1.5 py-1 font-mono text-[9px] text-slate-700">settings/storefront</code> as the Boolean field <code className="rounded bg-white px-1.5 py-1 font-mono text-[9px] text-slate-700">minimumOrderEnabled</code>. Missing values default to enabled.
            </p>
          </div>
        </div>
      </section>

      {minimumOrderFeedback.text && (
        <FeedbackMessage feedback={minimumOrderFeedback} />
      )}

      <section className="rounded-[28px] border border-slate-100 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#e4f1e7] text-[#397a4a]">
              <RotateCcw size={19} />
            </span>
            <div>
              <h3 className="text-base font-extrabold text-slate-950">
                Return &amp; Replacement Policy
              </h3>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">
                Eligibility periods apply to every product of the selected type. Conditions apply
                automatically unless a product uses custom conditions. Applicable consumer rights
                remain fixed and cannot be overridden here or on a product.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={savePolicyDefaults}
            disabled={policySaving}
            className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#253329] px-5 text-[10px] font-extrabold text-white transition hover:bg-[#397a4a] disabled:cursor-wait disabled:opacity-60"
          >
            {policySaving ? <LoaderCircle className="animate-spin" size={15} /> : <Save size={15} />}
            {policySaving ? 'Saving...' : 'Save Policy Settings'}
          </button>
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          {POLICY_FIELDS.map((field) => (
            <SettingsField key={field.type} label={field.label}>
              <p className="mt-1 text-[9px] font-medium normal-case leading-4 tracking-normal text-slate-400">
                {field.description}
              </p>
              {field.type !== RETURN_POLICY_TYPES.NON_RETURNABLE && (
                <input
                  type="number"
                  min="1"
                  max="365"
                  step="1"
                  value={policyForm[field.type]?.days || ''}
                  onChange={(event) =>
                    setPolicyForm((current) => ({
                      ...current,
                      [field.type]: {
                        ...current[field.type],
                        days: event.target.value,
                      },
                    }))
                  }
                  aria-label={`${field.label} eligibility period in days`}
                  className={`${settingsInputClass} mt-3`}
                  placeholder="Eligibility period in days"
                />
              )}
              <textarea
                value={policyForm[field.type]?.conditions || ''}
                onChange={(event) =>
                  setPolicyForm((current) => ({
                    ...current,
                    [field.type]: {
                      ...current[field.type],
                      conditions: event.target.value,
                    },
                  }))
                }
                maxLength={2000}
                className={`${settingsInputClass} mt-3 h-36 resize-y py-3 leading-5`}
              />
              <span className="mt-1 block text-right text-[8px] font-semibold normal-case tracking-normal text-slate-400">
                {(policyForm[field.type]?.conditions || '').length} / 2000
              </span>
            </SettingsField>
          ))}
        </div>

        {policyFeedback.text && (
          <div className="mt-5">
            <FeedbackMessage feedback={policyFeedback} />
          </div>
        )}
      </section>
    </div>
  )
}

function FeedbackMessage({ feedback }) {
  const successful = feedback.tone === 'success'
  return (
    <div
      aria-live="polite"
      className={`flex items-start gap-3 rounded-2xl border px-4 py-3 text-xs font-semibold ${successful ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700'}`}
    >
      {successful ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
      <span>{feedback.text}</span>
    </div>
  )
}
