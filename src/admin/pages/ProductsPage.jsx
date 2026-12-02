import { useEffect, useRef, useState } from 'react'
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
  isValidDecimalInput,
  isValidHsnCode,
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
  getDefaultReturnPolicyConditions,
  RETURN_POLICY_OPTIONS,
  RETURN_POLICY_TYPES,
} from '../../utils/productReturnPolicy'
import {
  clearAddProductDraft,
  loadAddProductDraft,
  saveAddProductDraft,
} from '../utils/addProductDraft'

const blankProduct = {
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
  returnPolicyDays: 7,
  returnPolicyConditions: '',
}

const parseList = (value) =>
  String(value || '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)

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

const LEGACY_SUBCATEGORY_VALUE = '__legacy_subcategory__'

const convertProductToGstExclusive = (product = {}) => {
  const convertedProduct = {
    ...product,
    // The value stored in Firestore is the admin-entered, GST-exclusive selling
    // price. Never reverse-calculate it when an older record lacks model flags.
    price: parsePrice(product.price),
    pricingTiers: (product.pricingTiers || []).map((tier) => ({
      ...tier,
      unitPrice: parsePrice(tier.unitPrice),
    })),
    variants: (product.variants || []).map((variant) => {
      const converted = {
        ...variant,
        price: parsePrice(variant.price),
      }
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

const createDuplicateProduct = (product) => {
  const duplicateId = Date.now()
  const duplicate = {
    ...convertProductToGstExclusive(product),
    id: duplicateId,
    name: `${product.name} Copy`,
    sku: product.sku || '',
    technicalSpecifications: [],
    customSpecifications: [],
    variants: [],
    createdAt: new Date().toISOString().slice(0, 10),
    featured: false,
    enabled: false,
  }
  if (
    !duplicate.returnPolicy ||
    typeof duplicate.returnPolicy !== 'object' ||
    !RETURN_POLICY_OPTIONS.some((option) => option.value === duplicate.returnPolicy.type)
  ) {
    delete duplicate.returnPolicy
  }
  return duplicate
}

export default function ProductsPage({
  products = [],
  categories: managedCategories = [],
  subcategories: managedSubcategories = [],
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  searchQuery = '',
  loading = false,
  loadError = '',
  returnPolicyDefaults = {},
}) {
  const categoryOptions = managedCategories.map((category) => ({
    value: String(category.id),
    label: category.name,
  }))
  const [category, setCategory] = useState('All')
  const [viewMode, setViewMode] = useState('table')
  const [creatingProduct, setCreatingProduct] = useState(false)
  const [editingProduct, setEditingProduct] = useState(null)
  const [form, setForm] = useState(blankProduct)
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
  const submitInProgress = useRef(false)
  const draftPersistenceDisabled = useRef(false)
  const draftStateRef = useRef({
    creatingProduct,
    editingProduct,
    form,
    selectedImages,
  })
  draftStateRef.current = {
    creatingProduct,
    editingProduct,
    form,
    selectedImages,
  }
  const selectedCategory = categoryForProduct(form, managedCategories)
  const selectedSubcategory = managedSubcategories.find(
    (subcategory) =>
      String(subcategory.id) === String(form.subcategoryId) &&
      String(subcategory.categoryId) === String(selectedCategory?.id),
  )
  const subcategoryOptions = [
    ...(form.subcategory && !form.subcategoryId
      ? [
          {
            value: LEGACY_SUBCATEGORY_VALUE,
            label: `${form.subcategory} (legacy)`,
          },
        ]
      : []),
    ...subcategoriesForCategory(
      managedSubcategories,
      selectedCategory?.id,
    ).map((subcategory) => ({
      value: String(subcategory.id),
      label: subcategory.name,
    })),
  ]
  const productFormOpen = creatingProduct || Boolean(editingProduct)
  const generatedSkuPrefix = selectedCategory && selectedSubcategory
    ? `PC-${createSkuSegment(selectedCategory.name)}-${createSkuSegment(selectedSubcategory.name)}`
    : ''
  const categories = [
    'All',
    ...new Set(products.map((product) => product.category)),
  ]
  const filtered = products.filter(
    (product) =>
      (category === 'All' || product.category === category) &&
      (!searchQuery ||
        `${product.name} ${product.sku || ''} ${product.brand || ''} ${product.category} ${product.subcategory || ''}`
          .toLowerCase()
          .includes(searchQuery.toLowerCase())),
  )

  useEffect(
    () => () => imagePreviews.forEach((preview) => URL.revokeObjectURL(preview)),
    [imagePreviews],
  )

  useEffect(
    () => () => {
      const draft = draftStateRef.current
      if (
        draft.creatingProduct &&
        !draft.editingProduct &&
        !draftPersistenceDisabled.current
      ) {
        void saveAddProductDraft(draft.form, draft.selectedImages)
      }
    },
    [],
  )

  useEffect(() => {
    if (
      !draftReady ||
      !creatingProduct ||
      editingProduct ||
      draftPersistenceDisabled.current
    ) return undefined
    const timeout = window.setTimeout(() => {
      saveAddProductDraft(form, selectedImages).catch(() => {
        setDraftWarning('Draft saving is unavailable in this browser.')
      })
    }, 350)
    return () => window.clearTimeout(timeout)
  }, [draftReady, creatingProduct, editingProduct, form, selectedImages])

  const clearImageSelection = () => {
    setExistingImages([])
    setSelectedImages([])
    setImagePreviews([])
  }

  const selectImages = (event) => {
    const files = Array.from(event.target.files || [])
    const selectedKeys = new Set(
      selectedImages.map((file) =>
        [file.name, file.size, file.type, file.lastModified].join(':'),
      ),
    )
    const uniqueFiles = files.filter((file) => {
      const key = [file.name, file.size, file.type, file.lastModified].join(':')
      if (selectedKeys.has(key)) return false
      selectedKeys.add(key)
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
    setImagePreviews(nextImages.map((file) => URL.createObjectURL(file)))
    setFormErrors((current) => {
      const next = { ...current }
      delete next.images
      return next
    })
  }

  const removeSelectedImage = (imageIndex) => {
    const remainingImages = selectedImages.filter((_, index) => index !== imageIndex)
    setSelectedImages(remainingImages)
    setImagePreviews(remainingImages.map((file) => URL.createObjectURL(file)))
  }

  const removeExistingImage = (imageIndex) => {
    setExistingImages((current) =>
      current.filter((_, index) => index !== imageIndex),
    )
  }

  const openAdd = () => {
    const defaultConditions = getDefaultReturnPolicyConditions(
      returnPolicyDefaults,
      blankProduct.returnPolicyType,
    )
    draftPersistenceDisabled.current = false
    setDraftReady(false)
    clearImageSelection()
    setEditingProduct(null)
    setForm({
      ...blankProduct,
      returnPolicyConditions: defaultConditions,
    })
    setFormErrors({})
    setSaveError('')
    setDraftWarning('')
    setCreatingProduct(true)
    loadAddProductDraft()
      .then((draft) => {
        if (!draft) return
        setForm((current) => {
          const restored = { ...current, ...draft.form }
          return {
            ...restored,
            returnPolicyConditions:
              String(restored.returnPolicyConditions || '').trim() ||
              getDefaultReturnPolicyConditions(
                returnPolicyDefaults,
                restored.returnPolicyType,
              ),
          }
        })
        setSelectedImages(draft.files)
        setImagePreviews(draft.files.map((file) => URL.createObjectURL(file)))
        if (draft.imageRestoreError) setDraftWarning(draft.imageRestoreError)
      })
      .catch(() => {
        setDraftWarning('The saved product draft could not be restored.')
      })
      .finally(() => {
        setDraftReady(true)
      })
  }
  const openEdit = (product) => {
    const normalizedProduct = normalizeProductTaxonomy(
      product,
      managedCategories,
      managedSubcategories,
    )
    const exclusiveProduct = convertProductToGstExclusive(normalizedProduct)
    const storedReturnPolicy = product.returnPolicy
    const returnPolicyType =
      typeof storedReturnPolicy === 'object' && storedReturnPolicy?.type
        ? storedReturnPolicy.type
        : blankProduct.returnPolicyType
    const returnPolicyConditions =
      typeof storedReturnPolicy === 'string'
        ? storedReturnPolicy
        : storedReturnPolicy?.conditions
    clearImageSelection()
    setEditingProduct(product)
    const productImages = Array.isArray(product.images) && product.images.length
      ? product.images.filter(Boolean)
      : [product.image].filter(Boolean)
    const imageStoragePaths = Array.isArray(product.imageStoragePaths)
      ? product.imageStoragePaths
      : []
    const thumbnails = Array.isArray(product.thumbnails)
      ? product.thumbnails
      : []
    const thumbnailStoragePaths = Array.isArray(product.thumbnailStoragePaths)
      ? product.thumbnailStoragePaths
      : []
    const storagePathOffset = Math.max(0, productImages.length - imageStoragePaths.length)
    setExistingImages(productImages.map((url, index) => ({
      url,
      path: imageStoragePaths[index - storagePathOffset] || '',
      thumbnail: thumbnails[index] || url,
      thumbnailPath: thumbnailStoragePaths[index] || '',
    })))
    setForm({
      ...blankProduct,
      ...exclusiveProduct,
      returnPolicyType,
      returnPolicyDays: returnPolicyType === RETURN_POLICY_TYPES.NON_RETURNABLE
        ? 0
        : storedReturnPolicy?.days ?? blankProduct.returnPolicyDays,
      returnPolicyConditions:
        String(returnPolicyConditions || '').trim() ||
        getDefaultReturnPolicyConditions(returnPolicyDefaults, returnPolicyType),
      price: exclusiveProduct.price || '',
      enableBulkPricing: Boolean(product.enableBulkPricing),
      pricingTiers: Array.isArray(product.pricingTiers)
        ? exclusiveProduct.pricingTiers.map((tier) => ({
            minQty: tier.minQty,
            unitPrice: tier.unitPrice,
          }))
        : [],
      subcategoryId:
        normalizedProduct.subcategoryId ||
        (normalizedProduct.subcategory ? LEGACY_SUBCATEGORY_VALUE : ''),
      specs: Array.isArray(product.specs)
        ? product.specs.join(', ')
        : String(product.specs || ''),
    })
    setFormErrors({})
    setSaveError('')
  }
  const closeProductForm = () => {
    if (
      creatingProduct &&
      !editingProduct &&
      !draftPersistenceDisabled.current
    ) {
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
      setForm(blankProduct)
      setFormErrors({})
      setSaveError('')
      setDraftWarning('')
      setCreatingProduct(false)
    } catch (error) {
      setDraftWarning(error.message || 'Unable to discard the saved draft.')
    }
  }
  const validateForm = () => {
    const errors = {}
    if (form.name.trim().length < 3)
      errors.name = 'Enter at least 3 characters.'
    if (!form.brand.trim()) errors.brand = 'Brand is required.'
    if (form.hsnCode.trim() && !isValidHsnCode(form.hsnCode))
      errors.hsnCode = 'Enter exactly 8 numeric digits.'
    if (!selectedCategory) errors.category = 'Select a valid category.'
    if (!form.subcategoryId) {
      errors.subcategory = 'Select a subcategory.'
    } else if (
      form.subcategoryId !== LEGACY_SUBCATEGORY_VALUE &&
      !selectedSubcategory
    ) {
      errors.subcategory = 'Select a subcategory from the chosen category.'
    }
    if (form.description.trim().length < 20)
      errors.description = 'Enter at least 20 characters.'
    if (!isValidDecimalInput(form.price, { allowZero: false }))
      errors.price = 'Enter a positive INR amount with no more than 2 decimal places.'
    if (!Number.isInteger(Number(form.stock)) || Number(form.stock) < 0)
      errors.stock = 'Stock must be a non-negative whole number.'
    if (!MINIMUM_ORDER_QUANTITY_OPTIONS.includes(Number(form.minimumOrderQuantity)))
      errors.minimumOrderQuantity = 'Select a valid minimum order quantity.'
    if (!form.modelNumber.trim()) errors.modelNumber = 'Model number is required.'
    if (!parseList(form.specs).length)
      errors.specs = 'Add at least one technical specification.'
    if (
      !Number.isInteger(Number(form.lowStockThreshold)) ||
      Number(form.lowStockThreshold) < 0
    )
      errors.lowStockThreshold =
        'Threshold must be a non-negative whole number.'
    if (!isValidDecimalInput(form.taxRate) || Number(form.taxRate) > 100)
      errors.taxRate = 'Tax must be between 0 and 100 with no more than 2 decimal places.'
    if (!RETURN_POLICY_OPTIONS.some((option) => option.value === form.returnPolicyType))
      errors.returnPolicyType = 'Select a valid return or replacement policy.'
    if (
      form.returnPolicyType !== RETURN_POLICY_TYPES.NON_RETURNABLE &&
      (!Number.isInteger(Number(form.returnPolicyDays)) ||
        Number(form.returnPolicyDays) < 1 ||
        Number(form.returnPolicyDays) > 365)
    )
      errors.returnPolicyDays = 'Enter a policy period between 1 and 365 days.'
    if (!form.returnPolicyConditions.trim())
      errors.returnPolicyConditions = 'Enter the applicable policy conditions.'
    else if (form.returnPolicyConditions.trim().length > 2000)
      errors.returnPolicyConditions = 'Policy conditions must be 2,000 characters or fewer.'
    if (selectedImages.length + existingImages.length < MIN_PRODUCT_IMAGES)
      errors.images = 'Select at least one product image.'
    if (selectedImages.length + existingImages.length > MAX_PRODUCT_IMAGES)
      errors.images = `Select between 1 and ${MAX_PRODUCT_IMAGES} images per product.`
    const invalidImage = selectedImages.find(
      (file) =>
        !PRODUCT_IMAGE_TYPES.includes(file.type) ||
        file.size > MAX_PRODUCT_IMAGE_SIZE,
    )
    if (invalidImage)
      errors.images = PRODUCT_IMAGE_TYPES.includes(invalidImage.type)
        ? `${invalidImage.name} must be smaller than 20 MB.`
        : `${invalidImage.name} must be a JPG, PNG, or WebP image.`
    if (
      editingProduct &&
      form.sku.trim() &&
      !/^PC-[A-Z0-9]{3}-[A-Z0-9]{3}(?:-[0-9]{6})?$/i.test(form.sku.trim()) &&
      form.sku.trim() !== String(editingProduct?.sku || '').trim()
    ) {
      errors.sku = 'Use PC-XXX-YYY; the six-digit sequence is generated automatically.'
    }
    if (editingProduct && form.sku.trim() && !errors.sku) {
      const conflict = findSkuSequenceConflict(
        form.sku,
        products,
        editingProduct.id,
      )
      if (conflict) {
        const sequence = formatSkuSequence(extractSkuSequence(form.sku))
        errors.sku = `Sequence ${sequence} is already used by ${conflict.sku}.`
      }
    }
    const bulkPricingError = validatePricingTiers(form.pricingTiers, form.enableBulkPricing)
    if (bulkPricingError) {
      errors.pricingTiers = bulkPricingError
    }
    return errors
  }
  const submit = async (event) => {
    event.preventDefault()
    if (saving || submitInProgress.current) return
    const nextErrors = validateForm()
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
        (form.subcategoryId === LEGACY_SUBCATEGORY_VALUE
          ? form.subcategory
          : ''),
      price: roundToTwoDecimals(form.price),
      pricingModel: GST_EXCLUSIVE_PRICING_MODEL,
      priceIncludesTax: false,
      stock: Number(form.stock),
      minimumOrderQuantity: Number(form.minimumOrderQuantity),
      lowStockThreshold: Number(form.lowStockThreshold),
      enableBulkPricing: Boolean(form.enableBulkPricing),
      pricingTiers: form.enableBulkPricing
        ? normalizePricingTiers(form.pricingTiers)
        : [],
      taxRate: Number(form.taxRate),
      returnPolicy: {
        type: form.returnPolicyType,
        days: form.returnPolicyType === RETURN_POLICY_TYPES.NON_RETURNABLE
          ? 0
          : Number(form.returnPolicyDays),
        conditions: form.returnPolicyConditions.trim(),
        customerRights:
          editingProduct?.returnPolicy?.customerRights || CUSTOMER_RIGHTS_NOTICE,
      },
      rating: editingProduct?.rating ?? 0,
      reviewsCount: editingProduct?.reviewsCount ?? 0,
      // New product SKUs are derived from taxonomy and receive their global,
      // transaction-safe six-digit sequence in createProduct().
      sku: editingProduct ? form.sku.trim() || undefined : undefined,
      hsnCode: form.hsnCode.trim(),
      specs: parseList(form.specs),
      imageFiles: selectedImages,
      image: existingImages[0]?.url || '',
      images: existingImages.map((item) => item.url),
      imageStoragePaths: existingImages.map((item) => item.path || ''),
      thumbnail: existingImages[0]?.thumbnail || existingImages[0]?.url || '',
      thumbnails: existingImages.map((item) => item.thumbnail || item.url),
      thumbnailStoragePaths: existingImages.map(
        (item) => item.thumbnailPath || '',
      ),
      videos: [],
      featured: editingProduct?.featured ?? true,
      enabled: form.enabled !== false,
    }
    delete nextProduct.returnPolicyType
    delete nextProduct.returnPolicyDays
    delete nextProduct.returnPolicyConditions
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
          setDraftWarning(error.message || 'The product was saved, but the local draft could not be cleared.')
        }
        setForm(blankProduct)
        closeProductForm()
      }
    } catch (error) {
      setSaveError(error.message || 'Unable to save the product to Firestore.')
    } finally {
      submitInProgress.current = false
      setSaving(false)
    }
  }
  const duplicateProduct = async (product) => {
    setSaveError('')
    try {
      await onAddProduct(createDuplicateProduct(product))
    } catch (error) {
      setSaveError(error.message || 'Unable to duplicate the product.')
    }
  }
  const toggleProduct = async (product) => {
    setSaveError('')
    try {
      await onUpdateProduct({ ...product, enabled: product.enabled === false })
    } catch (error) {
      setSaveError(error.message || 'Unable to update the product.')
    }
  }
  const deleteProduct = (product) => {
    setDeleteError('')
    setDeleteTarget(product)
  }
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
      setDeleteError(error.message || 'Unable to delete the product.')
    } finally {
      setDeleting(false)
    }
  }
  const field = (key) => ({
    value: form[key] ?? '',
    onChange: (event) =>
      setForm((current) => ({ ...current, [key]: event.target.value })),
  })
  return (
    <div className="space-y-6">
      {productFormOpen && (
        <button type="button" onClick={closeProductForm} className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-4 text-[10px] font-extrabold text-slate-600 shadow-sm transition hover:bg-slate-950 hover:text-white">
          <ArrowLeft size={14} /> Back to Products
        </button>
      )}
      {!productFormOpen && <>
      <PageHeader
        eyebrow="Catalog management"
        title="All Products"
        description={`${filtered.length} products in view. Create products, update prices and specifications, and keep inventory healthy across the storefront.`}
        actions={
          <>
            <div className="flex rounded-full border border-slate-200 bg-white p-1 shadow-sm">
              <ViewButton
                active={viewMode === 'table'}
                onClick={() => setViewMode('table')}
                icon={List}
                label="Table"
              />
              <ViewButton
                active={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
                icon={LayoutGrid}
                label="Grid"
              />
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

      <div className="flex gap-2 overflow-x-auto pb-2">
        {categories.map((item) => {
          const count =
            item === 'All'
              ? products.length
              : products.filter((product) => product.category === item).length
          return (
            <button
              key={item}
              type="button"
              onClick={() => setCategory(item)}
              className={`flex shrink-0 items-center gap-2 rounded-full px-4 py-2.5 text-[9px] font-extrabold transition ${category === item ? 'bg-[#397a4a] text-white shadow-md' : 'border border-slate-200 bg-white text-slate-500 hover:border-[#75916f]'}`}
            >
              {item}
              <span
                className={`rounded-full px-1.5 py-0.5 text-[7px] ${category === item ? 'bg-white/15' : 'bg-slate-100'}`}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {(saveError || loadError || draftWarning) && <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-[10px] font-bold text-red-700">{saveError || loadError || draftWarning}</p>}

      {loading ? (
        <EmptyState title="Loading products" text="Fetching the latest catalog from Firestore." />
      ) : !filtered.length ? (
        <EmptyState title="No matching products" />
      ) : viewMode === 'grid' ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {filtered.map((product) => (
            <ProductGridCard
              key={product.id}
              product={product}
              onEdit={() => openEdit(product)}
              onDuplicate={() => duplicateProduct(product)}
              onToggle={() => toggleProduct(product)}
              onDelete={() => deleteProduct(product)}
            />
          ))}
        </div>
      ) : (
        <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left">
              <thead className="bg-[#f3f7f2]">
                <tr>
                  {[
                    'Product',
                    'Category',
                    'Price',
                    'Inventory',
                    'Rating',
                    'Actions',
                  ].map((head) => (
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
                  <ProductRow
                    key={product.id}
                    product={product}
                    onEdit={() => openEdit(product)}
                    onDuplicate={() => duplicateProduct(product)}
                    onToggle={() => toggleProduct(product)}
                    onDelete={() => deleteProduct(product)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </>}

      <Modal
        open={productFormOpen}
        onClose={closeProductForm}
        eyebrow={editingProduct ? 'Update catalog item' : 'Create catalog item'}
        title={editingProduct ? 'Edit product' : 'Add new product'}
        maxWidth="max-w-4xl"
        inline
      >
        <form
          onSubmit={submit}
          className="grid gap-5 p-5 sm:p-7 lg:grid-cols-[260px_minmax(0,1fr)]"
        >
          <div>
            <p className="mb-2 text-[9px] font-extrabold uppercase tracking-wider text-slate-400">
              Live preview
            </p>
            <div className="overflow-hidden rounded-[24px] bg-white p-2 shadow-sm">
              {existingImages[0]?.url || imagePreviews[0] ? <img
                  src={existingImages[0]?.url || imagePreviews[0]}
                  alt="Product preview"
                  className="aspect-square size-full rounded-[19px] object-cover"
                /> : <div className="grid aspect-square size-full place-items-center rounded-[19px] bg-slate-100 text-[9px] font-bold text-slate-400">Image preview</div>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {String(form.specs)
                .split(',')
                .map(
                  (spec) =>
                    spec.trim() && (
                      <span
                        key={spec}
                        className="rounded-full bg-[#e4f1e7] px-2.5 py-1.5 text-[8px] font-bold text-[#397a4a]"
                      >
                        {spec.trim()}
                      </span>
                    ),
                )}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {(saveError || Object.keys(formErrors).length > 0) && (
              <div role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-[9px] font-bold text-red-700 sm:col-span-2">
                {saveError || `Please correct: ${Object.values(formErrors).join(' ')}`}
              </div>
            )}
            <FormSectionTitle title="Basic Information" />
            <FormField label="Product name" required error={formErrors.name} wide>
              <input required {...field('name')} className={inputClass} />
            </FormField>
            <FormField
              label={editingProduct ? 'SKU' : 'SKU (automatic)'}
              error={formErrors.sku}
              hint={editingProduct
                ? 'Enter the complete SKU to change its sequence, or enter only PC-XXX-YYY to preserve the current sequence.'
                : 'The next global six-digit count is detected and allocated when this product is saved.'}
            >
              {editingProduct ? (
                <input {...field('sku')} className={inputClass} />
              ) : (
                <input
                  readOnly
                  value={generatedSkuPrefix ? `${generatedSkuPrefix}-######` : ''}
                  placeholder="Select a category and subcategory"
                  aria-label="Automatically generated SKU"
                  className={`${inputClass} cursor-not-allowed bg-slate-50 font-mono text-slate-600`}
                />
              )}
            </FormField>
            <FormField label="Brand" required error={formErrors.brand}>
              <input required {...field('brand')} className={inputClass} />
            </FormField>
            <FormField label="Badge">
              <input {...field('badge')} className={inputClass} />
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
                className={inputClass}
              />
            </FormField>
            <FormField label="Description" required error={formErrors.description} wide>
              <textarea
                required
                {...field('description')}
                className={`${inputClass} min-h-24 py-3`}
              />
            </FormField>

            <FormSectionTitle title="Category & Subcategory" />
            <FormField label="Category" required error={formErrors.category}>
              <SelectMenu
                value={form.categoryId}
                onChange={(categoryId) => {
                  const category = managedCategories.find(
                    (item) => String(item.id) === String(categoryId),
                  )
                  setForm((current) => ({
                    ...current,
                    categoryId,
                    category: category?.name || '',
                    subcategoryId: '',
                    subcategory: '',
                  }))
                }}
                options={categoryOptions}
                placeholder="Select Category"
                required
                ariaLabel="Product category"
                buttonClassName={inputClass}
              />
            </FormField>
            <FormField label="Subcategory" required error={formErrors.subcategory}>
              <SelectMenu
                value={form.subcategoryId}
                onChange={(subcategoryId) => {
                  const subcategory = managedSubcategories.find(
                    (item) => String(item.id) === String(subcategoryId),
                  )
                  setForm((current) => ({
                    ...current,
                    subcategoryId,
                    subcategory:
                      subcategory?.name ||
                      (subcategoryId === LEGACY_SUBCATEGORY_VALUE
                        ? current.subcategory
                        : ''),
                  }))
                }}
                options={subcategoryOptions}
                placeholder="Select Subcategory"
                required
                ariaLabel="Product subcategory"
                buttonClassName={inputClass}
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
                  className={affixedInputClass}
                />
              </AffixedInput>
            </FormField>
            <FormField label="Product GST (%)" required error={formErrors.taxRate}>
              <input required type="number" min="0" max="100" step="0.01" {...field('taxRate')} className={inputClass} />
            </FormField>

            <FormField label="Stock" required error={formErrors.stock}>
              <input
                required
                type="number"
                min="0"
                step="1"
                {...field('stock')}
                className={inputClass}
              />
            </FormField>
            <FormField label="Minimum Order Quantity (MOQ)" required error={formErrors.minimumOrderQuantity}>
              <SelectMenu
                value={Number(form.minimumOrderQuantity)}
                onChange={(minimumOrderQuantity) => setForm((current) => ({
                  ...current,
                  minimumOrderQuantity,
                }))}
                options={MINIMUM_ORDER_QUANTITY_OPTIONS.map((quantity) => ({
                  value: quantity,
                  label: String(quantity),
                }))}
                required
                ariaLabel="Minimum Order Quantity"
                buttonClassName={inputClass}
              />
            </FormField>
            <FormField label="Low stock threshold" required>
              <input required type="number" min="0" {...field('lowStockThreshold')} className={inputClass} />
            </FormField>

            <div className="sm:col-span-2 rounded-2xl border border-slate-200 bg-[#fbfdfb] p-4 space-y-4">
              <label className="flex items-center gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(form.enableBulkPricing)}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setForm((current) => {
                      const currentTiers = current.pricingTiers || []
                      const nextTiers = checked && currentTiers.length === 0
                        ? getDefaultSamplePricingTiers(current.price)
                        : currentTiers
                      return {
                        ...current,
                        enableBulkPricing: checked,
                        pricingTiers: nextTiers,
                      }
                    })
                  }}
                  className="size-5 rounded border-slate-300 text-[#397a4a]"
                />
                <div>
                  <strong className="block text-xs font-extrabold text-slate-900">
                    Enable Bulk Pricing / Quantity Pricing
                  </strong>
                  <span className="text-[10px] text-slate-500 font-medium">
                    Automatically lower unit price based on purchase quantity thresholds.
                  </span>
                </div>
              </label>

              {form.enableBulkPricing && (
                <div className="mt-3 space-y-3 border-t border-slate-200/80 pt-3">
                  {formErrors.pricingTiers && (
                    <p className="rounded-xl bg-red-50 px-3 py-2 text-[10px] font-bold text-red-700">
                      {formErrors.pricingTiers}
                    </p>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                      Quantity Pricing Tiers
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          pricingTiers: getDefaultSamplePricingTiers(current.price),
                        }))
                      }
                      className="text-[10px] font-bold text-[#397a4a] hover:underline"
                    >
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
                        {(form.pricingTiers || []).map((tier, index) => (
                          <tr key={index}>
                            <td className="p-2">
                              <input
                                type="number"
                                min="1"
                                value={tier.minQty}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setForm((current) => ({
                                    ...current,
                                    pricingTiers: current.pricingTiers.map((t, i) =>
                                      i === index ? { ...t, minQty: val } : t,
                                    ),
                                  }))
                                }}
                                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none"
                                placeholder="Min quantity (e.g. 10)"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                value={tier.unitPrice}
                                onChange={(e) => {
                                  const val = e.target.value
                                  setForm((current) => ({
                                    ...current,
                                    pricingTiers: current.pricingTiers.map((t, i) =>
                                      i === index ? { ...t, unitPrice: val } : t,
                                    ),
                                  }))
                                }}
                                className="h-9 w-full rounded-xl border border-slate-200 px-3 text-xs outline-none"
                                placeholder="Unit price (e.g. 37.64)"
                              />
                            </td>
                            <td className="p-2 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setForm((current) => ({
                                    ...current,
                                    pricingTiers: current.pricingTiers.filter((_, i) => i !== index),
                                  }))
                                }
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
                    onClick={() =>
                      setForm((current) => {
                        const lastQty = Number(current.pricingTiers?.[current.pricingTiers.length - 1]?.minQty || 1)
                        const nextQty = lastQty < 10 ? 10 : lastQty < 100 ? 100 : lastQty < 500 ? 500 : lastQty + 500
                        return {
                          ...current,
                          pricingTiers: [
                            ...(current.pricingTiers || []),
                            { minQty: nextQty, unitPrice: '' },
                          ],
                        }
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-[10px] font-extrabold text-[#397a4a] hover:bg-[#e4f1e7] transition"
                  >
                    <Plus size={13} /> Add Price Tier
                  </button>
                </div>
              )}
            </div>

            <FormSectionTitle title="Images" />
            <FormField label="Product images" required wide>
              <input
                type="file"
                accept={PRODUCT_IMAGE_TYPES.join(',')}
                multiple
                onClick={(event) => {
                  event.currentTarget.value = ''
                }}
                onChange={selectImages}
                className={`${inputClass} py-2 file:mr-3 file:rounded-full file:border-0 file:bg-[#e4f1e7] file:px-3 file:py-1.5 file:text-[9px] file:font-extrabold file:text-[#397a4a]`}
              />
              <span className="mt-1.5 block text-[8px] font-bold text-slate-400">
                JPG, PNG or WebP · minimum 1 and maximum {MAX_PRODUCT_IMAGES} images per product · 20 MB each. Images are optimized automatically.
                {existingImages.length + selectedImages.length
                  ? ` ${existingImages.length + selectedImages.length} selected or uploaded.`
                  : ''}
              </span>
              {!!(existingImages.length || selectedImages.length) && (
                <ul className="mt-3 space-y-2">
                  {existingImages.map((item, index) => {
                    const label = imageLabel(item.path, item.url, index)
                    return (
                      <li
                        key={`${item.url}-${index}`}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <img src={item.url} alt="" className="size-9 shrink-0 rounded-xl object-cover" />
                          <span title={label} className="min-w-0 truncate text-[9px] font-bold text-slate-600">
                            {label}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeExistingImage(index)}
                          aria-label={`Remove ${label}`}
                          className="grid size-7 shrink-0 place-items-center rounded-full bg-red-50 text-red-500 transition hover:bg-red-100"
                        >
                          <X size={13} />
                        </button>
                      </li>
                    )
                  })}
                  {selectedImages.map((file, index) => (
                    <li
                      key={`${file.name}-${file.lastModified}-${index}`}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <img src={imagePreviews[index]} alt="" className="size-9 shrink-0 rounded-xl object-cover" />
                        <span title={file.webkitRelativePath || file.name} className="min-w-0 truncate text-[9px] font-bold text-slate-600">
                          {file.webkitRelativePath || file.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSelectedImage(index)}
                        aria-label={`Remove ${file.name}`}
                        className="grid size-7 shrink-0 place-items-center rounded-full bg-red-50 text-red-500 transition hover:bg-red-100"
                      >
                        <X size={13} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </FormField>

            <FormSectionTitle title="Technical Specifications" />
            <FormField label="Model Number" required error={formErrors.modelNumber}>
              <input required {...field('modelNumber')} className={inputClass} />
            </FormField>
            <FormField label="Technical Specifications (comma separated)" required error={formErrors.specs} wide>
              <textarea
                required
                {...field('specs')}
                className={`${inputClass} min-h-20 py-3`}
              />
            </FormField>
            <FormSectionTitle title="Shipping" />
            <FormField label="Weight">
              <input {...field('weight')} placeholder="For example, 1.2 kg" className={inputClass} />
            </FormField>
            <FormField label="Dimensions">
              <input {...field('dimensions')} placeholder="L × W × H" className={inputClass} />
            </FormField>
            <FormField label="Delivery information" wide>
              <textarea {...field('deliveryInformation')} className={`${inputClass} min-h-20 py-3`} />
            </FormField>

            <FormSectionTitle title="Warranty" />
            <FormField label="Warranty details" wide>
              <input {...field('warranty')} className={inputClass} />
            </FormField>
            <FormSectionTitle title="Return & Replacement Policy" />
            <FormField label="Policy" required error={formErrors.returnPolicyType}>
              <SelectMenu
                value={form.returnPolicyType}
                onChange={(returnPolicyType) => setForm((current) => ({
                  ...current,
                  returnPolicyType,
                  returnPolicyDays: returnPolicyType === RETURN_POLICY_TYPES.NON_RETURNABLE
                    ? 0
                    : current.returnPolicyDays || 7,
                  returnPolicyConditions: getDefaultReturnPolicyConditions(
                    returnPolicyDefaults,
                    returnPolicyType,
                  ),
                }))}
                options={RETURN_POLICY_OPTIONS}
                required
                ariaLabel="Return and replacement policy"
                buttonClassName={inputClass}
              />
            </FormField>
            <FormField label="Applicable period (days)" required={form.returnPolicyType !== RETURN_POLICY_TYPES.NON_RETURNABLE} error={formErrors.returnPolicyDays}>
              <input
                type="number"
                min="1"
                max="365"
                step="1"
                disabled={form.returnPolicyType === RETURN_POLICY_TYPES.NON_RETURNABLE}
                {...field('returnPolicyDays')}
                className={inputClass}
              />
            </FormField>
            <FormField label="Conditions" required error={formErrors.returnPolicyConditions} wide>
              <textarea
                required
                maxLength={2000}
                {...field('returnPolicyConditions')}
                className={`${inputClass} min-h-20 py-3`}
              />
              <span className="mt-1.5 block text-[8px] font-bold text-slate-400">
                {CUSTOMER_RIGHTS_NOTICE}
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

const inputClass =
  'h-12 w-full rounded-2xl border border-slate-200 bg-white px-4 text-xs outline-none transition'
const affixedInputClass =
  'h-full min-w-0 flex-1 bg-transparent px-3 text-xs outline-none'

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
      <h4 className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#397a4a]">
        {title}
      </h4>
    </div>
  )
}
function FormField({ label, required = false, error = '', hint = '', wide, children }) {
  return (
    <label className={wide ? 'sm:col-span-2' : ''}>
      <span className="mb-2 block text-[9px] font-extrabold text-slate-500">
        {label}{required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </span>
      {children}
      {hint && !error && <span className="mt-1.5 block text-[9px] font-medium text-slate-400">{hint}</span>}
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
function ProductRow({ product, onEdit, onDuplicate, onToggle, onDelete }) {
  const lowStockThreshold = Number(product.lowStockThreshold ?? 10)
  const stockTone =
    product.stock <= lowStockThreshold
      ? 'bg-red-500'
      : product.stock <= lowStockThreshold * 2
        ? 'bg-amber-500'
        : 'bg-emerald-500'
  return (
    <tr className="transition hover:bg-[#fafcf9]">
      <td className="px-5 py-4">
        <div className="flex items-center gap-3">
          <img
            src={product.image}
            alt=""
            className="size-12 rounded-2xl object-cover"
          />
          <div className="min-w-0">
            <strong className="block max-w-64 truncate text-[10px] text-slate-900">
              {product.name}
            </strong>
            <span className="mt-0.5 block text-[8px] font-semibold text-slate-400">
              {product.sku || `PE-${String(product.id).padStart(4, '0')}`}
            </span>
            <div className="mt-1 flex flex-wrap gap-1">
              <span className="inline-flex rounded-full bg-[#e4f1e7] px-2 py-1 text-[7px] font-extrabold text-[#397a4a]">
                {product.badge}
              </span>
              {product.enabled === false && <span className="inline-flex rounded-full bg-slate-100 px-2 py-1 text-[7px] font-extrabold text-slate-500">Disabled</span>}
            </div>
          </div>
        </div>
      </td>
      <td className="px-5 py-4 text-[10px] font-bold text-slate-500">
        <span className="block">{product.category}</span>
        {product.subcategory && (
          <span className="mt-1 block text-[8px] font-semibold text-slate-400">
            {product.subcategory}
          </span>
        )}
      </td>
      <td className="px-5 py-4">
        <strong className="block text-xs text-slate-900">
          {getProductBasePrice(product)}
        </strong>
        <span className="text-[8px] text-slate-400">Excl. {Number(product.taxRate || 0)}% GST</span>
      </td>
      <td className="px-5 py-4">
        <p className="text-[9px] font-extrabold text-slate-700">
          {product.stock} units
        </p>
        <p className="mt-0.5 text-[7px] font-semibold text-slate-400">
          Low stock at {lowStockThreshold}
        </p>
        <div className="mt-2 h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${stockTone}`}
            style={{
              width: `${Math.min(100, Math.max(5, (product.stock / Math.max(1, lowStockThreshold * 3)) * 100))}%`,
            }}
          />
        </div>
      </td>
      <td className="px-5 py-4">
        {product.reviewsCount > 0 ? (
          <span className="flex items-center gap-1 text-[10px] font-extrabold text-slate-700">
            <Star size={12} className="fill-amber-400 text-amber-400" />
            {Number(product.rating || 0).toFixed(1)}
            <small className="font-semibold text-slate-400">
              ({product.reviewsCount})
            </small>
          </span>
        ) : (
          <span className="text-[10px] font-semibold text-slate-400">No reviews</span>
        )}
      </td>
      <td className="px-5 py-4">
        <div className="flex justify-end gap-2">
          <IconButton icon={Edit2} label="Edit" onClick={onEdit} />
          <IconButton icon={Copy} label="Duplicate" onClick={onDuplicate} />
          <IconButton
            icon={product.enabled === false ? Eye : EyeOff}
            label={product.enabled === false ? 'Enable' : 'Disable'}
            onClick={onToggle}
          />
          <IconButton icon={Trash2} label="Delete" onClick={onDelete} danger />
        </div>
      </td>
    </tr>
  )
}
function ProductGridCard({ product, onEdit, onDuplicate, onToggle, onDelete }) {
  const lowStock = product.stock <= Number(product.lowStockThreshold ?? 10)
  return (
    <article className="group overflow-hidden rounded-[26px] border border-slate-100 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl">
      <div className="relative overflow-hidden">
        <img
          src={product.image}
          alt={product.name}
          className="aspect-[4/3] size-full object-cover transition duration-500 group-hover:scale-105"
        />
        <span className="absolute left-3 top-3 rounded-full bg-white/90 px-3 py-1.5 text-[8px] font-extrabold text-slate-700 backdrop-blur">
          {product.enabled === false ? 'DISABLED' : product.badge}
        </span>
        <span
          className={`absolute bottom-3 right-3 rounded-full bg-white/90 px-2.5 py-1.5 text-[8px] font-extrabold backdrop-blur ${lowStock ? 'text-red-600' : 'text-emerald-700'}`}
        >
          {product.stock} in stock
        </span>
      </div>
      <div className="p-4">
        <p className="text-[8px] font-extrabold uppercase tracking-wider text-[#397a4a]">
          {product.category}{product.subcategory ? ` / ${product.subcategory}` : ''} · {product.sku || `PE-${String(product.id).padStart(4, '0')}`}
        </p>
        <h3 className="mt-2 min-h-10 line-clamp-2 text-xs font-extrabold leading-5 text-slate-900">
          {product.name}
        </h3>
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
            onClick={onEdit}
            className="flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#17251c] text-[9px] font-extrabold text-white hover:bg-[#397a4a]"
          >
            <Edit2 size={13} /> Edit
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            className="grid size-10 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-[#397a4a] hover:text-white"
            aria-label="Duplicate product"
          >
            <Copy size={14} />
          </button>
          <button
            type="button"
            onClick={onToggle}
            className="grid size-10 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-[#397a4a] hover:text-white"
            aria-label={product.enabled === false ? 'Enable product' : 'Disable product'}
          >
            {product.enabled === false ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="grid size-10 place-items-center rounded-full bg-red-50 text-red-600 hover:bg-red-600 hover:text-white"
            aria-label="Delete product"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>
    </article>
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
