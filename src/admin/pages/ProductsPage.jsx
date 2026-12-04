import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  Copy,
  Edit2,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react'
import SelectMenu from '../../components/ui/SelectMenu'
import { EmptyState, Modal, PageHeader } from '../components/ui/AdminUI'
import { parsePrice } from '../../user/utils/currency'
import {
  MAX_PRODUCT_IMAGES,
  MAX_PRODUCT_IMAGE_SIZE,
  MIN_PRODUCT_IMAGES,
  PRODUCT_IMAGE_TYPES,
} from '../../firebase/productImages'
import {
  categoryForProduct,
  normalizeProductTaxonomy,
  subcategoriesForCategory,
} from '../../utils/catalogTaxonomy'
import {
  GST_EXCLUSIVE_PRICING_MODEL,
  getDefaultSamplePricingTiers,
  getProductBasePrice,
  normalizePricingTiers,
  validatePricingTiers,
} from '../../utils/productPricing'
import {
  findDuplicateProductModelNumbers,
  isValidDecimalInput,
  isValidHsnCode,
  productModelNumberExists,
  roundToTwoDecimals,
} from '../../utils/productValidation'
import { MINIMUM_ORDER_QUANTITY_OPTIONS } from '../../utils/productMoq'
import {
  createSkuSegment,
  extractSkuSequence,
  findSkuSequenceConflict,
  formatSkuSequence,
} from '../../utils/productSku'
import {
  CUSTOMER_RIGHTS_NOTICE,
  getReturnPolicyDefinition,
  RETURN_POLICY_OPTIONS,
  RETURN_POLICY_TYPES,
} from '../../utils/productReturnPolicy'
import {
  clearAddProductDraft,
  loadAddProductDraft,
  saveAddProductDraft,
} from '../utils/addProductDraft'

// =============================================================================
// Constants
// =============================================================================
// Stable defaults so memoized values and callbacks aren't invalidated every render.
const EMPTY_LIST = []
const EMPTY_OBJECT = {}

const LEGACY_SUBCATEGORY_VALUE = '__legacy_subcategory__'
const DEFAULT_LOW_STOCK_THRESHOLD = 10
const DRAFT_SAVE_DELAY_MS = 350
const SKU_FORMAT = /^PC-[A-Z0-9]{3}-[A-Z0-9]{3}(?:-[0-9]{6})?$/i
const TABLE_HEADERS = ['Product', 'Category', 'Price', 'Inventory', 'Rating', 'Actions']

const BLANK_PRODUCT = {
  name: '',
  sku: '',
  brand: 'Pride',
  categoryId: '',
  category: '',
  subcategoryId: '',
  subcategory: '',
  price: '',
  badge: '',
  hsnCode: '',
  stock: '',
  minimumOrderQuantity: 1,
  taxRate: 18,
  lowStockThreshold: '',
  enableBulkPricing: false,
  pricingTiers: [],
  enabled: true,
  image: '',
  description: '',
  specs: '',
  modelNumber: '',
  warranty: '',
  weight: '',
  dimensions: '',
  deliveryInformation: '',
  returnPolicyType: RETURN_POLICY_TYPES.RETURN,
  useCustomReturnPolicyConditions: false,
  customReturnPolicyConditions: '',
}

const INPUT_CLASS = 'h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-xs outline-none transition'
const AFFIXED_INPUT_CLASS = 'h-full min-w-0 flex-1 bg-transparent px-3 text-xs outline-none'
const TIER_INPUT_CLASS = 'h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none'
const FILE_INPUT_CLASS = `${INPUT_CLASS} py-2 file:mr-3 file:rounded-full file:border-0 file:bg-[#e4f1e7] file:px-3 file:py-1.5 file:text-[9px] file:font-extrabold file:text-[#397a4a]`
const IMAGE_ITEM_CLASS = 'flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2'
const IMAGE_REMOVE_CLASS = 'grid size-7 shrink-0 place-items-center rounded-full bg-red-50 text-red-500 transition hover:bg-red-100'
const GRID_ACTION_CLASS = 'grid size-10 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-[#397a4a] hover:text-white'

