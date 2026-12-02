import { useMemo } from 'react'
import BackButton from '../common/BackButton'
import ProductCatalog from './ProductCatalog'

const INITIAL_VISIBLE_COUNT = 24
const PRODUCT_BATCH_SIZE = 24

// Stable default so memoized values in ProductCatalog don't recompute each render.
const EMPTY_LIST = []

export default function ProductsPage({
  products,
  filteredProducts,
  suggestedProducts,
  categories,
  subcategories = EMPTY_LIST,
  query,
  activeCategory,
  activeCategoryId,
  activeSubcategory,
  sortBy,
  likedIds,
  loading,
  error,
  onRetry,
  onBack,
  onCategoryChange,
  onSubcategoryChange,
  onSortChange,
  onProductSelect,
  onLike,
  onAdd,
  onBuyNow,
}) {
  // Memoized so the catalog's category tree and filters keep stable inputs.
  const availableCategories = useMemo(
    () => categories.filter((category) => category.enabled !== false),
    [categories],
  )
  const categoryNames = useMemo(
    () => availableCategories.map((category) => category.name),
    [availableCategories],
  )

  return (
    <div className="min-h-[70vh] bg-[#fafbf8]">
      <section className="bg-white">
        <div className="mx-auto flex max-w-[1680px] items-center px-3 py-2 sm:px-4 lg:px-5 xl:px-6">
          <BackButton onClick={onBack}>Back</BackButton>
        </div>
      </section>

      <ProductCatalog
        products={filteredProducts}
        allProducts={products}
        categories={availableCategories}
        subcategories={subcategories}
        suggestedProducts={suggestedProducts}
        onSuggestedCategoryChange={onCategoryChange}
        activeCategory={activeCategory}
        activeCategoryId={activeCategoryId}
        selectedSubcategory={activeSubcategory}
        onCategoryChange={onCategoryChange}
        onSubcategoryChange={onSubcategoryChange}
        sortBy={sortBy}
        onSortChange={onSortChange}
        likedIds={likedIds}
        onLike={onLike}
        onAdd={onAdd}
        onBuyNow={onBuyNow}
        onView={onProductSelect}
        categoryNames={categoryNames}
        showPromotions={false}
        loading={loading}
        error={error}
        onRetry={onRetry}
        initialVisibleCount={INITIAL_VISIBLE_COUNT}
        productBatchSize={PRODUCT_BATCH_SIZE}
        paginationResetKey={`catalog:${activeCategory}:${query}:${sortBy}`}
      />
    </div>
  )
}
