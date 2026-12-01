import { Heart, ShoppingBag, Star, Zap } from 'lucide-react'
import { memo, useCallback } from 'react'
import { formatCurrency, hasValidPrice } from '../../utils/currency'
import { getProductBasePrice } from '../../../utils/productPricing'
import { getProductPath } from '../../../utils/slugify'
import StorefrontImage from '../common/StorefrontImage'

const LOW_STOCK_THRESHOLD = 10
const IMAGE_SIZES = '(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw'

const getAvailability = (stock) => {
  if (stock <= 0) return { label: 'Out of stock', className: 'text-red-500' }
  if (stock <= LOW_STOCK_THRESHOLD) {
    return { label: `Only ${stock} left`, className: 'text-amber-600' }
  }
  return { label: 'In stock', className: 'text-emerald-700' }
}

// Only advertise a responsive set when the thumbnail and full image differ.
const getImageSet = ({ thumbnail, image }) =>
  thumbnail && image && thumbnail !== image
    ? `${thumbnail} 640w, ${image} 1600w`
    : undefined

function ProductCard({
  product,
  liked,
  onLike,
  onAdd,
  onBuyNow,
  onView,
  imagePriority = false,
  homepage = false,
}) {
  const sellingPrice = getProductBasePrice(product)
  const priceAvailable = hasValidPrice(sellingPrice)
  const purchasable = Number(product.stock) > 0 && priceAvailable
  const productPath = getProductPath(product)
  const availability = getAvailability(product.stock)

  const handleView = useCallback(
    (event) => {
      event.preventDefault()
      onView(product)
    },
    [onView, product],
  )
  const handleLike = useCallback(() => onLike(product.id), [onLike, product.id])
  const handleAdd = useCallback(() => onAdd(product), [onAdd, product])
  const handleBuyNow = useCallback(() => onBuyNow(product, 1), [onBuyNow, product])

  return (
    <article className={`group flex min-w-0 flex-col ${homepage ? 'homepage-product-card' : ''}`}>
      <div className="relative aspect-[1/0.9] overflow-hidden rounded-[26px] bg-white">
        <StorefrontImage
          src={product.thumbnail || product.image}
          srcSet={getImageSet(product)}
          sizes={IMAGE_SIZES}
          alt={product.name}
          width="640"
          height="576"
          loading={imagePriority ? 'eager' : 'lazy'}
          fetchPriority={imagePriority ? 'high' : 'auto'}
          decoding="async"
          className="size-full object-cover transition duration-500 group-hover:scale-105"
        />
        <a
          href={productPath}
          onClick={handleView}
          className="absolute inset-0 z-10 cursor-pointer"
          aria-label={`View details for ${product.name}`}
        />
        <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-slate-950/20 to-transparent opacity-0 transition group-hover:opacity-100" />
        <span className="absolute left-3 top-3 z-20 rounded-full bg-white/90 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-wider text-slate-800 backdrop-blur">
          {product.badge}
        </span>
        <button
          type="button"
          onClick={handleLike}
          className={`absolute right-3 top-3 z-20 grid size-9 place-items-center rounded-full backdrop-blur transition ${liked ? 'bg-[#ff5c35] text-white' : 'bg-white/90 text-slate-600 hover:text-[#ff5c35]'}`}
          aria-label={liked ? 'Remove from wishlist' : 'Add to wishlist'}
        >
          <Heart size={16} fill={liked ? 'currentColor' : 'none'} />
        </button>
        <div className="absolute inset-x-2 bottom-3 z-20 grid translate-y-4 grid-cols-2 gap-1.5 opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100">
          <button
            type="button"
            disabled={!purchasable}
            onClick={handleAdd}
            className="flex h-10 items-center justify-center gap-1 rounded-full bg-slate-950 px-2 text-[9px] font-extrabold text-white shadow-lg transition hover:bg-[#ff5c35] disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <ShoppingBag size={13} /> Add to cart
          </button>
          <button
            type="button"
            disabled={!purchasable}
            onClick={handleBuyNow}
            className="flex h-10 items-center justify-center gap-1 rounded-full bg-[#397a4a] px-2 text-[9px] font-extrabold text-white shadow-lg transition hover:bg-[#2f663d] disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            <Zap size={13} fill="currentColor" /> Buy now
          </button>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-1 pt-4">
        <div className="flex min-w-0 items-start justify-between gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
          <span className="min-w-0 break-words">{product.category}</span>
          {product.reviewsCount > 0 && (
            <span className="flex items-center gap-1 text-slate-600">
              <Star size={11} className="fill-[#ffb000] text-[#ffb000]" />{' '}
              {Number(product.rating || 0).toFixed(1)}{' '}
              <span className="font-medium text-slate-400">({product.reviewsCount})</span>
            </span>
          )}
        </div>
        <a
          href={productPath}
          onClick={handleView}
          className="mt-2 min-h-12 text-left text-sm font-extrabold leading-6 text-slate-900 transition hover:text-[#ff5c35]"
        >
          {product.name}
        </a>
        <div className="mt-3 flex min-w-0 flex-wrap items-end justify-between gap-x-3 gap-y-1">
          <div className="min-w-0">
            <strong className="text-base font-extrabold text-slate-950">
              {priceAvailable ? formatCurrency(sellingPrice) : 'Price unavailable'}
            </strong>
            {priceAvailable && (
              <span className="ml-1 text-[9px] font-semibold text-slate-400">(Excl. GST)</span>
            )}
          </div>
          <span className="shrink-0 text-right">
            <span className={`mt-1 block text-[8px] font-extrabold ${availability.className}`}>
              {availability.label}
            </span>
          </span>
        </div>
      </div>
    </article>
  )
}

export default memo(ProductCard)