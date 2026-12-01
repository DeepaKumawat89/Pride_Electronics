import { ArrowLeft, Search, Tags, X } from 'lucide-react'
import { useDeferredValue, useMemo, useState } from 'react'
import { productBelongsToCategory } from '../../../utils/catalogTaxonomy'
import CategoryTile from './CategoryTile'

// ---- Constants ----
const CATEGORY_SKELETON_COUNT = 10
const CATEGORY_GRID_CLASS = 'mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5'
const SKELETON_KEYS = Array.from({ length: CATEGORY_SKELETON_COUNT }, (_, index) => index)

// ---- Presentational pieces ----
function CategoryCardSkeletons() {
  return (
    <div className={CATEGORY_GRID_CLASS} aria-label="Loading categories" aria-busy="true">
      {SKELETON_KEYS.map((key) => (
        <div
          key={key}
          className="min-h-36 rounded-[24px] border border-white/80 bg-white p-4 shadow-sm sm:min-h-40 sm:p-5"
          aria-hidden="true"
        >
          <div className="storefront-skeleton size-12 rounded-2xl" />
          <div className="mt-5">
            <div className="storefront-skeleton h-4 w-4/5 rounded-full" />
            <div className="storefront-skeleton mt-2.5 h-2.5 w-2/5 rounded-full" />
            <div className="storefront-skeleton mt-5 h-2.5 w-1/2 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  )
}

function EmptySearchState({ onReset }) {
  return (
    <div className="mt-5 rounded-[24px] border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
      <p className="text-base font-extrabold text-slate-800">No categories found</p>
      <p className="mt-2 text-xs font-medium text-slate-500">Try a shorter or different search term.</p>
      <button
        type="button"
        onClick={onReset}
        className="mt-5 rounded-full bg-[#397a4a] px-5 py-2.5 text-[10px] font-extrabold text-white"
      >
        Show every category
      </button>
    </div>
  )
}

// ---- Main component ----
export default function AllCategoriesPage({
  categories = [],
  products = [],
  loading = false,
  onBack,
  onSelect,
}) {
  const [query, setQuery] = useState('')
  // Lets typing stay responsive while the filtered grid re-renders in the background.
  const deferredQuery = useDeferredValue(query)
  const clearQuery = () => setQuery('')

  const activeCategories = useMemo(
    () => categories.filter((category) => category.enabled !== false),
    [categories],
  )

  // Product count per category id, recalculated only when data changes (not on search).
  const categoryCounts = useMemo(() => {
    const counts = new Map()
    for (const category of activeCategories) {
      let count = 0
      for (const product of products) {
        if (productBelongsToCategory(product, category)) count += 1
      }
      counts.set(String(category.id), count)
    }
    return counts
  }, [activeCategories, products])

  // Lowercased search text built once per data change instead of on every keystroke.
  const searchableCategories = useMemo(
    () =>
      activeCategories.map((category) => ({
        category,
        searchText: `${category.name} ${category.description || ''}`.toLowerCase(),
      })),
    [activeCategories],
  )

  const visibleCategories = useMemo(() => {
    const normalizedQuery = deferredQuery.trim().toLowerCase()
    if (!normalizedQuery) return activeCategories
    return searchableCategories
      .filter(({ searchText }) => searchText.includes(normalizedQuery))
      .map(({ category }) => category)
  }, [activeCategories, searchableCategories, deferredQuery])

  // Skeletons only on first load; later refreshes keep showing existing data.
  const showInitialSkeletons = loading && (!activeCategories.length || !products.length)

  const renderCategories = () => {
    if (showInitialSkeletons) return <CategoryCardSkeletons />
    if (!visibleCategories.length) return <EmptySearchState onReset={clearQuery} />
    return (
      <div className={CATEGORY_GRID_CLASS}>
        {visibleCategories.map((category) => (
          <CategoryTile
            key={category.id}
            category={category}
            categories={categories}
            productCount={categoryCounts.get(String(category.id)) || 0}
            onSelect={onSelect}
          />
        ))}
      </div>
    )
  }

  return (
    <div className="min-h-[70vh] bg-[#f7f8f5]">
      <section className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 sm:py-10 lg:px-10 lg:py-14">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-[10px] font-extrabold text-slate-700 transition hover:border-[#397a4a] hover:text-[#397a4a]"
        >
          <ArrowLeft size={14} /> Back to home
        </button>

        {/* Hero + search */}
        <div className="mt-7 grid gap-6 rounded-[28px] bg-[#e4f1e7] p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)] lg:items-end lg:p-9">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/75 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[0.16em] text-[#397a4a]">
              <Tags size={13} /> Complete catalog
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-[-0.045em] text-slate-950 sm:text-4xl">
              Browse all categories
            </h1>
            <p className="mt-3 max-w-2xl text-sm font-medium leading-6 text-slate-600">
              Explore every active Pride Circuit category, then continue into the existing product filters and catalog tools.
            </p>
          </div>

          <label className="relative block">
            <span className="sr-only">Search categories</span>
            <Search
              size={17}
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search all categories"
              className="h-12 w-full rounded-2xl border border-white bg-white pl-11 pr-11 text-xs font-semibold text-slate-800 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-[#397a4a] focus:ring-4 focus:ring-[#397a4a]/10"
            />
            {query && (
              <button
                type="button"
                onClick={clearQuery}
                className="absolute right-2 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                aria-label="Clear category search"
              >
                <X size={14} />
              </button>
            )}
          </label>
        </div>

        {/* Section header + count */}
        <div className="mt-8 flex items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#ff5c35]">
              Store directory
            </p>
            <h2 className="mt-1.5 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
              {query ? 'Matching categories' : 'Every active category'}
            </h2>
          </div>
          <span className="shrink-0 rounded-full bg-white px-3 py-2 text-[9px] font-extrabold text-slate-500 shadow-sm">
            {showInitialSkeletons ? (
              <span
                className="storefront-skeleton block h-2.5 w-14 rounded-full"
                aria-label="Loading category count"
              />
            ) : (
              <>{visibleCategories.length} of {activeCategories.length}</>
            )}
          </span>
        </div>

        {renderCategories()}
      </section>
    </div>
  )
}