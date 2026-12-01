import {
  ArrowUpRight,
  Boxes,
  Cable,
  CircuitBoard,
  Clock3,
  Cpu,
  Gauge,
  Lightbulb,
  Network,
  PlugZap,
  RadioTower,
  ShieldCheck,
  ToggleLeft,
  Workflow,
} from 'lucide-react'
import { memo, useCallback, useMemo } from 'react'
import { slugify } from '../../../utils/slugify'
import { categoryPath as getCategoryPath } from '../../../utils/catalogRoutes'

// ---- Constants ----
// First matching keyword group decides the fallback icon (order matters).
const CATEGORY_VISUALS = [
  { keywords: ['industrial', 'automation'], icon: Workflow },
  { keywords: ['integrated circuit', 'microcontroller'], icon: Cpu },
  { keywords: ['semiconductor', 'transistor'], icon: CircuitBoard },
  { keywords: ['power', 'rectifier', 'diode'], icon: PlugZap },
  { keywords: ['protection', 'fuse'], icon: ShieldCheck },
  { keywords: ['connector', 'interconnect', 'cable'], icon: Cable },
  { keywords: ['switch', 'electromechanical'], icon: ToggleLeft },
  { keywords: ['opto', 'led', 'light'], icon: Lightbulb },
  { keywords: ['frequency', 'timing', 'clock'], icon: Clock3 },
  { keywords: ['interface', 'communication'], icon: Network },
  { keywords: ['passive', 'capacitor', 'inductor', 'coil'], icon: RadioTower },
  { keywords: ['sensor', 'measurement'], icon: Gauge },
]

const TILE_TONES = [
  'bg-[#e4f1e7] text-[#326341]',
  'bg-[#f4e7df] text-[#a94b2e]',
  'bg-[#e5ebf4] text-[#365b86]',
  'bg-[#eee9f4] text-[#655080]',
  'bg-[#f2eddc] text-[#7a6428]',
]

const TILE_BASE_CLASS =
  'group relative flex min-w-0 overflow-hidden border border-white/80 bg-white text-left shadow-sm transition duration-300 hover:-translate-y-0.5 hover:border-[#9bcaa6] hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#397a4a]/20'
const TILE_COMPACT_CLASS = 'h-[88px] w-[148px] shrink-0 snap-start items-center gap-3 rounded-[20px] p-3.5 sm:w-auto lg:h-[92px]'
const TILE_FULL_CLASS = 'min-h-36 flex-col justify-between rounded-[24px] p-4 sm:min-h-40 sm:p-5'
const ICON_BOX_BASE_CLASS = 'grid shrink-0 place-items-center overflow-hidden rounded-2xl transition duration-300 group-hover:scale-105'
const NAME_COMPACT_CLASS = 'line-clamp-2 text-[11px] font-extrabold leading-4 sm:text-xs'
const NAME_FULL_CLASS = 'text-sm font-extrabold leading-5'

// ---- Helpers (results cached; the same categories render many times) ----
const iconCache = new Map()
const toneCache = new Map()

// Deterministic hash so a category always gets the same color.
const stableIndex = (value, length) => {
  let hash = 0
  for (const character of String(value || '')) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  }
  return hash % length
}

const getCategoryIcon = (name) => {
  const normalizedName = String(name || '').toLowerCase()
  if (iconCache.has(normalizedName)) return iconCache.get(normalizedName)
  const icon =
    CATEGORY_VISUALS.find(({ keywords }) =>
      keywords.some((keyword) => normalizedName.includes(keyword)),
    )?.icon || Boxes
  iconCache.set(normalizedName, icon)
  return icon
}

const getTileTone = (key) => {
  const cacheKey = String(key || '')
  if (!toneCache.has(cacheKey)) {
    toneCache.set(cacheKey, TILE_TONES[stableIndex(key, TILE_TONES.length)])
  }
  return toneCache.get(cacheKey)
}

const getCategoryImage = (category) =>
  category.image || category.imageUrl || category.thumbnail || ''

// ---- Component ----
function CategoryTile({
  category,
  categories = [],
  productCount = 0,
  compact = false,
  onSelect,
}) {
  const Icon = getCategoryIcon(category.name)
  const image = getCategoryImage(category)
  const tone = getTileTone(category.id || category.name)

  // Route lookup can walk the category tree, so only redo it when inputs change.
  const href = useMemo(
    () =>
      getCategoryPath(category, categories) ||
      `/product-category/${encodeURIComponent(slugify(category.name))}/`,
    [category, categories],
  )

  // With onSelect, navigation is handled in-app; otherwise the link works normally.
  const handleClick = useCallback(
    (event) => {
      if (!onSelect) return
      event.preventDefault()
      onSelect(category)
    },
    [onSelect, category],
  )

  return (
    <a
      href={href}
      onClick={handleClick}
      className={`${TILE_BASE_CLASS} ${compact ? TILE_COMPACT_CLASS : TILE_FULL_CLASS}`}
      aria-label={`Browse ${category.name}`}
    >
      <span className={`${ICON_BOX_BASE_CLASS} ${tone} ${compact ? 'size-11' : 'size-12'}`}>
        {image ? (
          <img
            src={image}
            alt=""
            width="96"
            height="96"
            loading="lazy"
            decoding="async"
            className="size-full object-cover"
          />
        ) : (
          <Icon size={compact ? 20 : 22} strokeWidth={1.9} />
        )}
      </span>

      <span className="min-w-0 flex-1">
        <strong className={`block text-slate-900 ${compact ? NAME_COMPACT_CLASS : NAME_FULL_CLASS}`}>
          {category.name}
        </strong>
        <span className="mt-1 block text-[9px] font-bold text-slate-400">
          {productCount} {productCount === 1 ? 'product' : 'products'}
        </span>
      </span>

      {!compact && (
        <span className="mt-5 flex items-center gap-1.5 text-[10px] font-extrabold text-[#397a4a]">
          Explore category <ArrowUpRight size={13} />
        </span>
      )}
    </a>
  )
}

// Memoized: skips re-render when props are unchanged (e.g. while typing in category search).
export default memo(CategoryTile)