import { memo, useCallback, useMemo, useState } from 'react'
import { Edit2, Eye, EyeOff, Plus, Tags, Trash2 } from 'lucide-react'
import SelectMenu from '../../components/ui/SelectMenu'
import { EmptyState, Modal, PageHeader, StatCard } from '../components/ui/AdminUI'
import {
  productBelongsToCategory,
  productBelongsToSubcategory,
} from '../../utils/catalogTaxonomy'

// =============================================================================
// Constants
// =============================================================================
// Stable default so memoized values aren't invalidated every render.
const EMPTY_LIST = []

const EMPTY_CATEGORY = { name: '', enabled: true }
const EMPTY_SUBCATEGORY = { name: '', enabled: true, categoryId: '' }

const CATEGORY_HEADINGS = ['Category', 'Products', 'Subcategories', 'Status', 'Actions']
const SUBCATEGORY_HEADINGS = ['Subcategory', 'Parent category', 'Products', 'Status', 'Actions']

const INPUT_CLASS = 'h-11 w-full rounded-2xl border border-slate-200 bg-white px-4 text-xs outline-none transition'
const FIELD_LABEL_CLASS = 'mb-2 block text-[9px] font-extrabold uppercase tracking-wider text-slate-400'
const ICON_BUTTON_CLASS = 'grid size-9 place-items-center rounded-full bg-slate-100 text-slate-500 hover:text-[#397a4a]'
const DELETE_BUTTON_CLASS = 'grid size-9 place-items-center rounded-full bg-red-50 text-red-500 hover:bg-red-100'
const ERROR_BANNER_CLASS = 'rounded-2xl bg-red-50 px-4 py-3 text-[10px] font-bold text-red-700'

