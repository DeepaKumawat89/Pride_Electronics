import { useCallback, useMemo, useRef, useState } from 'react'
import ProductCard from '../products/ProductCard'

const SECTION_LIMIT = 8
const DISCOVER_LIMIT = 18
const TOTAL_LIMIT = 50
const DISCOVER_INITIAL = 8

// Stable defaults so memoized values don't recompute on every render.
const EMPTY_LIST = []

const SKELETON_ITEMS = Array.from({ length: SECTION_LIMIT }, (_, index) => index)

const gridClass =
  'grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3 xl:grid-cols-4'
const spotlightGridClass =
  'grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 xl:grid-cols-3'

const arrowProps = {
  width: 18,
  height: 18,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
}

const sectionDefinitions = [
  {
    key: 'featured',
    eyebrow: 'Handpicked for you',
    title: 'Featured Products',
    description: 'The products our team is putting in the spotlight.',
    layout: 'panel',
    dot: 'bg-amber-300',
  },
  {
    key: 'newArrivals',
    eyebrow: 'Just landed',
    title: 'New Arrivals',
    description: 'Fresh additions to the Pride Circuit collection.',
    layout: 'carousel',
    dot: 'bg-emerald-300',
  },
  {
    key: 'popular',
    eyebrow: 'Customer favourites',
    title: 'Popular Picks',
    description: 'Well-loved essentials from across the store.',
    layout: 'grid',
    dot: 'bg-rose-300',
  },
  {
    key: 'spotlight',
    eyebrow: 'Explore the edit',
    title: 'Category Spotlight',
    description: 'A balanced mix from the categories you shop most.',
    layout: 'spotlight',
    dot: 'bg-sky-300',
  },
  {
    key: 'discover',
    eyebrow: 'Keep browsing',
    title: 'Discover More',
    description: 'More ways to find your next favourite piece of tech.',
    layout: 'discover',
    dot: 'bg-violet-300',
  },
]

/* ---------- Product selection ---------- */

const productKey = (product) => String(product.id || product.slug || product.name)