// =============================================================================
// Helpers
// =============================================================================
const parseList = (value) =>
  String(value || '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)

const fileKey = (file) => [file.name, file.size, file.type, file.lastModified].join(':')
const createPreviewUrls = (files) => files.map((file) => URL.createObjectURL(file))
const displaySku = (product) => product.sku || `PE-${String(product.id).padStart(4, '0')}`
const lowStockLimit = (product) => Number(product.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD)

const imageLabel = (path, url, index) => {
  if (path) return path
  const withoutQuery = String(url || '').split('?')[0]
  const encodedName = withoutQuery.split('/').pop()
  try {
    return decodeURIComponent(encodedName) || `Product image ${index + 1}`
  } catch {
    return encodedName || `Product image ${index + 1}`
  }
}

const convertProductToGstExclusive = (product = {}) => {
  const convertedProduct = {
    ...product,
    // The stored value is already the admin-entered, GST-exclusive selling price.
    // Never reverse-calculate it when an older record lacks model flags.
    price: parsePrice(product.price),
    pricingTiers: (product.pricingTiers || []).map((tier) => ({
      ...tier,
      unitPrice: parsePrice(tier.unitPrice),
    })),
    variants: (product.variants || []).map((variant) => {
      const converted = { ...variant, price: parsePrice(variant.price) }
      delete converted.discountPrice
      return converted
    }),
    pricingModel: GST_EXCLUSIVE_PRICING_MODEL,
    priceIncludesTax: false,
  }
  delete convertedProduct.originalPrice
  delete convertedProduct.discount
  return convertedProduct
}

const getReturnPolicyStorageValue = (policy, useCustomConditionsOverride) => {
  const type = typeof policy === 'string' ? policy : policy?.type
  if (!RETURN_POLICY_OPTIONS.some((option) => option.value === type)) return undefined
  const isPolicyMap = policy && typeof policy === 'object' && !Array.isArray(policy)
  const customConditions = isPolicyMap
    ? String(policy.customConditions ?? policy.conditions ?? '').trim().slice(0, 2000)
    : ''
  const useCustomConditions = typeof useCustomConditionsOverride === 'boolean'
    ? useCustomConditionsOverride
    : isPolicyMap && policy.useCustomConditions === true
  return customConditions
    ? { type, conditions: customConditions, useCustomConditions }
    : type
}

const createDuplicateProduct = (product) => {
  const duplicate = {
    ...convertProductToGstExclusive(product),
    id: Date.now(),
    name: `${product.name} Copy`,
    sku: product.sku || '',
    technicalSpecifications: [],
    customSpecifications: [],
    variants: [],
    createdAt: new Date().toISOString().slice(0, 10),
    featured: false,
    enabled: false,
  }
  const returnPolicy = getReturnPolicyStorageValue(duplicate.returnPolicy, false)
  if (returnPolicy) {
    duplicate.returnPolicy = returnPolicy
  } else {
    delete duplicate.returnPolicy
  }
  return duplicate
}

// Maps stored product images and their storage paths into editable form entries.
const buildExistingImages = (product) => {
  const productImages = Array.isArray(product.images) && product.images.length
    ? product.images.filter(Boolean)
    : [product.image].filter(Boolean)
  const imageStoragePaths = Array.isArray(product.imageStoragePaths) ? product.imageStoragePaths : []
  const thumbnails = Array.isArray(product.thumbnails) ? product.thumbnails : []
  const thumbnailStoragePaths = Array.isArray(product.thumbnailStoragePaths) ? product.thumbnailStoragePaths : []
  const storagePathOffset = Math.max(0, productImages.length - imageStoragePaths.length)

  return productImages.map((url, index) => ({
    url,
    path: imageStoragePaths[index - storagePathOffset] || '',
    thumbnail: thumbnails[index] || url,
    thumbnailPath: thumbnailStoragePaths[index] || '',
  }))
}

// Returns an object of field errors; empty means the form is valid. Order matters
// because later image checks intentionally override earlier ones.
const validateProductForm = ({
  form,
  selectedCategory,
  selectedSubcategory,
  selectedImages,
  existingImages,
  editingProduct,
  products,
}) => {
  const errors = {}
  if (form.name.trim().length < 3) errors.name = 'Enter at least 3 characters.'
  if (!form.brand.trim()) errors.brand = 'Brand is required.'
  if (form.hsnCode.trim() && !isValidHsnCode(form.hsnCode)) errors.hsnCode = 'Enter exactly 8 numeric digits.'
  if (!selectedCategory) errors.category = 'Select a valid category.'
  if (!form.subcategoryId) {
    errors.subcategory = 'Select a subcategory.'
  } else if (form.subcategoryId !== LEGACY_SUBCATEGORY_VALUE && !selectedSubcategory) {
    errors.subcategory = 'Select a subcategory from the chosen category.'
  }
  if (form.description.trim().length < 20) errors.description = 'Enter at least 20 characters.'
  if (!isValidDecimalInput(form.price, { allowZero: false })) {
    errors.price = 'Enter a positive INR amount with no more than 2 decimal places.'
  }
  if (!Number.isInteger(Number(form.stock)) || Number(form.stock) < 0) {
    errors.stock = 'Stock must be a non-negative whole number.'
  }
  if (!MINIMUM_ORDER_QUANTITY_OPTIONS.includes(Number(form.minimumOrderQuantity))) {
    errors.minimumOrderQuantity = 'Select a valid minimum order quantity.'
  }
  if (!form.modelNumber.trim()) {
    errors.modelNumber = 'Model number is required.'
  } else if (productModelNumberExists(products, form.modelNumber, editingProduct?.id)) {
    errors.modelNumber = 'This model number already exists. Use a unique model number.'
  }
  if (!parseList(form.specs).length) errors.specs = 'Add at least one technical specification.'
  if (!Number.isInteger(Number(form.lowStockThreshold)) || Number(form.lowStockThreshold) < 0) {
    errors.lowStockThreshold = 'Threshold must be a non-negative whole number.'
  }
  if (!isValidDecimalInput(form.taxRate) || Number(form.taxRate) > 100) {
    errors.taxRate = 'Tax must be between 0 and 100 with no more than 2 decimal places.'
  }
  if (!RETURN_POLICY_OPTIONS.some((option) => option.value === form.returnPolicyType)) {
    errors.returnPolicyType = 'Select a valid return or replacement policy.'
  }
  if (form.useCustomReturnPolicyConditions) {
    const conditions = form.customReturnPolicyConditions.trim()
    if (!conditions) {
      errors.customReturnPolicyConditions = 'Enter the custom policy conditions.'
    } else if (conditions.length > 2000) {
      errors.customReturnPolicyConditions = 'Use no more than 2,000 characters.'
    }
  }
  const totalImages = selectedImages.length + existingImages.length
  if (totalImages < MIN_PRODUCT_IMAGES) errors.images = 'Select at least one product image.'
  if (totalImages > MAX_PRODUCT_IMAGES) errors.images = `Select between 1 and ${MAX_PRODUCT_IMAGES} images per product.`
  const invalidImage = selectedImages.find(
    (file) => !PRODUCT_IMAGE_TYPES.includes(file.type) || file.size > MAX_PRODUCT_IMAGE_SIZE,
  )
  if (invalidImage) {
    errors.images = PRODUCT_IMAGE_TYPES.includes(invalidImage.type)
      ? `${invalidImage.name} must be smaller than 20 MB.`
      : `${invalidImage.name} must be a JPG, PNG, or WebP image.`
  }

  const trimmedSku = form.sku.trim()
  if (
    editingProduct &&
    trimmedSku &&
    !SKU_FORMAT.test(trimmedSku) &&
    trimmedSku !== String(editingProduct?.sku || '').trim()
  ) {
    errors.sku = 'Use PC-XXX-YYY; the six-digit sequence is generated automatically.'
  }
  if (editingProduct && trimmedSku && !errors.sku) {
    const conflict = findSkuSequenceConflict(form.sku, products, editingProduct.id)
    if (conflict) {
      const sequence = formatSkuSequence(extractSkuSequence(form.sku))
      errors.sku = `Sequence ${sequence} is already used by ${conflict.sku}.`
    }
  }

  const bulkPricingError = validatePricingTiers(form.pricingTiers, form.enableBulkPricing)
  if (bulkPricingError) errors.pricingTiers = bulkPricingError

  return errors
}

// =============================================================================
// Small form building blocks
// =============================================================================
function AffixedInput({ prefix, suffix, children }) {
  return (
    <div className="form-control-shell flex h-12 w-full items-center overflow-hidden rounded-2xl border border-slate-200 bg-white transition">
      {prefix && <span className="pl-4 text-xs font-extrabold text-slate-500">{prefix}</span>}
      {children}
      {suffix && <span className="pr-4 text-xs font-extrabold text-slate-500">{suffix}</span>}
    </div>
  )
}

function FormSectionTitle({ title }) {
  return (
    <div className="border-b border-slate-200 pb-2 pt-2 sm:col-span-2">
      <h4 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#397a4a]">{title}</h4>
    </div>
  )
}

function FormField({ label, required = false, error = '', warning = '', hint = '', wide, children }) {
  return (
    <label className={wide ? 'sm:col-span-2' : ''}>
      <span className="mb-2 block text-[9px] font-extrabold text-slate-500">
        {label}{required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </span>
      {children}
      {warning && !error && <span role="alert" className="mt-1.5 block text-[9px] font-bold text-amber-700">{warning}</span>}
      {hint && !error && !warning && <span className="mt-1.5 block text-[9px] font-medium text-slate-400">{hint}</span>}
      {error && <span role="alert" className="mt-1.5 block text-[9px] font-bold text-red-600">{error}</span>}
    </label>
  )
}

function ViewButton({ active, onClick, icon: Icon, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-[9px] font-extrabold transition ${active ? 'bg-[#397a4a] text-white' : 'text-slate-500'}`}
    >
      <Icon size={13} /> {label}
    </button>
  )
}

function IconButton({ icon: Icon, label, onClick, danger }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-[8px] font-extrabold transition ${danger ? 'bg-red-50 text-red-600 hover:bg-red-600 hover:text-white' : 'bg-slate-100 text-slate-600 hover:bg-[#397a4a] hover:text-white'}`}
    >
      <Icon size={12} />
      {label}
    </button>
  )
}

// Live preview shown beside the form: first image plus spec chips.
function ProductPreview({ imageUrl, specs }) {
  const chips = String(specs).split(',').map((spec) => spec.trim()).filter(Boolean)
  return (
    <div>
      <p className="mb-2 text-[9px] font-extrabold uppercase tracking-wider text-slate-400">Live preview</p>
      <div className="overflow-hidden rounded-[24px] bg-white p-2 shadow-sm">
        {imageUrl ? (
          <img src={imageUrl} alt="Product preview" className="aspect-square size-full rounded-[19px] object-cover" />
        ) : (
          <div className="grid aspect-square size-full place-items-center rounded-[19px] bg-slate-100 text-[9px] font-bold text-slate-400">
            Image preview
          </div>
        )}
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {chips.map((spec, index) => (
          <span key={`${spec}-${index}`} className="rounded-full bg-[#e4f1e7] px-2.5 py-1.5 text-[8px] font-bold text-[#397a4a]">
            {spec}
          </span>
        ))}
      </div>
    </div>
  )
}

// Bulk (quantity) pricing toggle and tier table. Tier rows are keyed by index
// because tiers have no stable id while being edited.
function BulkPricingEditor({ enabled, tiers, error, setForm }) {
  const updateTier = (index, patch) =>
    setForm((current) => ({
      ...current,
      pricingTiers: (current.pricingTiers || []).map((tier, i) => (i === index ? { ...tier, ...patch } : tier)),
    }))

  const toggle = (checked) =>
    setForm((current) => {
      const currentTiers = current.pricingTiers || []
      return {
        ...current,
        enableBulkPricing: checked,
        pricingTiers: checked && currentTiers.length === 0
          ? getDefaultSamplePricingTiers(current.price)
          : currentTiers,
      }
    })

  const fillExampleTiers = () =>
    setForm((current) => ({ ...current, pricingTiers: getDefaultSamplePricingTiers(current.price) }))

  const removeTier = (index) =>
    setForm((current) => ({ ...current, pricingTiers: current.pricingTiers.filter((_, i) => i !== index) }))

  // Suggests the next round quantity step after the last tier.
  const addTier = () =>
    setForm((current) => {
      const currentTiers = current.pricingTiers || []
      const lastQty = Number(currentTiers[currentTiers.length - 1]?.minQty || 1)
      const nextQty = lastQty < 10 ? 10 : lastQty < 100 ? 100 : lastQty < 500 ? 500 : lastQty + 500
      return { ...current, pricingTiers: [...currentTiers, { minQty: nextQty, unitPrice: '' }] }
    })

  return (
    <div className="sm:col-span-2 rounded-2xl border border-slate-200 bg-[#fbfdfb] p-4 space-y-4">
      <label className="flex items-center gap-3 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={Boolean(enabled)}
          onChange={(event) => toggle(event.target.checked)}
          className="size-5 rounded border-slate-300 text-[#397a4a]"
        />
        <div>
          <strong className="block text-xs font-extrabold text-slate-900">Enable Bulk Pricing / Quantity Pricing</strong>
          <span className="text-[10px] text-slate-500 font-medium">
            Automatically lower unit price based on purchase quantity thresholds.
          </span>
        </div>
      </label>

      {enabled && (
        <div className="mt-3 space-y-3 border-t border-slate-200/80 pt-3">
          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-[10px] font-bold text-red-700">{error}</p>
          )}
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Quantity Pricing Tiers</span>
            <button type="button" onClick={fillExampleTiers} className="text-[10px] font-bold text-[#397a4a] hover:underline">
              Fill Example Tiers
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100/70 text-[9px] font-extrabold uppercase text-slate-500">
                  <th className="px-3 py-2">Minimum Qty</th>
                  <th className="px-3 py-2">Unit Selling Price excl. GST (₹)</th>
                  <th className="px-3 py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 bg-white">
                {tiers.map((tier, index) => (
                  <tr key={index}>
                    <td className="p-2">
                      <input
                        type="number"
                        min="1"
                        value={tier.minQty}
                        onChange={(event) => updateTier(index, { minQty: event.target.value })}
                        className={TIER_INPUT_CLASS}
                        placeholder="Min quantity (e.g. 10)"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={tier.unitPrice}
                        onChange={(event) => updateTier(index, { unitPrice: event.target.value })}
                        className={TIER_INPUT_CLASS}
                        placeholder="Unit price (e.g. 37.64)"
                      />
                    </td>
                    <td className="p-2 text-right">
                      <button
                        type="button"
                        onClick={() => removeTier(index)}
                        className="inline-flex size-8 items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-600 hover:text-white transition"
                        title="Delete tier"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <button
            type="button"
            onClick={addTier}
            className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[10px] font-extrabold text-[#397a4a] hover:bg-[#e4f1e7] transition"
          >
            <Plus size={13} /> Add Price Tier
          </button>
        </div>
      )}
    </div>
  )
}

// File picker plus the list of already-uploaded and newly selected images.
function ProductImagesField({
  existingImages,
  selectedImages,
  imagePreviews,
  onSelect,
  onRemoveExisting,
  onRemoveSelected,
}) {
  const totalImages = existingImages.length + selectedImages.length
  return (
    <FormField label="Product images" required wide>
      <input
        type="file"
        accept={PRODUCT_IMAGE_TYPES.join(',')}
        multiple
        onClick={(event) => {
          // Clear so picking the same file again still fires onChange.
          event.currentTarget.value = ''
        }}
        onChange={onSelect}
        className={FILE_INPUT_CLASS}
      />
      <span className="mt-1.5 block text-[8px] font-bold text-slate-400">
        JPG, PNG or WebP · minimum 1 and maximum {MAX_PRODUCT_IMAGES} images per product · 20 MB each. Images are optimized automatically.
        {totalImages ? ` ${totalImages} selected or uploaded.` : ''}
      </span>
      {totalImages > 0 && (
        <ul className="mt-3 space-y-2">
          {existingImages.map((item, index) => {
            const label = imageLabel(item.path, item.url, index)
            return (
              <li key={`${item.url}-${index}`} className={IMAGE_ITEM_CLASS}>
                <div className="flex min-w-0 items-center gap-3">
                  <img src={item.url} alt="" className="size-9 shrink-0 rounded-xl object-cover" />
                  <span title={label} className="min-w-0 truncate text-[9px] font-bold text-slate-600">{label}</span>
                </div>
                <button type="button" onClick={() => onRemoveExisting(index)} aria-label={`Remove ${label}`} className={IMAGE_REMOVE_CLASS}>
                  <X size={13} />
                </button>
              </li>
            )
          })}
          {selectedImages.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`} className={IMAGE_ITEM_CLASS}>
              <div className="flex min-w-0 items-center gap-3">
                <img src={imagePreviews[index]} alt="" className="size-9 shrink-0 rounded-xl object-cover" />
                <span title={file.webkitRelativePath || file.name} className="min-w-0 truncate text-[9px] font-bold text-slate-600">
                  {file.webkitRelativePath || file.name}
                </span>
              </div>
              <button type="button" onClick={() => onRemoveSelected(index)} aria-label={`Remove ${file.name}`} className={IMAGE_REMOVE_CLASS}>
                <X size={13} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </FormField>
  )
}

// =============================================================================
// Product list items (memoized; handlers receive the product)
// =============================================================================
const ProductRow = memo(function ProductRow({ product, onEdit, onDuplicate, onToggle, onDelete }) {
  const threshold = lowStockLimit(product)
  const stockTone =
    product.stock <= threshold ? 'bg-red-500' : product.stock <= threshold * 2 ? 'bg-amber-500' : 'bg-emerald-500'
  const disabled = product.enabled === false

  return (
    <tr className="transition hover:bg-[#fafcf9]">
      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          <img src={product.image} alt="" className="size-12 rounded-2xl object-cover" />
          <div className="min-w-0">
            <strong className="block max-w-64 truncate text-[10px] text-slate-900">{product.name}</strong>
            <span className="mt-0.5 block text-[8px] font-semibold text-slate-400">{displaySku(product)}</span>
            <div className="mt-1 flex flex-wrap gap-1">
              <span className="inline-flex rounded-full bg-[#e4f1e7] px-2 py-1 text-[7px] font-extrabold text-[#397a4a]">
                {product.badge}
              </span>
              {disabled && (
                <span className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-[7px] font-extrabold text-slate-500">Disabled</span>
              )}
            </div>
          </div>
        </div>
      </td>
      <td className="px-5 py-4 text-[10px] font-bold text-slate-500">
        <span className="block">{product.category}</span>
        {product.subcategory && (
          <span className="mt-1 block text-[8px] font-semibold text-slate-400">{product.subcategory}</span>
        )}
      </td>
      <td className="px-5 py-4">
        <strong className="block text-xs text-slate-900">{getProductBasePrice(product)}</strong>
        <span className="text-[8px] text-slate-400">Excl. {Number(product.taxRate || 0)}% GST</span>
      </td>
      <td className="px-5 py-4">
        <p className="text-[9px] font-extrabold text-slate-700">{product.stock} units</p>
        <p className="mt-0.5 text-[7px] font-semibold text-slate-400">Low stock at {threshold}</p>
        <div className="mt-2 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${stockTone}`}
            style={{ width: `${Math.min(100, Math.max(5, (product.stock / Math.max(1, threshold * 3)) * 100))}%` }}
          />
        </div>
      </td>
      <td className="px-5 py-4">
        {product.reviewsCount > 0 ? (
          <span className="flex items-center gap-1 text-[10px] font-extrabold text-slate-700">
            <Star size={12} className="fill-amber-400 text-amber-400" />
            {Number(product.rating || 0).toFixed(1)}
            <small className="font-semibold text-slate-400">({product.reviewsCount})</small>
          </span>
        ) : (
          <span className="text-[10px] font-semibold text-slate-400">No reviews</span>
        )}
      </td>
      <td className="px-5 py-4">
        <div className="flex justify-end gap-2">
          <IconButton icon={Edit2} label="Edit" onClick={() => onEdit(product)} />
          <IconButton icon={Copy} label="Duplicate" onClick={() => onDuplicate(product)} />
          <IconButton
            icon={disabled ? Eye : EyeOff}
            label={disabled ? 'Enable' : 'Disable'}
            onClick={() => onToggle(product)}
          />
          <IconButton icon={Trash2} label="Delete" onClick={() => onDelete(product)} danger />
        </div>
      </td>
    </tr>
  )
})

const ProductGridCard = memo(function ProductGridCard({ product, onEdit, onDuplicate, onToggle, onDelete }) {
  const lowStock = product.stock <= lowStockLimit(product)
  const disabled = product.enabled === false

  return (
    <article className="group overflow-hidden rounded-[26px] border border-slate-100 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl">
      <div className="relative overflow-hidden">
        <img
          src={product.image}
          alt={product.name}
          className="aspect-[4/3] size-full object-cover transition duration-500 group-hover:scale-105"
        />
        <span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1.5 text-[8px] font-extrabold text-slate-700 backdrop-blur">
          {disabled ? 'DISABLED' : product.badge}
        </span>
        <span
          className={`absolute bottom-3 right-3 rounded-full bg-white/90 px-2.5 py-1.5 text-[8px] font-extrabold backdrop-blur ${lowStock ? 'text-red-600' : 'text-emerald-700'}`}
        >
          {product.stock} in stock
        </span>
      </div>
      <div className="p-4">
        <p className="text-[8px] font-extrabold uppercase tracking-wider text-[#397a4a]">
          {product.category}{product.subcategory ? ` / ${product.subcategory}` : ''} · {displaySku(product)}
        </p>
        <h3 className="mt-2 min-h-10 line-clamp-2 text-xs font-extrabold leading-5 text-slate-900">{product.name}</h3>
        <div className="mt-3 flex items-center justify-between">
          <strong className="text-sm text-slate-950">{getProductBasePrice(product)}</strong>
          {product.reviewsCount > 0 ? (
            <span className="flex items-center gap-1 text-[9px] font-bold">
              <Star size={11} className="fill-amber-400 text-amber-400" />
              {Number(product.rating || 0).toFixed(1)} ({product.reviewsCount})
            </span>
          ) : (
            <span className="text-[9px] font-semibold text-slate-400">No reviews</span>
          )}
        </div>
        <div className="mt-4 flex gap-2 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={() => onEdit(product)}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#17251c] text-[9px] font-extrabold text-white hover:bg-[#397a4a]"
          >
            <Edit2 size={13} /> Edit
          </button>
          <button type="button" onClick={() => onDuplicate(product)} className={GRID_ACTION_CLASS} aria-label="Duplicate product">
            <Copy size={14} />
          </button>
          <button
            type="button"
            onClick={() => onToggle(product)}
            className={GRID_ACTION_CLASS}
            aria-label={disabled ? 'Enable product' : 'Disable product'}
          >
            {disabled ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            type="button"
            onClick={() => onDelete(product)}
            className="grid size-10 place-items-center rounded-full bg-red-50 text-red-600 hover:bg-red-600 hover:text-white"
            aria-label="Delete product"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </article>
  )
})

// =============================================================================
// Main component
// =============================================================================
export default function ProductsPage({
  products = EMPTY_LIST,
  categories: managedCategories = EMPTY_LIST,
  subcategories: managedSubcategories = EMPTY_LIST,
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  searchQuery = '',
  loading = false,
  loadError = '',
  returnPolicyDefaults = EMPTY_OBJECT,
}) {
  // ---- State ----
  const [category, setCategory] = useState('All')
  const [viewMode, setViewMode] = useState('table')
  const [creatingProduct, setCreatingProduct] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)
  const [form, setForm] = useState(BLANK_PRODUCT)
  const [formErrors, setFormErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [existingImages, setExistingImages] = useState([])
  const [selectedImages, setSelectedImages] = useState([])
  const [imagePreviews, setImagePreviews] = useState([])
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [draftReady, setDraftReady] = useState(true)
  const [draftWarning, setDraftWarning] = useState('')

  // Synchronous lock against double submits.
  const submitInProgress = useRef(false)
  // Set after a publish/discard so the unmount and autosave effects skip re-saving the draft.
  const draftPersistenceDisabled = useRef(false)
  // Latest values for the unmount cleanup, which can't see fresh state otherwise.
  const draftStateRef = useRef({ creatingProduct, editingProduct, form, selectedImages })
  draftStateRef.current = { creatingProduct, editingProduct, form, selectedImages }

  // ---- Derived values ----
  const categoryOptions = useMemo(
    () => managedCategories.map((item) => ({ value: String(item.id), label: item.name })),
    [managedCategories],
  )

  const selectedCategory = categoryForProduct(form, managedCategories)
  const selectedSubcategory = managedSubcategories.find(
    (subcategory) =>
      String(subcategory.id) === String(form.subcategoryId) &&
      String(subcategory.categoryId) === String(selectedCategory?.id),
  )

  const subcategoryOptions = useMemo(
    () => [
      ...(form.subcategory && !form.subcategoryId
        ? [{ value: LEGACY_SUBCATEGORY_VALUE, label: `${form.subcategory} (legacy)` }]
        : []),
      ...subcategoriesForCategory(managedSubcategories, selectedCategory?.id).map((subcategory) => ({
        value: String(subcategory.id),
        label: subcategory.name,
      })),
    ],
    [form.subcategory, form.subcategoryId, managedSubcategories, selectedCategory?.id],
  )

  const productFormOpen = creatingProduct || Boolean(editingProduct)
  const duplicateModelNumberWarning = productModelNumberExists(
    products,
    form.modelNumber,
    editingProduct?.id,
  )
    ? 'This model number already exists. Use a unique model number.'
    : ''
  const existingModelNumberDuplicates = useMemo(
    () => findDuplicateProductModelNumbers(products),
    [products],
  )
  const generatedSkuPrefix = selectedCategory && selectedSubcategory
    ? `PC-${createSkuSegment(selectedCategory.name)}-${createSkuSegment(selectedSubcategory.name)}`
    : ''

  // Category tabs (in first-seen order) with their product counts, in one pass.
  const { categoryTabs, categoryCounts } = useMemo(() => {
    const counts = new Map()
    for (const product of products) counts.set(product.category, (counts.get(product.category) || 0) + 1)
    return { categoryTabs: ['All', ...counts.keys()], categoryCounts: counts }
  }, [products])

  const filtered = useMemo(() => {
    const query = searchQuery.toLowerCase()
    return products.filter(
      (product) =>
        (category === 'All' || product.category === category) &&
        (!searchQuery ||
          `${product.name} ${product.sku || ''} ${product.brand || ''} ${product.category} ${product.subcategory || ''}`
            .toLowerCase()
            .includes(query)),
    )
  }, [products, category, searchQuery])

  // ---- Effects ----
  // Free blob URLs when previews change or the page unmounts.
  useEffect(
    () => () => imagePreviews.forEach((preview) => URL.revokeObjectURL(preview)),
    [imagePreviews],
  )

  // Save an in-progress "add product" draft when leaving the page.
  useEffect(
    () => () => {
      const draft = draftStateRef.current
      if (draft.creatingProduct && !draft.editingProduct && !draftPersistenceDisabled.current) {
        void saveAddProductDraft(draft.form, draft.selectedImages)
      }
    },
    [],
  )

  // Debounced autosave of the "add product" draft.
  useEffect(() => {
    if (!draftReady || !creatingProduct || editingProduct || draftPersistenceDisabled.current) return undefined
    const timeout = window.setTimeout(() => {
      saveAddProductDraft(form, selectedImages).catch(() => {
        setDraftWarning('Draft saving is unavailable in this browser.')
      })
    }, DRAFT_SAVE_DELAY_MS)
    return () => window.clearTimeout(timeout)
  }, [draftReady, creatingProduct, editingProduct, form, selectedImages])

  // ---- Image handlers ----
  const clearImageSelection = useCallback(() => {
    setExistingImages([])
    setSelectedImages([])
    setImagePreviews([])
  }, [])

  const selectImages = (event) => {
    const files = Array.from(event.target.files || [])
    const knownKeys = new Set(selectedImages.map(fileKey))
    const uniqueFiles = files.filter((file) => {
      const key = fileKey(file)
      if (knownKeys.has(key)) return false
      knownKeys.add(key)
      return true
    })
    const nextImages = [...selectedImages, ...uniqueFiles]

    if (existingImages.length + nextImages.length > MAX_PRODUCT_IMAGES) {
      event.target.value = ''
      setFormErrors((current) => ({
        ...current,
        images: `Select between 1 and ${MAX_PRODUCT_IMAGES} images per product.`,
      }))
      return
    }
    setSelectedImages(nextImages)
    setImagePreviews(createPreviewUrls(nextImages))
    setFormErrors((current) => {
      const next = { ...current }
      delete next.images
      return next
    })
  }

  const removeSelectedImage = (imageIndex) => {
    const remainingImages = selectedImages.filter((_, index) => index !== imageIndex)
    setSelectedImages(remainingImages)
    setImagePreviews(createPreviewUrls(remainingImages))
  }

  const removeExistingImage = (imageIndex) => {
    setExistingImages((current) => current.filter((_, index) => index !== imageIndex))
  }

  // ---- Open / close form ----
  const openAdd = () => {
    draftPersistenceDisabled.current = false
    setDraftReady(false)
    clearImageSelection()
    setEditingProduct(null)
    setForm(BLANK_PRODUCT)
    setFormErrors({})
    setSaveError('')
    setDraftWarning('')
    setCreatingProduct(true)

    // Restore a previously saved draft, if any.
    loadAddProductDraft()
      .then((draft) => {
        if (!draft) return
        setForm((current) => {
          const restored = { ...current, ...draft.form }
          delete restored.returnPolicyConditions
          delete restored.returnPolicyDays
          return restored
        })
        setSelectedImages(draft.files)
        setImagePreviews(createPreviewUrls(draft.files))
        if (draft.imageRestoreError) setDraftWarning(draft.imageRestoreError)
      })
      .catch(() => {
        setDraftWarning('The saved product draft could not be restored.')
      })
      .finally(() => {
        setDraftReady(true)
      })
  }

  const openEdit = useCallback(
    (product) => {
      const normalizedProduct = normalizeProductTaxonomy(product, managedCategories, managedSubcategories)
      const exclusiveProduct = convertProductToGstExclusive(normalizedProduct)
      const storedReturnPolicy = product.returnPolicy
      const savedReturnPolicyType = typeof storedReturnPolicy === 'string'
        ? storedReturnPolicy
        : storedReturnPolicy?.type
      const returnPolicyType = RETURN_POLICY_OPTIONS.some(
        (option) => option.value === savedReturnPolicyType,
      )
        ? savedReturnPolicyType
        : BLANK_PRODUCT.returnPolicyType
      const useCustomReturnPolicyConditions = Boolean(
        storedReturnPolicy && typeof storedReturnPolicy === 'object' &&
        storedReturnPolicy.useCustomConditions === true,
      )
      clearImageSelection()
      setEditingProduct(product)
      setExistingImages(buildExistingImages(product))
      setForm({
        ...BLANK_PRODUCT,
        ...exclusiveProduct,
        returnPolicyType,
        useCustomReturnPolicyConditions,
        customReturnPolicyConditions: String(
          storedReturnPolicy?.customConditions ?? storedReturnPolicy?.conditions ?? '',
        ),
        price: exclusiveProduct.price || '',
        enableBulkPricing: Boolean(product.enableBulkPricing),
        pricingTiers: Array.isArray(product.pricingTiers)
          ? exclusiveProduct.pricingTiers.map((tier) => ({ minQty: tier.minQty, unitPrice: tier.unitPrice }))
          : [],
        subcategoryId:
          normalizedProduct.subcategoryId ||
          (normalizedProduct.subcategory ? LEGACY_SUBCATEGORY_VALUE : ''),
        specs: Array.isArray(product.specs) ? product.specs.join(', ') : String(product.specs || ''),
      })
      setFormErrors({})
      setSaveError('')
    },
    [managedCategories, managedSubcategories, clearImageSelection],
  )

  const closeProductForm = () => {
    if (creatingProduct && !editingProduct && !draftPersistenceDisabled.current) {
      void saveAddProductDraft(form, selectedImages).catch(() => {
        setDraftWarning('Draft saving is unavailable in this browser.')
      })
    }
    clearImageSelection()
    setCreatingProduct(false)
    setEditingProduct(null)
    setFormErrors({})
    setSaveError('')
  }

  const discardDraft = async () => {
    if (!window.confirm('Discard this unsaved product draft? This cannot be undone.')) return
    draftPersistenceDisabled.current = true
    try {
      await clearAddProductDraft()
      clearImageSelection()
      setForm(BLANK_PRODUCT)
      setFormErrors({})
      setSaveError('')
      setDraftWarning('')
      setCreatingProduct(false)
    } catch (error) {
      setDraftWarning(error?.message || 'Unable to discard the saved draft.')
    }
  }

  // ---- Save ----
  const submit = async (event) => {
    event.preventDefault()
    if (saving || submitInProgress.current) return

    const nextErrors = validateProductForm({
      form,
      selectedCategory,
      selectedSubcategory,
      selectedImages,
      existingImages,
      editingProduct,
      products,
    })
    setFormErrors(nextErrors)
    setSaveError('')
    if (Object.keys(nextErrors).length) return

    const nextProduct = {
      ...editingProduct,
      ...form,
      id: editingProduct?.id || '',
      categoryId: selectedCategory.id,
      category: selectedCategory.name,
      subcategoryId: selectedSubcategory?.id || '',
      subcategory:
        selectedSubcategory?.name ||
        (form.subcategoryId === LEGACY_SUBCATEGORY_VALUE ? form.subcategory : ''),
      price: roundToTwoDecimals(form.price),
      pricingModel: GST_EXCLUSIVE_PRICING_MODEL,
      priceIncludesTax: false,
      stock: Number(form.stock),
      minimumOrderQuantity: Number(form.minimumOrderQuantity),
      lowStockThreshold: Number(form.lowStockThreshold),
      enableBulkPricing: Boolean(form.enableBulkPricing),
      pricingTiers: form.enableBulkPricing ? normalizePricingTiers(form.pricingTiers) : [],
      taxRate: Number(form.taxRate),
      returnPolicy: form.customReturnPolicyConditions.trim()
        ? {
            type: form.returnPolicyType,
            conditions: form.customReturnPolicyConditions.trim(),
            useCustomConditions: form.useCustomReturnPolicyConditions,
          }
        : form.returnPolicyType,
      rating: editingProduct?.rating ?? 0,
      reviewsCount: editingProduct?.reviewsCount ?? 0,
      // New SKUs are derived from taxonomy and get their global, transaction-safe
      // six-digit sequence in createProduct().
      sku: editingProduct ? form.sku.trim() || undefined : undefined,
      hsnCode: form.hsnCode.trim(),
      specs: parseList(form.specs),
      imageFiles: selectedImages,
      image: existingImages[0]?.url || '',
      images: existingImages.map((item) => item.url),
      imageStoragePaths: existingImages.map((item) => item.path || ''),
      thumbnail: existingImages[0]?.thumbnail || existingImages[0]?.url || '',
      thumbnails: existingImages.map((item) => item.thumbnail || item.url),
      thumbnailStoragePaths: existingImages.map((item) => item.thumbnailPath || ''),
      videos: [],
      featured: editingProduct?.featured ?? true,
      enabled: form.enabled !== false,
    }
    // Form-only fields; Firestore stores the type or the minimal custom map.
    delete nextProduct.returnPolicyType
    delete nextProduct.useCustomReturnPolicyConditions
    delete nextProduct.customReturnPolicyConditions
    delete nextProduct.originalPrice
    delete nextProduct.discount

    setSaving(true)
    submitInProgress.current = true
    try {
      if (editingProduct) {
        await onUpdateProduct(nextProduct)
        closeProductForm()
      } else {
        await onAddProduct(nextProduct)
        draftPersistenceDisabled.current = true
        try {
          await clearAddProductDraft()
        } catch (error) {
          setDraftWarning(error?.message || 'The product was saved, but the local draft could not be cleared.')
        }
        setForm(BLANK_PRODUCT)
        closeProductForm()
      }
    } catch (error) {
      if (error?.code === 'duplicate-model-number') {
        setFormErrors((current) => ({ ...current, modelNumber: error.message }))
      } else {
        setSaveError(error?.message || 'Unable to save the product to Firestore.')
      }
    } finally {
      submitInProgress.current = false
      setSaving(false)
    }
  }

  // ---- List actions ----
  const duplicateProduct = useCallback(
    async (product) => {
      setSaveError('')
      try {
        await onAddProduct(createDuplicateProduct(product))
      } catch (error) {
        setSaveError(error?.message || 'Unable to duplicate the product.')
      }
    },
    [onAddProduct],
  )

  const toggleProduct = useCallback(
    async (product) => {
      setSaveError('')
      try {
        await onUpdateProduct({
          ...product,
          returnPolicy: getReturnPolicyStorageValue(product.returnPolicy),
          enabled: product.enabled === false,
        })
      } catch (error) {
        setSaveError(error?.message || 'Unable to update the product.')
      }
    },
    [onUpdateProduct],
  )

  const requestDelete = useCallback((product) => {
    setDeleteError('')
    setDeleteTarget(product)
  }, [])

  const closeDeleteConfirmation = () => {
    if (deleting) return
    setDeleteTarget(null)
    setDeleteError('')
  }

  const confirmDeleteProduct = async () => {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError('')
    try {
      await onDeleteProduct(deleteTarget.id)
      setDeleteTarget(null)
    } catch (error) {
      setDeleteError(error?.message || 'Unable to delete the product.')
    } finally {
      setDeleting(false)
    }
  }

  // Binds an input to a plain text form field.
  const field = (key) => ({
    value: form[key] ?? '',
    onChange: (event) => setForm((current) => ({ ...current, [key]: event.target.value })),
  })

  const itemActions = {
    onEdit: openEdit,
    onDuplicate: duplicateProduct,
    onToggle: toggleProduct,
    onDelete: requestDelete,
  }

  const renderCatalog = () => {
    if (loading) return <EmptyState title="Loading products" text="Fetching the latest catalog from Firestore." />
    if (!filtered.length) return <EmptyState title="No matching products" />

    if (viewMode === 'grid') {
      return (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((product) => (
            <ProductGridCard key={product.id} product={product} {...itemActions} />
          ))}
        </div>
      )
    }

    return (
      <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] border-collapse text-left">
            <thead className="bg-[#f3f7f2]">
              <tr>
                {TABLE_HEADERS.map((head) => (
                  <th
                    key={head}
                    className={`px-5 py-4 text-[8px] font-extrabold uppercase tracking-[0.14em] text-slate-500 ${head === 'Actions' ? 'text-right' : ''}`}
                  >
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((product) => (
                <ProductRow key={product.id} product={product} {...itemActions} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  const selectedReturnPolicy = getReturnPolicyDefinition(
    returnPolicyDefaults,
    form.returnPolicyType,
  )

  return (
    <div className="space-y-6">
      {productFormOpen && (
        <button
          type="button"
          onClick={closeProductForm}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[10px] font-extrabold text-slate-600 shadow-sm transition hover:bg-slate-950 hover:text-white"
        >
          <ArrowLeft size={14} /> Back to Products
        </button>
      )}

      {!productFormOpen && (
        <>
          <PageHeader
            eyebrow="Catalog management"
            title="All Products"
            description={`${filtered.length} products in view. Create products, update prices and specifications, and keep inventory healthy across the storefront.`}
            actions={
              <>
                <div className="flex rounded-full border border-slate-200 bg-white p-1 shadow-sm">
                  <ViewButton active={viewMode === 'table'} onClick={() => setViewMode('table')} icon={List} label="Table" />
                  <ViewButton active={viewMode === 'grid'} onClick={() => setViewMode('grid')} icon={LayoutGrid} label="Grid" />
                </div>
                <button
                  type="button"
                  onClick={openAdd}
                  className="flex h-11 items-center gap-2 rounded-full bg-[#17251c] px-4 text-[10px] font-extrabold text-white transition hover:bg-[#397a4a]"
                >
                  <Plus size={15} /> Add product
                </button>
              </>
            }
          />

          {existingModelNumberDuplicates.length > 0 && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-[10px] leading-5 text-amber-800">
              <strong className="block font-extrabold">Existing duplicate model numbers</strong>
              {existingModelNumberDuplicates.map((group) => (
                <span key={group.normalized} className="block">
                  {group.modelNumber}: {group.products.map((product) => product.name || product.id).join(', ')}
                </span>
              ))}
            </div>
          )}

          <div className="flex gap-2 overflow-x-auto pb-2">
            {categoryTabs.map((item) => {
              const active = category === item
              const count = item === 'All' ? products.length : categoryCounts.get(item) || 0
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => setCategory(item)}
                  className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[9px] font-extrabold transition ${active ? 'bg-[#397a4a] text-white shadow-md' : 'border border-slate-200 bg-white text-slate-500 hover:border-[#75916f]'}`}
                >
                  {item}
                  <span className={`rounded-full px-1.5 py-0.5 text-[7px] ${active ? 'bg-white/15' : 'bg-slate-100'}`}>
                    {count}
                  </span>
                </button>
              )
            })}
          </div>

          {(saveError || loadError || draftWarning) && (
            <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-[10px] font-bold text-red-700">
              {saveError || loadError || draftWarning}
            </p>
          )}

          {renderCatalog()}
        </>
      )}

      {/* ==================== Add / edit product ==================== */}
      <Modal
        open={productFormOpen}
        onClose={closeProductForm}
        eyebrow={editingProduct ? 'Update catalog item' : 'Create catalog item'}
        title={editingProduct ? 'Edit product' : 'Add new product'}
        maxWidth="max-w-4xl"
        inline
      >
        <form onSubmit={submit} className="grid gap-5 p-5 sm:p-7 lg:grid-cols-[260px_minmax(0,1fr)]">
          <ProductPreview imageUrl={existingImages[0]?.url || imagePreviews[0]} specs={form.specs} />

          <div className="grid gap-4 sm:grid-cols-2">
            {(saveError || Object.keys(formErrors).length > 0) && (
              <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-[9px] font-bold text-red-700 sm:col-span-2">
                {saveError || `Please correct: ${Object.values(formErrors).join(' ')}`}
              </div>
            )}

            <FormSectionTitle title="Basic Information" />
            <FormField label="Product name" required error={formErrors.name} wide>
              <input required {...field('name')} className={INPUT_CLASS} />
            </FormField>
            <FormField
              label={editingProduct ? 'SKU' : 'SKU (automatic)'}
              error={formErrors.sku}
              hint={editingProduct
                ? 'Enter the complete SKU to change its sequence, or enter only PC-XXX-YYY to preserve the current sequence.'
                : 'The next global six-digit count is detected and allocated when this product is saved.'}
            >
              {editingProduct ? (
                <input {...field('sku')} className={INPUT_CLASS} />
              ) : (
                <input
                  readOnly
                  value={generatedSkuPrefix ? `${generatedSkuPrefix}-######` : ''}
                  placeholder="Select a category and subcategory"
                  aria-label="Automatically generated SKU"
                  className={`${INPUT_CLASS} cursor-not-allowed bg-slate-50 font-mono text-slate-600`}
                />
              )}
            </FormField>
            <FormField label="Brand" required error={formErrors.brand}>
              <input required {...field('brand')} className={INPUT_CLASS} />
            </FormField>
            <FormField label="Badge">
              <input {...field('badge')} className={INPUT_CLASS} />
            </FormField>
            <FormField label="HSN Code" error={formErrors.hsnCode}>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                pattern="[0-9]{8}"
                title="Enter exactly 8 numeric digits or leave blank"
                value={form.hsnCode ?? ''}
                onChange={(event) => {
                  const hsnCode = event.target.value.replace(/[^0-9]/g, '').slice(0, 8)
                  setForm((current) => ({ ...current, hsnCode }))
                }}
                className={INPUT_CLASS}
              />
            </FormField>
            <FormField label="Description" required error={formErrors.description} wide>
              <textarea required {...field('description')} className={`${INPUT_CLASS} min-h-24 py-3`} />
            </FormField>

            <FormSectionTitle title="Category & Subcategory" />
            <FormField label="Category" required error={formErrors.category}>
              <SelectMenu
                value={form.categoryId}
                onChange={(categoryId) => {
                  const chosen = managedCategories.find((item) => String(item.id) === String(categoryId))
                  setForm((current) => ({
                    ...current,
                    categoryId,
                    category: chosen?.name || '',
                    subcategoryId: '',
                    subcategory: '',
                  }))
                }}
                options={categoryOptions}
                placeholder="Select Category"
                required
                ariaLabel="Product category"
                buttonClassName={INPUT_CLASS}
              />
            </FormField>
            <FormField label="Subcategory" required error={formErrors.subcategory}>
              <SelectMenu
                value={form.subcategoryId}
                onChange={(subcategoryId) => {
                  const chosen = managedSubcategories.find((item) => String(item.id) === String(subcategoryId))
                  setForm((current) => ({
                    ...current,
                    subcategoryId,
                    subcategory:
                      chosen?.name ||
                      (subcategoryId === LEGACY_SUBCATEGORY_VALUE ? current.subcategory : ''),
                  }))
                }}
                options={subcategoryOptions}
                placeholder="Select Subcategory"
                required
                ariaLabel="Product subcategory"
                buttonClassName={INPUT_CLASS}
                disabled={!selectedCategory}
              />
            </FormField>

            <FormSectionTitle title="Pricing & Inventory" />
            <FormField label="Selling price (excluding GST)" required error={formErrors.price}>
              <AffixedInput prefix="₹">
                <input
                  required
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  step="0.01"
                  value={form.price}
                  onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
                  className={AFFIXED_INPUT_CLASS}
                />
              </AffixedInput>
            </FormField>
            <FormField label="Product GST (%)" required error={formErrors.taxRate}>
              <input required type="number" min="0" max="100" step="0.01" {...field('taxRate')} className={INPUT_CLASS} />
            </FormField>
            <FormField label="Stock" required error={formErrors.stock}>
              <input required type="number" min="0" step="1" {...field('stock')} className={INPUT_CLASS} />
            </FormField>
            <FormField label="Minimum Order Quantity (MOQ)" required error={formErrors.minimumOrderQuantity}>
              <SelectMenu
                value={Number(form.minimumOrderQuantity)}
                onChange={(minimumOrderQuantity) => setForm((current) => ({ ...current, minimumOrderQuantity }))}
                options={MINIMUM_ORDER_QUANTITY_OPTIONS.map((quantity) => ({
                  value: quantity,
                  label: String(quantity),
                }))}
                required
                ariaLabel="Minimum Order Quantity"
                buttonClassName={INPUT_CLASS}
              />
            </FormField>
            <FormField label="Low stock threshold" required>
              <input required type="number" min="0" {...field('lowStockThreshold')} className={INPUT_CLASS} />
            </FormField>

            <BulkPricingEditor
              enabled={form.enableBulkPricing}
              tiers={form.pricingTiers || EMPTY_LIST}
              error={formErrors.pricingTiers}
              setForm={setForm}
            />

            <FormSectionTitle title="Images" />
            <ProductImagesField
              existingImages={existingImages}
              selectedImages={selectedImages}
              imagePreviews={imagePreviews}
              onSelect={selectImages}
              onRemoveExisting={removeExistingImage}
              onRemoveSelected={removeSelectedImage}
            />

            <FormSectionTitle title="Technical Specifications" />
            <FormField
              label="Model Number"
              required
              error={formErrors.modelNumber}
              warning={duplicateModelNumberWarning}
              hint="NA and N/A may be reused for local products."
            >
              <input
                required
                value={form.modelNumber || ''}
                onChange={(event) => {
                  setForm((current) => ({ ...current, modelNumber: event.target.value }))
                  setFormErrors((current) => {
                    const next = { ...current }
                    delete next.modelNumber
                    return next
                  })
                }}
                className={INPUT_CLASS}
              />
            </FormField>
            <FormField label="Technical Specifications (comma separated)" required error={formErrors.specs} wide>
              <textarea required {...field('specs')} className={`${INPUT_CLASS} min-h-20 py-3`} />
            </FormField>

            <FormSectionTitle title="Shipping" />
            <FormField label="Weight">
              <input {...field('weight')} placeholder="For example, 1.2 kg" className={INPUT_CLASS} />
            </FormField>
            <FormField label="Dimensions">
              <input {...field('dimensions')} placeholder="L × W × H" className={INPUT_CLASS} />
            </FormField>
            <FormField label="Delivery information" wide>
              <textarea {...field('deliveryInformation')} className={`${INPUT_CLASS} min-h-20 py-3`} />
            </FormField>

            <FormSectionTitle title="Warranty" />
            <FormField label="Warranty details" wide>
              <input {...field('warranty')} className={INPUT_CLASS} />
            </FormField>

            <FormSectionTitle title="Return & Replacement Policy" />
            <FormField label="Policy" required error={formErrors.returnPolicyType}>
              <SelectMenu
                value={form.returnPolicyType}
                onChange={(returnPolicyType) => setForm((current) => ({
                  ...current,
                  returnPolicyType,
                }))}
                options={RETURN_POLICY_OPTIONS}
                required
                ariaLabel="Return and replacement policy"
                buttonClassName={INPUT_CLASS}
              />
            </FormField>
            <FormField label="Policy conditions" error={formErrors.customReturnPolicyConditions} wide>
              <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs font-bold text-slate-700">
                <input
                  type="checkbox"
                  checked={form.useCustomReturnPolicyConditions}
                  onChange={(event) => {
                    const useCustomReturnPolicyConditions = event.target.checked
                    setForm((current) => ({
                      ...current,
                      useCustomReturnPolicyConditions,
                      customReturnPolicyConditions: useCustomReturnPolicyConditions &&
                        !current.customReturnPolicyConditions
                        ? selectedReturnPolicy.conditions
                        : current.customReturnPolicyConditions,
                    }))
                    setFormErrors((current) => {
                      const next = { ...current }
                      delete next.customReturnPolicyConditions
                      return next
                    })
                  }}
                  className="mt-0.5 size-4 shrink-0 accent-[#397a4a]"
                />
                <span>
                  Use Custom Conditions
                  <span className="mt-1 block text-[9px] font-semibold leading-4 text-slate-400">
                    This changes the descriptive conditions only. The selected policy type,
                    eligibility period and applicable consumer rights still apply.
                  </span>
                </span>
              </label>
              {form.useCustomReturnPolicyConditions ? (
                <textarea
                  required
                  maxLength={2000}
                  value={form.customReturnPolicyConditions}
                  onChange={(event) => {
                    setForm((current) => ({
                      ...current,
                      customReturnPolicyConditions: event.target.value,
                    }))
                    setFormErrors((current) => {
                      const next = { ...current }
                      delete next.customReturnPolicyConditions
                      return next
                    })
                  }}
                  className={`${INPUT_CLASS} mt-3 min-h-28 py-3`}
                  aria-label="Custom return or replacement policy conditions"
                />
              ) : (
                <div className="mt-3 min-h-20 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
                  {selectedReturnPolicy.conditions}
                </div>
              )}
              <div className="mt-3 min-h-20 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600">
                {selectedReturnPolicy.days > 0 && (
                  <strong className="mb-1 block text-slate-800">
                    Eligible for {selectedReturnPolicy.days} days
                  </strong>
                )}
                {CUSTOMER_RIGHTS_NOTICE}
              </div>
              <span className="mt-1.5 block text-[8px] font-bold text-slate-400">
                {form.useCustomReturnPolicyConditions
                  ? 'Custom conditions are stored on this product. Eligibility and consumer rights cannot be overridden.'
                  : 'Conditions and eligibility are managed centrally in Admin Settings.'}
              </span>
            </FormField>

            <button
              type="submit"
              disabled={saving}
              className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#397a4a] text-xs font-extrabold text-white transition hover:bg-[#2f663d] disabled:cursor-wait disabled:opacity-60 sm:col-span-2"
            >
              <Check size={16} />{' '}
              {saving ? 'Saving to Firestore…' : editingProduct ? 'Save product changes' : 'Publish product'}
            </button>
            {!editingProduct && (
              <button
                type="button"
                onClick={discardDraft}
                disabled={saving}
                className="h-11 rounded-full border border-red-200 bg-white text-[10px] font-extrabold text-red-600 transition hover:bg-red-50 disabled:opacity-60 sm:col-span-2"
              >
                Discard Draft
              </button>
            )}
          </div>
        </form>
      </Modal>

      {/* ==================== Delete confirmation ==================== */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={closeDeleteConfirmation}
        eyebrow="Confirm deletion"
        title="Delete product?"
        maxWidth="max-w-md"
      >
        <div className="p-5 sm:p-7">
          <p className="text-sm font-bold leading-6 text-slate-700">
            Are you sure you want to delete{' '}
            <span className="text-slate-950">{deleteTarget?.name}</span>?
          </p>
          <p className="mt-2 text-[10px] font-semibold leading-5 text-slate-500">
            This permanently removes the product and its uploaded images. This action cannot be undone.
          </p>
          {deleteError && (
            <p role="alert" className="mt-4 rounded-2xl bg-red-50 px-4 py-3 text-[10px] font-bold text-red-700">
              {deleteError}
            </p>
          )}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              disabled={deleting}
              onClick={closeDeleteConfirmation}
              className="h-11 rounded-full border border-slate-200 bg-white px-5 text-[10px] font-extrabold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deleting}
              onClick={confirmDeleteProduct}
              className="flex h-11 items-center justify-center gap-2 rounded-full bg-red-600 px-5 text-[10px] font-extrabold text-white transition hover:bg-red-700 disabled:cursor-wait disabled:opacity-60"
            >
              <Trash2 size={14} /> {deleting ? 'Deleting…' : 'Delete product'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