// =============================================================================
// Presentational pieces
// =============================================================================
function DataTable({ headings, minWidthClass, children }) {
  return (
    <div className="overflow-hidden rounded-[28px] border border-slate-100 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <table className={`w-full ${minWidthClass} border-collapse text-left`}>
          <thead className="bg-[#f3f7f2]">
            <tr>
              {headings.map((head) => (
                <th
                  key={head}
                  className={`px-5 py-4 text-[8px] font-extrabold uppercase tracking-[0.14em] text-slate-500 ${head === 'Actions' ? 'text-right' : ''}`}
                >
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">{children}</tbody>
        </table>
      </div>
    </div>
  )
}

function StatusBadge({ disabled }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1.5 text-[8px] font-extrabold ${disabled ? 'bg-slate-100 text-slate-500' : 'bg-emerald-50 text-emerald-700'}`}>
      {disabled ? 'Disabled' : 'Enabled'}
    </span>
  )
}

function RowActions({ name, disabled, onToggle, onEdit, onDelete }) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onToggle} className={ICON_BUTTON_CLASS} aria-label={`${disabled ? 'Enable' : 'Disable'} ${name}`}>
        {disabled ? <Eye size={13} /> : <EyeOff size={13} />}
      </button>
      <button type="button" onClick={onEdit} className={ICON_BUTTON_CLASS} aria-label={`Edit ${name}`}>
        <Edit2 size={13} />
      </button>
      <button type="button" onClick={onDelete} className={DELETE_BUTTON_CLASS} aria-label={`Delete ${name}`}>
        <Trash2 size={13} />
      </button>
    </div>
  )
}

const CategoryRow = memo(function CategoryRow({
  category,
  productCount,
  subcategoryCount,
  onAddSubcategory,
  onToggle,
  onEdit,
  onDelete,
}) {
  const disabled = category.enabled === false
  return (
    <tr className="transition hover:bg-[#fafcf9]">
      <td className="px-5 py-4"><strong className="block text-[11px] text-slate-900">{category.name}</strong></td>
      <td className="px-5 py-4 text-[10px] font-extrabold text-slate-700">{productCount}</td>
      <td className="px-5 py-4">
        <button
          type="button"
          onClick={() => onAddSubcategory(category.id)}
          className="rounded-full bg-[#eef6ef] px-3 py-1.5 text-[9px] font-extrabold text-[#397a4a]"
        >
          {subcategoryCount} · Add
        </button>
      </td>
      <td className="px-5 py-4"><StatusBadge disabled={disabled} /></td>
      <td className="px-5 py-4">
        <RowActions
          name={category.name}
          disabled={disabled}
          onToggle={() => onToggle(category)}
          onEdit={() => onEdit(category)}
          onDelete={() => onDelete(category)}
        />
      </td>
    </tr>
  )
})

const SubcategoryRow = memo(function SubcategoryRow({
  subcategory,
  parentName,
  productCount,
  onToggle,
  onEdit,
  onDelete,
}) {
  const disabled = subcategory.enabled === false
  return (
    <tr className="transition hover:bg-[#fafcf9]">
      <td className="px-5 py-4"><strong className="block text-[11px] text-slate-900">{subcategory.name}</strong></td>
      <td className="px-5 py-4 text-[10px] font-bold text-slate-600">{parentName}</td>
      <td className="px-5 py-4 text-[10px] font-extrabold text-slate-700">{productCount}</td>
      <td className="px-5 py-4"><StatusBadge disabled={disabled} /></td>
      <td className="px-5 py-4">
        <RowActions
          name={subcategory.name}
          disabled={disabled}
          onToggle={() => onToggle(subcategory)}
          onEdit={() => onEdit(subcategory)}
          onDelete={() => onDelete(subcategory)}
        />
      </td>
    </tr>
  )
})

function EnabledToggle({ checked, onChange }) {
  return (
    <label className="flex items-center justify-between rounded-2xl bg-white px-4 py-3">
      <span className="text-[10px] font-bold text-slate-700">Enabled on storefront</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="size-4 accent-[#397a4a]"
      />
    </label>
  )
}

function FormActions({ onCancel, submitLabel }) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" onClick={onCancel} className="h-11 rounded-full bg-white px-5 text-[10px] font-extrabold text-slate-500 shadow-sm">
        Cancel
      </button>
      <button type="submit" className="h-11 rounded-full bg-[#397a4a] px-5 text-[10px] font-extrabold text-white">
        {submitLabel}
      </button>
    </div>
  )
}

// =============================================================================
// Main component
// =============================================================================
export default function CategoriesPage({
  categories = EMPTY_LIST,
  subcategories = EMPTY_LIST,
  products = EMPTY_LIST,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  onAddSubcategory,
  onUpdateSubcategory,
  onDeleteSubcategory,
  searchQuery = '',
}) {
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(EMPTY_CATEGORY)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [editingSubcategory, setEditingSubcategory] = useState(null)
  const [subcategoryForm, setSubcategoryForm] = useState(EMPTY_SUBCATEGORY)
  const [subcategoryOpen, setSubcategoryOpen] = useState(false)
  const [subcategoryError, setSubcategoryError] = useState('')

  // ---- Derived data (computed once per data change, not per row) ----
  const categoryOptions = useMemo(
    () => categories.map((category) => ({ value: String(category.id), label: category.name })),
    [categories],
  )

  // First match wins, same as Array.find.
  const categoriesById = useMemo(() => {
    const map = new Map()
    for (const category of categories) {
      const key = String(category.id)
      if (!map.has(key)) map.set(key, category)
    }
    return map
  }, [categories])

  const { enabledCount, disabledCount } = useMemo(() => {
    let disabled = 0
    for (const category of categories) if (category.enabled === false) disabled += 1
    return { enabledCount: categories.length - disabled, disabledCount: disabled }
  }, [categories])

  const categoryProductCounts = useMemo(
    () => new Map(categories.map((category) => [
      category.id,
      products.filter((product) => productBelongsToCategory(product, category)).length,
    ])),
    [categories, products],
  )

  const subcategoryProductCounts = useMemo(
    () => new Map(subcategories.map((subcategory) => [
      subcategory.id,
      products.filter((product) => productBelongsToSubcategory(product, subcategory)).length,
    ])),
    [subcategories, products],
  )

  const subcategoryCountsByCategory = useMemo(() => {
    const counts = new Map()
    for (const subcategory of subcategories) {
      const key = String(subcategory.categoryId)
      counts.set(key, (counts.get(key) || 0) + 1)
    }
    return counts
  }, [subcategories])

  const query = searchQuery.toLowerCase()

  const filtered = useMemo(
    () => categories.filter((category) => category.name.toLowerCase().includes(query)),
    [categories, query],
  )

  const filteredSubcategories = useMemo(
    () => subcategories.filter((subcategory) => {
      const parent = categoriesById.get(String(subcategory.categoryId))
      return `${subcategory.name} ${parent?.name || subcategory.categoryName || ''}`
        .toLowerCase()
        .includes(query)
    }),
    [subcategories, categoriesById, query],
  )

  // ---- Category handlers ----
  const openAdd = () => {
    setEditing(null)
    setForm(EMPTY_CATEGORY)
    setError('')
    setOpen(true)
  }

  const openEdit = useCallback((category) => {
    setEditing(category)
    setForm(category)
    setError('')
    setOpen(true)
  }, [])

  const close = () => {
    setOpen(false)
    setEditing(null)
    setError('')
  }

  const submit = (event) => {
    event.preventDefault()
    const name = form.name.trim()
    const duplicate = categories.some(
      (category) => category.id !== editing?.id && category.name.toLowerCase() === name.toLowerCase(),
    )
    if (duplicate) {
      setError('A category with this name already exists.')
      return
    }
    const category = {
      ...editing,
      ...form,
      id: editing?.id || `category-${Date.now()}`,
      name,
    }
    if (editing) onUpdateCategory(category, editing.name)
    else onAddCategory(category)
    close()
  }

  const toggleCategory = useCallback(
    (category) => onUpdateCategory({ ...category, enabled: category.enabled === false }, category.name),
    [onUpdateCategory],
  )

  // The delete callback returns an error message when deletion is blocked.
  const removeCategory = useCallback(
    (category) => setError(onDeleteCategory(category.id) || ''),
    [onDeleteCategory],
  )

  // ---- Subcategory handlers ----
  const openAddSubcategory = useCallback(
    (categoryId = categories[0]?.id || '') => {
      setEditingSubcategory(null)
      setSubcategoryForm({ ...EMPTY_SUBCATEGORY, categoryId })
      setSubcategoryError('')
      setSubcategoryOpen(true)
    },
    [categories],
  )

  const openEditSubcategory = useCallback((subcategory) => {
    setEditingSubcategory(subcategory)
    setSubcategoryForm(subcategory)
    setSubcategoryError('')
    setSubcategoryOpen(true)
  }, [])

  const closeSubcategory = () => {
    setSubcategoryOpen(false)
    setEditingSubcategory(null)
    setSubcategoryError('')
  }

  const submitSubcategory = (event) => {
    event.preventDefault()
    const name = subcategoryForm.name.trim()
    const parent = categoriesById.get(String(subcategoryForm.categoryId))
    if (!parent) {
      setSubcategoryError('Select a valid parent category.')
      return
    }
    const duplicate = subcategories.some(
      (subcategory) =>
        subcategory.id !== editingSubcategory?.id &&
        String(subcategory.categoryId) === String(parent.id) &&
        subcategory.name.toLowerCase() === name.toLowerCase(),
    )
    if (duplicate) {
      setSubcategoryError('A subcategory with this name already exists in the selected category.')
      return
    }
    const subcategory = {
      ...editingSubcategory,
      ...subcategoryForm,
      id: editingSubcategory?.id || `subcategory-${Date.now()}`,
      categoryId: parent.id,
      categoryName: parent.name,
      name,
    }
    if (editingSubcategory) onUpdateSubcategory(subcategory, editingSubcategory)
    else onAddSubcategory(subcategory)
    closeSubcategory()
  }

  const toggleSubcategory = useCallback(
    (subcategory) => onUpdateSubcategory({ ...subcategory, enabled: subcategory.enabled === false }, subcategory),
    [onUpdateSubcategory],
  )

  const removeSubcategory = useCallback(
    (subcategory) => setSubcategoryError(onDeleteSubcategory(subcategory.id) || ''),
    [onDeleteSubcategory],
  )

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Catalog structure"
        title={`${categories.length} product categories`}
        description="Manage stable category and subcategory relationships without splitting the product catalog into separate collections."
        actions={
          <button
            type="button"
            onClick={openAdd}
            className="flex h-11 items-center gap-2 rounded-full bg-[#17251c] px-4 text-[10px] font-extrabold text-white transition hover:bg-[#397a4a]"
          >
            <Plus size={15} /> Add category
          </button>
        }
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Tags} label="Categories" value={categories.length} detail="Configured groups" />
        <StatCard icon={Tags} label="Subcategories" value={subcategories.length} detail="Nested catalog groups" tone="violet" />
        <StatCard icon={Eye} label="Enabled" value={enabledCount} detail="Visible categories" tone="amber" />
        <StatCard icon={EyeOff} label="Disabled" value={disabledCount} detail="Hidden categories" tone="violet" />
      </section>

      {error && !open && <p role="alert" className={ERROR_BANNER_CLASS}>{error}</p>}

      {!filtered.length ? (
        <EmptyState
          title={categories.length ? 'No matching categories' : 'No categories yet'}
          text={categories.length ? 'Try a different search.' : 'Add the first category to organize products.'}
        />
      ) : (
        <DataTable headings={CATEGORY_HEADINGS} minWidthClass="min-w-[820px]">
          {filtered.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              productCount={categoryProductCounts.get(category.id) || 0}
              subcategoryCount={subcategoryCountsByCategory.get(String(category.id)) || 0}
              onAddSubcategory={openAddSubcategory}
              onToggle={toggleCategory}
              onEdit={openEdit}
              onDelete={removeCategory}
            />
          ))}
        </DataTable>
      )}

      <section className="space-y-4">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#397a4a]">Nested catalog structure</p>
            <h2 className="mt-1 text-xl font-extrabold text-slate-950">Subcategories</h2>
          </div>
          <button
            type="button"
            disabled={!categories.length}
            onClick={() => openAddSubcategory()}
            className="flex h-10 items-center gap-2 rounded-full bg-[#397a4a] px-4 text-[9px] font-extrabold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={14} /> Add subcategory
          </button>
        </div>

        {subcategoryError && !subcategoryOpen && <p role="alert" className={ERROR_BANNER_CLASS}>{subcategoryError}</p>}

        {!filteredSubcategories.length ? (
          <EmptyState
            title={subcategories.length ? 'No matching subcategories' : 'No subcategories yet'}
            text={subcategories.length ? 'Try a different search.' : 'Add optional subcategories beneath the existing categories.'}
          />
        ) : (
          <DataTable headings={SUBCATEGORY_HEADINGS} minWidthClass="min-w-[760px]">
            {filteredSubcategories.map((subcategory) => (
              <SubcategoryRow
                key={subcategory.id}
                subcategory={subcategory}
                parentName={
                  categoriesById.get(String(subcategory.categoryId))?.name ||
                  subcategory.categoryName ||
                  'Unknown category'
                }
                productCount={subcategoryProductCounts.get(subcategory.id) || 0}
                onToggle={toggleSubcategory}
                onEdit={openEditSubcategory}
                onDelete={removeSubcategory}
              />
            ))}
          </DataTable>
        )}
      </section>

      <Modal open={open} onClose={close} eyebrow="Category management" title={editing ? 'Edit category' : 'Add category'} maxWidth="max-w-xl">
        <form onSubmit={submit} className="space-y-4 p-5 sm:p-7">
          <label className="block">
            <span className={FIELD_LABEL_CLASS}>Category name</span>
            <input
              required
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              className={INPUT_CLASS}
            />
          </label>
          <EnabledToggle
            checked={form.enabled !== false}
            onChange={(enabled) => setForm((current) => ({ ...current, enabled }))}
          />
          {error && <p role="alert" className="text-[10px] font-bold text-red-600">{error}</p>}
          <FormActions onCancel={close} submitLabel={editing ? 'Save changes' : 'Add category'} />
        </form>
      </Modal>

      <Modal open={subcategoryOpen} onClose={closeSubcategory} eyebrow="Subcategory management" title={editingSubcategory ? 'Edit subcategory' : 'Add subcategory'} maxWidth="max-w-3xl">
        <form onSubmit={submitSubcategory} className="space-y-4 p-5 sm:p-7">
          <label className="block">
            <span className={FIELD_LABEL_CLASS}>Parent category</span>
            <SelectMenu
              value={subcategoryForm.categoryId}
              onChange={(categoryId) => setSubcategoryForm((current) => ({ ...current, categoryId }))}
              options={categoryOptions}
              ariaLabel="Parent category"
              buttonClassName={INPUT_CLASS}
            />
          </label>
          <label className="block">
            <span className={FIELD_LABEL_CLASS}>Subcategory name</span>
            <input
              required
              value={subcategoryForm.name}
              onChange={(event) => setSubcategoryForm((current) => ({ ...current, name: event.target.value }))}
              className={INPUT_CLASS}
            />
          </label>
          <EnabledToggle
            checked={subcategoryForm.enabled !== false}
            onChange={(enabled) => setSubcategoryForm((current) => ({ ...current, enabled }))}
          />
          {subcategoryError && <p role="alert" className="text-[10px] font-bold text-red-600">{subcategoryError}</p>}
          <FormActions onCancel={closeSubcategory} submitLabel={editingSubcategory ? 'Save changes' : 'Add subcategory'} />
        </form>
      </Modal>
    </div>
  )
}