const uniqueProducts = (products, usedKeys) => {
  const seen = new Set(usedKeys)
  return products.filter((product) => {
    const key = productKey(product)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const takeProducts = (products, usedKeys, limit) => {
  const selected = uniqueProducts(products, usedKeys).slice(0, limit)
  selected.forEach((product) => usedKeys.add(productKey(product)))
  return selected
}

// Timestamps are parsed once per product instead of on every comparison.
const newestFirst = (products) =>
  products
    .map((product) => [new Date(product.createdAt || 0).getTime(), product])
    .sort((first, second) => second[0] - first[0])
    .map(([, product]) => product)

const popularFirst = (products) =>
  [...products].sort(
    (first, second) =>
      Number(second.featured) - Number(first.featured) ||
      (Number(second.rating) || 0) - (Number(first.rating) || 0) ||
      (Number(second.reviewsCount) || 0) - (Number(first.reviewsCount) || 0),
  )

const groupByCategory = (products) => {
  const groups = new Map()
  products.forEach((product) => {
    const group = groups.get(product.category)
    if (group) group.push(product)
    else groups.set(product.category, [product])
  })
  return groups
}

const enabledCategoryNames = (categories, products) => {
  const configured = categories
    .filter((category) => category.enabled !== false)
    .map((category) => category.name)
    .filter(Boolean)
  return configured.length
    ? configured
    : [...new Set(products.map((product) => product.category).filter(Boolean))]
}

// One product per category first, then round-robin until the limit is reached.
const pickAcrossCategories = (products, categoryNames, usedKeys, limit) => {
  const available = uniqueProducts(products, usedKeys)
  const groups = groupByCategory(available)
  const queues = categoryNames.map((name) => popularFirst(groups.get(name) ?? []))
  const selected = []
  const selectedKeys = new Set()

  const select = (product) => {
    selected.push(product)
    selectedKeys.add(productKey(product))
  }

  queues.forEach((queue) => {
    if (queue[0] && selected.length < limit) select(queue[0])
  })

  let queueIndex = 0
  while (selected.length < limit && queueIndex < available.length * 2) {
    const queue = queues[queueIndex % Math.max(queues.length, 1)]
    const product = queue?.find((item) => !selectedKeys.has(productKey(item)))
    if (product) {
      select(product)
    } else if (!queues.length) {
      const fallback = available.find((item) => !selectedKeys.has(productKey(item)))
      if (fallback) select(fallback)
    }
    queueIndex += 1
  }

  selected.forEach((product) => usedKeys.add(productKey(product)))
  return selected
}

// Round-robin across categories, falling back to any remaining product.
const pickDiverseProducts = (products, usedKeys, limit) => {
  const available = uniqueProducts(products, usedKeys)
  const groups = groupByCategory(available)
  const queues = [...groups].filter(([category]) => category).map(([, group]) => group)
  const selected = []
  const selectedKeys = new Set()
  let queueIndex = 0

  while (selected.length < limit && selected.length < available.length) {
    const queue = queues[queueIndex % Math.max(queues.length, 1)]
    const product =
      queue?.shift() ||
      available.find((item) => !selectedKeys.has(productKey(item)))
    if (product) {
      selected.push(product)
      selectedKeys.add(productKey(product))
    }
    queueIndex += 1
  }

  selected.forEach((product) => usedKeys.add(productKey(product)))
  return selected
}

const buildSections = ({ products, categories, featuredProductIds }) => {
  const usedKeys = new Set()
  const categoryNames = enabledCategoryNames(categories, products)

  let configuredFeatured
  if (featuredProductIds.length) {
    const byId = new Map()
    products.forEach((product) => {
      const id = String(product.id)
      if (!byId.has(id)) byId.set(id, product)
    })
    configuredFeatured = featuredProductIds
      .map((id) => byId.get(String(id)))
      .filter(Boolean)
  } else {
    configuredFeatured = products.filter((product) => product.featured)
  }

  const newest = newestFirst(products)

  const result = {
    featured: takeProducts(configuredFeatured, usedKeys, SECTION_LIMIT),
    newArrivals: takeProducts(newest, usedKeys, SECTION_LIMIT),
    popular: pickAcrossCategories(
      popularFirst(products),
      categoryNames,
      usedKeys,
      SECTION_LIMIT,
    ),
    spotlight: pickAcrossCategories(newest, categoryNames, usedKeys, SECTION_LIMIT),
  }
  result.discover = pickDiverseProducts(
    products,
    usedKeys,
    Math.min(DISCOVER_LIMIT, TOTAL_LIMIT - usedKeys.size),
  )

  return sectionDefinitions
    .filter((section) => result[section.key].length)
    .map((section) => ({ section, products: result[section.key] }))
}

/* ---------- UI pieces ---------- */

function InitialProductSkeletons() {
  return (
    <section
      className="mx-auto max-w-[1440px] bg-white px-3 py-7 sm:px-6 sm:py-12 lg:px-10 lg:py-16"
      aria-label="Loading products"
      aria-busy="true"
    >
      <div className={gridClass}>
        {SKELETON_ITEMS.map((item) => (
          <div key={item} className="min-w-0" aria-hidden="true">
            <div className="aspect-[1/0.9] animate-pulse rounded-[26px] bg-stone-100" />
            <div className="px-1 pt-4">
              <div className="h-2 w-2/5 rounded-full bg-stone-100" />
              <div className="mt-3 h-4 w-4/5 rounded-full bg-stone-100" />
              <div className="mt-4 h-4 w-2/5 rounded-full bg-stone-100" />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function Eyebrow({ section, number, inverse = false }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className={`font-mono text-[11px] font-medium tabular-nums tracking-wider ${
          inverse ? 'text-white/75' : 'text-stone-400'
        }`}
      >
        {String(number).padStart(2, '0')}
      </span>
      <span className={`h-px w-6 ${inverse ? 'bg-white/45' : 'bg-stone-300'}`} />
      <span className={`h-1.5 w-1.5 rounded-full ${section.dot}`} />
      <span
        className={`text-[11px] font-semibold uppercase tracking-[0.2em] ${
          inverse ? 'text-white' : 'text-stone-500'
        }`}
      >
        {section.eyebrow}
      </span>
    </div>
  )
}

function SectionHeader({
  section,
  number,
  count,
  children,
  inverse = false,
  compact = false,
}) {
  return (
    <div
      className={`${compact ? 'mb-3 gap-2 pb-3 sm:mb-5 sm:gap-4 sm:pb-4' : 'mb-5 gap-3 pb-4 sm:mb-10 sm:gap-5 sm:pb-6'} flex flex-col border-b sm:flex-row sm:items-end sm:justify-between ${
        inverse ? 'border-white/25' : 'border-stone-200/80'
      }`}
    >
      <div>
        <Eyebrow section={section} number={number} inverse={inverse} />
        <h2
          id={`homepage-${section.key}-title`}
          className={`mt-2.5 text-[23px] font-semibold leading-tight tracking-[-0.03em] sm:mt-3 sm:text-[34px] ${
            inverse ? 'text-white' : 'text-stone-900'
          }`}
        >
          {section.title}
        </h2>
        <p
          className={`mt-1.5 max-w-xl text-[13px] leading-relaxed sm:mt-2 sm:text-[15px] ${
            inverse ? 'text-white/80' : 'text-stone-500'
          }`}
        >
          {section.description}
        </p>
      </div>
      <div className="flex items-center gap-3 sm:gap-4">
        <span
          className={`text-[11px] font-medium sm:text-xs ${
            inverse ? 'text-white/75' : 'text-stone-400'
          }`}
        >
          {count} {count === 1 ? 'product' : 'products'}
        </span>
        {children}
      </div>
    </div>
  )
}

function ProductGrid({ products, cardProps, className = gridClass }) {
  return (
    <div className={className}>
      {products.map((product) => (
        <ProductCard
          key={productKey(product)}
          product={product}
          homepage
          {...cardProps(product)}
        />
      ))}
    </div>
  )
}

function ArrowButton({ direction, onClick }) {
  return (
    <button
      type="button"
      aria-label={direction < 0 ? 'Scroll left' : 'Scroll right'}
      onClick={onClick}
      className="flex h-10 w-10 items-center justify-center rounded-full border border-stone-200 bg-white text-stone-500 shadow-[0_1px_2px_rgba(28,25,23,0.04)] transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 active:scale-95"
    >
      <svg {...arrowProps}>
        <path d={direction < 0 ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6'} />
      </svg>
    </button>
  )
}

/* ---------- Section layouts ---------- */

function PanelSection({ section, number, products, cardProps }) {
  return (
    <div className="relative overflow-hidden rounded-[24px] border border-stone-200/80 bg-gradient-to-b from-[#fbfaf8] via-white to-[#fdfcfa] p-4 shadow-[0_1px_2px_rgba(28,25,23,0.03),0_24px_48px_-32px_rgba(28,25,23,0.16)] sm:rounded-[32px] sm:p-10">
      <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-amber-100/60 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-orange-50 blur-3xl" />
      <div className="relative">
        <div className="-mx-4 -mt-4 rounded-t-[23px] border-b border-[#c6ddca] bg-[#dcebdd] px-4 pt-3 sm:-mx-10 sm:-mt-10 sm:rounded-t-[31px] sm:px-10 sm:pt-6">
          <SectionHeader
            section={section}
            number={number}
            count={products.length}
            compact
          />
        </div>
        <div className="mt-4 sm:mt-6">
          <ProductGrid products={products} cardProps={cardProps} />
        </div>
      </div>
    </div>
  )
}

function CarouselSection({ section, number, products, cardProps }) {
  const trackRef = useRef(null)

  const scrollBy = (direction) => {
    const track = trackRef.current
    if (!track) return
    track.scrollBy({
      left: direction * track.clientWidth * 0.85,
      behavior: 'smooth',
    })
  }

  return (
    <>
      <SectionHeader section={section} number={number} count={products.length}>
        <div className="hidden items-center gap-2 sm:flex">
          <ArrowButton direction={-1} onClick={() => scrollBy(-1)} />
          <ArrowButton direction={1} onClick={() => scrollBy(1)} />
        </div>
      </SectionHeader>
      <div
        ref={trackRef}
        className="-mx-3 flex snap-x snap-mandatory gap-2.5 overflow-x-auto scroll-smooth px-3 pb-3 [scrollbar-width:none] sm:-mx-6 sm:gap-5 sm:px-6 sm:pb-4 lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {products.map((product) => (
          <div
            key={productKey(product)}
            className="w-[calc(50%-6px)] shrink-0 snap-start sm:w-[calc(33.333%-14px)] xl:w-[calc(25%-15px)]"
          >
            <ProductCard product={product} homepage {...cardProps(product)} />
          </div>
        ))}
      </div>
    </>
  )
}

function GridSection({ section, number, products, cardProps }) {
  return (
    <>
      <SectionHeader section={section} number={number} count={products.length} />
      <ProductGrid products={products} cardProps={cardProps} />
    </>
  )
}

function SpotlightSection({ section, number, products, cardProps }) {
  const chips = useMemo(
    () => [...new Set(products.map((product) => product.category).filter(Boolean))],
    [products],
  )

  return (
    <div className="rounded-[24px] border border-sky-100/80 bg-gradient-to-br from-[#f6faff] via-white to-[#f9fbfd] p-4 sm:rounded-[32px] sm:p-10">
      <div className="grid gap-6 sm:gap-10 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-12">
        <div className="-ml-4 -mt-4 -mb-4 rounded-[22px] bg-[#dcebdd] p-4 lg:sticky lg:top-28 lg:-ml-10 lg:-mt-10 lg:-mb-10 lg:self-start lg:rounded-r-[26px] lg:p-6">
          <Eyebrow section={section} number={number} />
          <h2
            id={`homepage-${section.key}-title`}
            className="mt-2.5 text-[23px] font-semibold leading-tight tracking-[-0.03em] text-stone-900 sm:mt-3 sm:text-[34px]"
          >
            {section.title}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-stone-500 sm:mt-3 sm:text-[15px]">
            {section.description}
          </p>
          {chips.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {chips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-600 shadow-[0_1px_2px_rgba(28,25,23,0.04)]"
                >
                  {chip}
                </span>
              ))}
            </div>
          )}
          <p className="mt-6 text-xs font-medium text-stone-400">
            {products.length} products
          </p>
        </div>
        <ProductGrid
          products={products}
          cardProps={cardProps}
          className={spotlightGridClass}
        />
      </div>
    </div>
  )
}

function DiscoverSection({ section, number, products, cardProps }) {
  const [visible, setVisible] = useState(DISCOVER_INITIAL)
  const shown = products.slice(0, visible)
  const remaining = products.length - shown.length

  return (
    <>
      <SectionHeader section={section} number={number} count={products.length} />
      <ProductGrid products={shown} cardProps={cardProps} />
      {remaining > 0 && (
        <div className="mt-12 flex flex-col items-center gap-3">
          <div className="h-px w-24 bg-stone-200" />
          <button
            type="button"
            onClick={() => setVisible((current) => current + DISCOVER_INITIAL)}
            className="inline-flex items-center gap-2.5 rounded-full border border-stone-200 bg-white px-7 py-3 text-sm font-semibold text-stone-800 shadow-[0_1px_2px_rgba(28,25,23,0.05)] transition hover:-translate-y-0.5 hover:border-stone-300 hover:bg-stone-50 hover:shadow-[0_8px_24px_-12px_rgba(28,25,23,0.18)]"
          >
            Show more products
            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-500">
              {remaining} left
            </span>
          </button>
        </div>
      )}
    </>
  )
}

const LAYOUTS = {
  panel: PanelSection,
  carousel: CarouselSection,
  grid: GridSection,
  spotlight: SpotlightSection,
  discover: DiscoverSection,
}

/* ---------- Main ---------- */

export default function HomepageProductSections({
  products = EMPTY_LIST,
  initialLoading = false,
  categories = EMPTY_LIST,
  featuredProductIds = EMPTY_LIST,
  likedIds = EMPTY_LIST,
  onLike,
  onAdd,
  onBuyNow,
  onView,
}) {
  const sections = useMemo(
    () => buildSections({ products, categories, featuredProductIds }),
    [categories, featuredProductIds, products],
  )

  const likedSet = useMemo(() => new Set(likedIds), [likedIds])

  const cardProps = useCallback(
    (product) => ({
      liked: likedSet.has(product.id),
      onLike,
      onAdd,
      onBuyNow,
      onView,
    }),
    [likedSet, onLike, onAdd, onBuyNow, onView],
  )

  if (initialLoading && products.length === 0) return <InitialProductSkeletons />
  if (!sections.length) return null

  return (
    <div className="mx-auto max-w-[1440px] bg-white px-3 sm:px-6 lg:px-10">
      {sections.map(({ section, products: sectionProducts }, index) => {
        const Layout = LAYOUTS[section.layout]
        return (
          <section
            key={section.key}
            className="py-7 sm:py-12 lg:py-16"
            aria-labelledby={`homepage-${section.key}-title`}
          >
            <Layout
              section={section}
              number={index + 1}
              products={sectionProducts}
              cardProps={cardProps}
            />
          </section>
        )
      })}
    </div>
  )
}