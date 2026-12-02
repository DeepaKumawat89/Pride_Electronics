import { useEffect, useState } from 'react'
import { Image, Megaphone, Package, Pencil, Save, Sparkles, X, Zap } from 'lucide-react'
import {
  PageHeader,
  SettingsField,
  SettingsSection,
  settingsInputClass,
} from '../components/ui/AdminUI'
import { cloneSettings } from '../utils/adminFormatters'

const textareaClass = `${settingsInputClass} h-24 resize-none py-3`

function Toggle({ checked, onChange, label = 'Enabled' }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[10px] font-bold text-slate-600">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-4 accent-[#397a4a]" />
      {label}
    </label>
  )
}

export default function OffersPage({ settings, products = [], onUpdate }) {
  const [form, setForm] = useState(() => cloneSettings(settings))
  const [isEditing, setIsEditing] = useState(false)

  useEffect(() => {
    if (!isEditing) setForm(cloneSettings(settings))
  }, [isEditing, settings])

  const updateSection = (section, patch) =>
    setForm((current) => ({
      ...current,
      [section]: { ...current[section], ...patch },
    }))

  const save = () => {
    onUpdate(cloneSettings(form))
    setIsEditing(false)
  }

  const cancel = () => {
    setForm(cloneSettings(settings))
    setIsEditing(false)
  }

  const productOptions = products.filter((product) => product.enabled !== false)

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Merchandising"
        title="Offers & banners"
        description="Manage storefront banners, featured products, flash sales, deals, and category promotions without editing code."
        actions={isEditing ? <div className="flex items-center gap-2"><button type="button" onClick={cancel} className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-5 py-3 text-xs font-extrabold text-slate-600 transition hover:bg-slate-50"><X size={15} /> Cancel</button><button type="button" onClick={save} className="inline-flex items-center gap-2 rounded-full bg-[#253329] px-5 py-3 text-xs font-extrabold text-white transition hover:bg-[#ff5c35]"><Save size={15} /> Save Changes</button></div> : <button type="button" onClick={() => setIsEditing(true)} className="inline-flex items-center gap-2 rounded-full bg-[#253329] px-5 py-3 text-xs font-extrabold text-white transition hover:bg-[#397a4a]"><Pencil size={15} /> Edit Details</button>}
      />

      <fieldset disabled={!isEditing} className="space-y-6">
        <div className="grid gap-5 xl:grid-cols-2">
        <SettingsSection icon={Image} title="Home banner" description="Primary storefront hero content and image.">
          <div className="mb-4"><Toggle checked={form.homeBanner.enabled} onChange={(enabled) => updateSection('homeBanner', { enabled })} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingsField label="Eyebrow"><input className={settingsInputClass} value={form.homeBanner.eyebrow} onChange={(e) => updateSection('homeBanner', { eyebrow: e.target.value })} /></SettingsField>
            <SettingsField label="Title"><input className={settingsInputClass} value={form.homeBanner.title} onChange={(e) => updateSection('homeBanner', { title: e.target.value })} /></SettingsField>
            <SettingsField label="Accent text"><input className={settingsInputClass} value={form.homeBanner.accent} onChange={(e) => updateSection('homeBanner', { accent: e.target.value })} /></SettingsField>
            <SettingsField label="Primary action"><input className={settingsInputClass} value={form.homeBanner.primaryAction} onChange={(e) => updateSection('homeBanner', { primaryAction: e.target.value })} /></SettingsField>
            <SettingsField label="Secondary action"><input className={settingsInputClass} value={form.homeBanner.secondaryAction} onChange={(e) => updateSection('homeBanner', { secondaryAction: e.target.value })} /></SettingsField>
            <SettingsField label="Product label"><input className={settingsInputClass} value={form.homeBanner.productLabel} onChange={(e) => updateSection('homeBanner', { productLabel: e.target.value })} /></SettingsField>
            <SettingsField label="Product name"><input className={settingsInputClass} value={form.homeBanner.productName} onChange={(e) => updateSection('homeBanner', { productName: e.target.value })} /></SettingsField>
            <SettingsField label="Product price"><input className={settingsInputClass} value={form.homeBanner.productPrice} onChange={(e) => updateSection('homeBanner', { productPrice: e.target.value })} /></SettingsField>
            <SettingsField label="Discount label"><input className={settingsInputClass} value={form.homeBanner.discountLabel} onChange={(e) => updateSection('homeBanner', { discountLabel: e.target.value })} /></SettingsField>
            <div className="sm:col-span-2"><SettingsField label="Description"><textarea className={textareaClass} value={form.homeBanner.description} onChange={(e) => updateSection('homeBanner', { description: e.target.value })} /></SettingsField></div>
            <div className="sm:col-span-2"><SettingsField label="Image URL"><input className={settingsInputClass} value={form.homeBanner.image} onChange={(e) => updateSection('homeBanner', { image: e.target.value })} /></SettingsField></div>
          </div>
        </SettingsSection>

        <SettingsSection icon={Megaphone} title="Promotional banner" description="Membership or campaign message below the catalog.">
          <div className="mb-4"><Toggle checked={form.promotionalBanner.enabled} onChange={(enabled) => updateSection('promotionalBanner', { enabled })} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <SettingsField label="Eyebrow"><input className={settingsInputClass} value={form.promotionalBanner.eyebrow} onChange={(e) => updateSection('promotionalBanner', { eyebrow: e.target.value })} /></SettingsField>
            <SettingsField label="Action label"><input className={settingsInputClass} value={form.promotionalBanner.actionLabel} onChange={(e) => updateSection('promotionalBanner', { actionLabel: e.target.value })} /></SettingsField>
            <div className="sm:col-span-2"><SettingsField label="Title"><input className={settingsInputClass} value={form.promotionalBanner.title} onChange={(e) => updateSection('promotionalBanner', { title: e.target.value })} /></SettingsField></div>
            <div className="sm:col-span-2"><SettingsField label="Description"><textarea className={textareaClass} value={form.promotionalBanner.description} onChange={(e) => updateSection('promotionalBanner', { description: e.target.value })} /></SettingsField></div>
          </div>
        </SettingsSection>

        <SettingsSection icon={Package} title="Featured products" description="Select the products promoted by the recommended catalog order.">
          <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
            {productOptions.map((product) => {
              const selected = form.featuredProductIds.some((id) => String(id) === String(product.id))
              return <label key={product.id} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3 ${selected ? 'border-[#75916f] bg-[#f4f8f4]' : 'border-slate-100 bg-[#fafbfa]'}`}><input type="checkbox" checked={selected} onChange={() => setForm((current) => ({ ...current, featuredProductIds: selected ? current.featuredProductIds.filter((id) => String(id) !== String(product.id)) : [...current.featuredProductIds, product.id] }))} className="size-4 accent-[#397a4a]" /><img src={product.image} alt="" className="size-10 rounded-xl object-cover" /><span className="min-w-0"><strong className="block truncate text-[10px] text-slate-800">{product.name}</strong><span className="text-[8px] text-slate-400">{product.category}</span></span></label>
            })}
          </div>
        </SettingsSection>

        <SettingsSection icon={Zap} title="Flash sale & deal" description="Configure the two promotional catalog panels.">
          {['flashSale', 'deal'].map((section) => (
            <div key={section} className="border-b border-slate-100 py-4 first:pt-0 last:border-0 last:pb-0">
              <div className="flex items-center justify-between"><strong className="text-xs text-slate-800">{section === 'flashSale' ? 'Flash sale' : 'Deal'}</strong><Toggle checked={form[section].enabled} onChange={(enabled) => updateSection(section, { enabled })} /></div>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <SettingsField label="Title"><input className={settingsInputClass} value={form[section].title} onChange={(e) => updateSection(section, { title: e.target.value })} /></SettingsField>
                <SettingsField label="Product"><select className={settingsInputClass} value={form[section].productId} onChange={(e) => updateSection(section, { productId: e.target.value })}>{productOptions.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></SettingsField>
                <SettingsField label="Eyebrow"><input className={settingsInputClass} value={form[section].eyebrow} onChange={(e) => updateSection(section, { eyebrow: e.target.value })} /></SettingsField>
                <SettingsField label="Action label"><input className={settingsInputClass} value={form[section].actionLabel} onChange={(e) => updateSection(section, { actionLabel: e.target.value })} /></SettingsField>
                <div className="sm:col-span-2"><SettingsField label="Description"><textarea className={textareaClass} value={form[section].description} onChange={(e) => updateSection(section, { description: e.target.value })} /></SettingsField></div>
                {section === 'flashSale' && <><SettingsField label="Start date"><input type="date" className={settingsInputClass} value={form.flashSale.startDate} onChange={(e) => updateSection('flashSale', { startDate: e.target.value })} /></SettingsField><SettingsField label="End date"><input type="date" className={settingsInputClass} value={form.flashSale.endDate} onChange={(e) => updateSection('flashSale', { endDate: e.target.value })} /></SettingsField></>}
              </div>
            </div>
          ))}
        </SettingsSection>
        </div>

        <SettingsSection icon={Sparkles} title="Category promotions" description="Control which category shortcuts appear and the label shown to customers.">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {form.categoryPromotions.map((promotion, index) => (
              <div key={promotion.name} className="rounded-2xl border border-slate-100 bg-[#fafbfa] p-4">
                <div className="flex items-center justify-between"><strong className="text-[10px] text-slate-800">{promotion.name}</strong><Toggle checked={promotion.enabled} onChange={(enabled) => setForm((current) => ({ ...current, categoryPromotions: current.categoryPromotions.map((item, itemIndex) => itemIndex === index ? { ...item, enabled } : item) }))} /></div>
                <SettingsField label="Display label"><input className={settingsInputClass} value={promotion.label} onChange={(event) => setForm((current) => ({ ...current, categoryPromotions: current.categoryPromotions.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item) }))} /></SettingsField>
              </div>
            ))}
          </div>
        </SettingsSection>
      </fieldset>
    </div>
  )
}
