import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  Heart,
  Minus,
  Plus,
  RotateCcw,
  Share2,
  ShoppingBag,
  Sparkles,
  Star,
  Truck,
  X,
  Zap,
} from 'lucide-react'
import { formatCurrency, hasValidPrice } from '../../utils/currency'
import {
  getDeliveryEstimate,
  getProductDetailInformation,
} from '../../utils/productDetails'
import ProductCard from './ProductCard'
import StorefrontImage from '../common/StorefrontImage'
import ProductReviews from './ProductReviews'
import { getDisplaySpecifications } from '../../../utils/productSpecifications'
import { getProductReturnPolicyDisplay } from '../../../utils/productReturnPolicy'
import {
  getProductVariants,
  productForVariant,
} from '../../../utils/productVariants'
import {
  getApplicablePricingTier,
  getProductBasePrice,
  normalizePricingTiers,
} from '../../../utils/productPricing'
import {
  clampProductQuantity,
  getProductMinimumOrderQuantity,
} from '../../../utils/productMoq'

const MOBILE_SPEC_PREVIEW_COUNT = 5
const MAX_PURCHASE_LIMIT = 100
const EMPTY_LIST = []

// Remembers image / quantity / variant per product while navigating back and forth.
const productViewSelections = new Map()

const getCachedSelection = (productId) =>
  productViewSelections.get(String(productId))

/* ---------- Loading skeleton ---------- */

export function ProductDetailsSkeleton() {
  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f7f8f5]" aria-live="polite" aria-busy="true">
      <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-10">
        <nav className="mb-5 flex items-center gap-2 sm:mb-7" aria-label="Product loading">
          <span className="flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11px] font-bold text-slate-700 shadow-sm">
            <ArrowLeft size={14} /> Back
          </span>
          <div className="storefront-skeleton h-3 w-40 rounded-full" />
        </nav>
        <section className="mx-auto max-w-[1220px] overflow-hidden rounded-[26px] bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)] lg:rounded-[32px]">
          <div className="grid lg:grid-cols-[1.08fr_.92fr]">
            <div className="bg-[#eef4ed] p-4 sm:p-6 lg:p-7">
              <div className="storefront-skeleton aspect-[4/3] rounded-[22px] sm:rounded-[26px] lg:aspect-[11/10]" />
            </div>
            <div className="flex flex-col justify-center p-5 sm:p-7 lg:p-8">
              <div className="storefront-skeleton h-3 w-24 rounded-full" />
              <div className="storefront-skeleton mt-4 h-9 w-4/5 rounded-full" />
              <div className="storefront-skeleton mt-3 h-4 w-full rounded-full" />
              <div className="storefront-skeleton mt-2 h-4 w-3/4 rounded-full" />
              <div className="storefront-skeleton mt-6 h-8 w-32 rounded-full" />
              <div className="mt-7 grid grid-cols-2 gap-3">
                <div className="storefront-skeleton h-12 rounded-full" />
                <div className="storefront-skeleton h-12 rounded-full" />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}

/* ---------- Specifications ---------- */

function SpecificationRow({ specification, className }) {
  return (
    <div className={`grid grid-cols-[minmax(100px,0.8fr)_minmax(0,1.2fr)] gap-3 bg-[#f8faf7] py-3 text-xs ${className}`}>
      <dt className="font-semibold text-slate-400">{specification.label}</dt>
      <dd className="min-w-0 break-words font-bold text-slate-700">{specification.value}</dd>
    </div>
  )
}

function TechnicalSpecificationsSection({ specifications }) {
  const [mobileExpanded, setMobileExpanded] = useState(false)

  if (!specifications.length) return null

  const hasMore = specifications.length > MOBILE_SPEC_PREVIEW_COUNT
  const expanded = mobileExpanded || !hasMore
  const mobileSpecifications = expanded
    ? specifications
    : specifications.slice(0, MOBILE_SPEC_PREVIEW_COUNT)

  return (
    <section className="mt-6 border-b border-slate-100 pb-6" aria-label="Product specifications">
      <div className="sm:hidden">
        <button
          type="button"
          disabled={!hasMore}
          onClick={() => setMobileExpanded((current) => !current)}
          aria-expanded={expanded}
          aria-controls="mobile-product-specifications"
          className="flex w-full items-center justify-between gap-4 text-left text-slate-900 disabled:cursor-default"
        >
          <h3 className="text-sm font-extrabold">Product Specifications</h3>
          <span className="flex shrink-0 items-center gap-1.5 text-[9px] font-extrabold text-[#397a4a]">
            {hasMore && (
              <span>{expanded ? 'Show less' : `View all ${specifications.length}`}</span>
            )}
            <ChevronDown
              size={17}
              className={`transition-transform duration-300 ${expanded ? 'rotate-180' : ''} ${hasMore ? '' : 'opacity-50'}`}
            />
          </span>
        </button>
        <dl
          id="mobile-product-specifications"
          className="mt-4 grid gap-px overflow-hidden rounded-[22px] border border-[#dcebdd] bg-[#dcebdd]"
        >
          {mobileSpecifications.map((specification, index) => (
            <SpecificationRow
              key={`${specification.id}-${index}`}
              specification={specification}
              className="px-4"
            />
          ))}
        </dl>
      </div>

      <div className="hidden sm:block">
        <h3 className="text-sm font-extrabold text-slate-900">Technical Specifications</h3>
        <dl className="mt-4 grid gap-px overflow-hidden rounded-[22px] border border-[#dcebdd] bg-[#dcebdd] sm:grid-cols-2">
          {specifications.map((specification, index) => (
            <SpecificationRow
              key={`${specification.id}-${index}`}
              specification={specification}
              className="px-4 sm:px-5"
            />
          ))}
        </dl>
      </div>
    </section>
  )
}

/* ---------- Gallery ---------- */

function ProductGallery({
  product,
  displayProduct,
  images,
  activeIndex,
  onSelectImage,
  liked,
  stock,
  onLike,
  onShare,
}) {
  const activeImage = images[activeIndex] || images[0]
  const activeThumbnail = displayProduct.thumbnails?.[activeIndex]
  const activeImageSet =
    activeThumbnail && activeThumbnail !== activeImage
      ? `${activeThumbnail} 640w, ${activeImage} 1600w`
      : undefined
  const wishlistLabel = liked ? 'Remove from wishlist' : 'Add to wishlist'

  return (
    <div className="bg-[#eef4ed] p-4 sm:p-6 lg:p-7">
      <div className="relative overflow-hidden rounded-[22px] bg-white sm:rounded-[26px]">
        <StorefrontImage
          src={activeImage}
          srcSet={activeImageSet}
          sizes="(min-width: 1024px) 55vw, 100vw"
          alt={product.name}
          width="1200"
          height="900"
          loading="eager"
          fetchPriority="high"
          decoding="async"
          className="aspect-[4/3] size-full object-cover transition duration-500 lg:aspect-[11/10]"
        />
        <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1.5 text-[9px] font-extrabold uppercase tracking-[0.14em] text-slate-800 shadow-sm backdrop-blur">
          {product.badge}
        </span>
        <div className="absolute right-4 top-4 flex items-center gap-1.5 rounded-full bg-white/90 p-1.5 shadow-lg backdrop-blur">
          <button
            type="button"
            onClick={onLike}
            className={`grid size-9 place-items-center rounded-full transition ${liked ? 'bg-[#ff5c35] text-white' : 'text-slate-600 hover:bg-[#ffe9e2] hover:text-[#ff5c35]'}`}
            aria-label={wishlistLabel}
            title={wishlistLabel}
          >
            <Heart size={17} fill={liked ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={onShare}
            className="grid size-9 place-items-center rounded-full text-slate-600 transition hover:bg-[#e4f1e7] hover:text-[#366643]"
            aria-label="Share product"
            title="Share product"
          >
            <Share2 size={17} />
          </button>
        </div>
        <span className={`absolute bottom-4 left-4 rounded-full px-3 py-1.5 text-[10px] font-extrabold shadow-sm backdrop-blur ${stock > 0 ? 'bg-emerald-50/95 text-emerald-700' : 'bg-red-50/95 text-red-700'}`}>
          {stock > 0 ? 'In stock' : 'Out of stock'}
        </span>
        {images.length > 1 && (
          <div className="absolute bottom-3 left-1/2 flex max-w-[58%] -translate-x-1/2 gap-1.5 rounded-2xl bg-white/85 p-1.5 shadow-xl backdrop-blur-md sm:bottom-4 sm:gap-2 sm:p-2">
            {images.map((image, index) => {
              const thumbnail = displayProduct.thumbnails?.[index]
              return (
                <button
                  key={`${image}-${index}`}
                  type="button"
                  onClick={() => onSelectImage(index)}
                  className={`size-10 shrink-0 overflow-hidden rounded-xl border-2 bg-white p-0.5 transition hover:-translate-y-0.5 sm:size-12 ${activeIndex === index ? 'border-[#ff5c35] shadow-md' : 'border-transparent opacity-75 hover:border-slate-200 hover:opacity-100'}`}
                  aria-label={`View product image ${index + 1}`}
                >
                  <StorefrontImage
                    src={thumbnail || image}
                    srcSet={
                      thumbnail && thumbnail !== image
                        ? `${thumbnail} 96w, ${image} 640w`
                        : undefined
                    }
                    sizes="48px"
                    alt={`${product.name} view ${index + 1}`}
                    width="96"
                    height="96"
                    loading="lazy"
                    decoding="async"
                    className="size-full rounded-lg object-cover"
                  />
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------- Purchase panel pieces ---------- */

function MobileDescription({ description }) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="mt-3 sm:hidden">
      <p
        id="mobile-product-description"
        className={`break-words text-sm leading-6 text-slate-600 ${expanded ? '' : 'line-clamp-3'}`}
      >
        {description}
      </p>
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        aria-expanded={expanded}
        aria-controls="mobile-product-description"
        className="mt-1.5 text-xs font-extrabold text-[#397a4a] transition hover:text-[#ff5c35]"
      >
        {expanded ? 'Less' : 'More'}
      </button>
    </div>
  )
}

function VariantSelector({ product, variants, selectedVariantId, hasSelection, onSelect }) {
  return (
    <div className="mt-4">
      <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">Select variant *</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {variants.map((variant) => {
          const available = Math.max(0, Number(variant.stock) || 0)
          const selected = String(selectedVariantId) === String(variant.id)
          const variantProduct = productForVariant(product, variant.id)
          return (
            <button
              key={variant.id}
              type="button"
              disabled={!available}
              onClick={() => onSelect(variant.id)}
              className={`rounded-2xl border px-3 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${selected ? 'border-[#397a4a] bg-[#eef6ef] shadow-sm' : 'border-slate-200 bg-white hover:border-[#9bcaa6]'}`}
            >
              <strong className="block text-[11px] text-slate-900">{variant.name}</strong>
              <span className="mt-1 block text-[9px] font-bold text-[#397a4a]">{formatCurrency(getProductBasePrice(variantProduct || product))} (Excl. GST) · {available} available</span>
            </button>
          )
        })}
      </div>
      {!hasSelection && (
        <p className="mt-2 text-[9px] font-bold text-amber-700">Choose a variant before adding this product to your cart.</p>
      )}
    </div>
  )
}

function RatingSummary({ rating, reviewsCount }) {
  const numericRating = Number(rating || 0)
  const roundedRating = Math.round(numericRating)

  return (
    <div className="mt-4 flex items-center gap-2 text-[11px] font-bold text-slate-600">
      <span className="flex items-center gap-0.5">
        {[1, 2, 3, 4, 5].map((star) => (
          <Star
            key={star}
            size={14}
            className={star <= roundedRating ? 'fill-[#ffb000] text-[#ffb000]' : 'fill-slate-200 text-slate-200'}
          />
        ))}
      </span>
      <strong className="text-slate-900">{numericRating.toFixed(1)}</strong>
      <span className="text-slate-400">{reviewsCount} {reviewsCount === 1 ? 'rating & review' : 'ratings & reviews'}</span>
    </div>
  )
}

function BulkPricingPopover({
  popoverRef,
  pricingTiers,
  applicableTier,
  bulkTierError,
  onSelectTier,
  onClose,
}) {
  return (
    <div
      ref={popoverRef}
      className="absolute left-0 top-full z-30 mt-2 flex h-72 max-h-[calc(100dvh-2rem)] w-full max-w-sm flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-4 pb-2 pt-4">
        <div>
          <strong className="block text-xs font-extrabold text-slate-900">Bulk Pricing</strong>
          <span className="text-[9px] font-medium text-slate-500">Buy more, save more</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close bulk pricing details"
        >
          <X size={14} />
        </button>
      </div>

      <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 [scrollbar-color:#9bcaa6_#f1f5f9] [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-[#9bcaa6] [&::-webkit-scrollbar-track]:bg-slate-100 [&::-webkit-scrollbar]:w-1.5">
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-100">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-[#f3f7f2] text-[9px] font-extrabold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Quantity</th>
                <th className="px-3 py-2 text-right">Selling Price (Excl. GST)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pricingTiers.map((tier) => {
                const isActive = applicableTier?.minQty === tier.minQty
                const hasError = bulkTierError?.minQty === tier.minQty
                return (
                  <Fragment key={tier.minQty}>
                    <tr
                      onClick={() => onSelectTier(tier)}
                      className={`cursor-pointer transition ${
                        isActive
                          ? 'bg-[#e4f1e7]/80 font-bold text-[#2b5936]'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <td className="px-3 py-2">
                        {tier.minQty.toLocaleString('en-IN')}+
                        {isActive && (
                          <span className="ml-1.5 inline-block rounded-full bg-[#397a4a] px-1.5 py-0.2 text-[8px] font-extrabold text-white">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-extrabold">
                        {formatCurrency(tier.unitPrice)}
                      </td>
                    </tr>
                    {hasError && (
                      <tr>
                        <td colSpan={2} className="bg-red-50 px-3 py-2.5">
                          <p role="alert" className="flex items-start gap-2 text-[9px] font-semibold leading-4 text-red-600 sm:text-[10px]">
                            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                            <span>{bulkTierError.message}</span>
                          </p>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-center text-[9px] font-medium text-slate-400">
          Click any row to auto-select that quantity
        </p>
      </div>
    </div>
  )
}

function QuantitySelector({
  quantity,
  minimumOrderQuantity,
  purchaseLimit,
  stock,
  onChange,
}) {
  const stockTone =
    stock > 0 && stock < 10 ? 'text-amber-600' : stock > 0 ? 'text-emerald-700' : 'text-red-600'
  const stockLabel =
    stock === 0
      ? 'Currently unavailable'
      : stock < 10
        ? `Only ${stock} units left`
        : `${stock} units available`

  return (
    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
      <div>
        <p className="mb-2 text-[10px] font-extrabold uppercase tracking-[0.14em] text-slate-400">Quantity</p>
        <div className="flex h-12 w-36 items-center justify-between rounded-full border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => onChange(-1)}
            disabled={quantity <= minimumOrderQuantity}
            className="grid size-9 place-items-center rounded-full text-slate-600 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-30"
            aria-label="Decrease quantity"
          >
            <Minus size={15} />
          </button>
          <strong className="text-sm text-slate-950">{quantity}</strong>
          <button
            type="button"
            onClick={() => onChange(1)}
            disabled={quantity >= purchaseLimit}
            className="grid size-9 place-items-center rounded-full text-slate-600 transition hover:bg-white hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-30"
            aria-label="Increase quantity"
          >
            <Plus size={15} />
          </button>
        </div>
        <p className="mt-1.5 text-[9px] font-bold text-[#397a4a]">
          Minimum order quantity: {minimumOrderQuantity}
        </p>
      </div>
      <p className={`pb-3 text-[11px] font-extrabold ${stockTone}`}>{stockLabel}</p>
    </div>
  )
}

function DeliveryInfo({ stock, returnPolicy, deliveryEstimate, deliveryDestination }) {
  const deliveryAvailable = stock > 0
  const highlights = [
    [Truck, deliveryAvailable ? 'Delivery available' : 'Delivery unavailable'],
    [RotateCcw, returnPolicy.label],
  ]

  return (
    <>
      <div className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4">
        {highlights.map(([Icon, label]) => (
          <div key={label} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-slate-50 px-3 py-3 text-center text-[9px] font-extrabold leading-4 text-slate-600 sm:px-4 sm:text-[10px]">
            <Icon size={16} className="shrink-0 text-[#4f8a5d]" /> {label}
          </div>
        ))}
      </div>
      <p className={`mt-3 text-center text-[10px] font-bold ${deliveryAvailable ? 'text-slate-500' : 'text-red-600'}`}>
        {!deliveryAvailable
          ? 'Delivery estimate will be available when this product is back in stock.'
          : deliveryEstimate
            ? `Estimated delivery to ${deliveryDestination}: ${deliveryEstimate}`
            : 'Delivery estimate is currently unavailable.'}
      </p>
    </>
  )
}

/* ---------- Details & related ---------- */

function ProductDetailsSection({
  detailInformation,
  specifications,
  productInformation,
  returnPolicy,
}) {
  const hasInBoxOrInfo =
    detailInformation.includedItems.length > 0 || productInformation.length > 0

  return (
    <section className="mx-auto mt-6 max-w-[1220px] overflow-hidden rounded-[28px] bg-white shadow-sm">
      <div className="relative overflow-hidden bg-gradient-to-r from-[#dcebdd] via-[#edf5ee] to-white px-5 py-6 sm:px-8 sm:py-8">
        <div className="absolute -right-12 -top-20 size-52 rounded-full bg-[#9bcaa6]/30 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-[#397a4a] text-white shadow-lg shadow-[#397a4a]/20">
            <Sparkles size={19} />
          </span>
          <div>
            <p className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-[#397a4a]">Everything you need to know</p>
            <h2 className="mt-1 text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">Product Highlights & Specifications</h2>
          </div>
        </div>
      </div>
      <div className="p-5 sm:p-8">
        {detailInformation.highlights.length > 0 && (
          <section className="border-b border-slate-100 pb-6">
            <h3 className="text-sm font-extrabold text-slate-900">Product Highlights</h3>
            <div className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {detailInformation.highlights.map((highlight) => (
                <div key={highlight} className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#eef6ef] text-[#397a4a]">
                    <Check size={11} />
                  </span>
                  <span className="text-xs font-semibold leading-5 text-slate-600">{highlight}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        <TechnicalSpecificationsSection specifications={specifications} />

        {hasInBoxOrInfo && (
          <div className="mt-8 grid gap-8 border-t border-slate-100 pt-7 md:grid-cols-2">
            {detailInformation.includedItems.length > 0 && (
              <section>
                <h3 className="text-sm font-extrabold text-slate-900">What&apos;s Included / In the Box</h3>
                <ul className="mt-4 grid gap-2.5">
                  {detailInformation.includedItems.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-xs font-semibold leading-5 text-slate-600">
                      <Check size={13} className="mt-1 shrink-0 text-[#397a4a]" />
                      {item}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {productInformation.length > 0 && (
              <section>
                <h3 className="text-sm font-extrabold text-slate-900">Product Information</h3>
                <dl className="mt-4 divide-y divide-slate-100">
                  {productInformation.map(([label, value]) => (
                    <div key={label} className="grid grid-cols-[110px_1fr] gap-3 py-2.5 text-xs">
                      <dt className="font-semibold text-slate-400">{label}</dt>
                      <dd className="min-w-0 break-words font-bold text-slate-700">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </div>
        )}

        {(detailInformation.warranty || returnPolicy) && (
          <div className="mt-7 grid gap-6 border-t border-slate-100 pt-7 md:grid-cols-2">
            {detailInformation.warranty && (
              <section>
                <h3 className="text-sm font-extrabold text-slate-900">Warranty</h3>
                <p className="mt-2 text-xs font-medium leading-6 text-slate-500">
                  {detailInformation.warranty}
                </p>
              </section>
            )}
            {returnPolicy && (
              <section>
                <h3 className="text-sm font-extrabold text-slate-900">Return / Replacement Policy</h3>
                <p className="mt-2 text-xs font-medium leading-6 text-slate-500">
                  <strong className="text-slate-700">{returnPolicy.label}</strong>
                  {returnPolicy.days > 0 ? ` · ${returnPolicy.days} days` : ''}
                  <br />
                  {returnPolicy.conditions}
                  <br />
                  {returnPolicy.customerRights}
                </p>
              </section>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

function RelatedProducts({
  products,
  likedSet,
  onLike,
  onAdd,
  onBuyNow,
  onViewProduct,
}) {
  return (
    <section className="py-12 sm:py-16">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#ff5c35]">Picked for you</p>
          <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.035em] text-slate-950 sm:text-3xl">Related & recommended</h2>
          <p className="mt-2 text-sm text-slate-500">More products from this category and other relevant picks.</p>
        </div>
      </div>
      <div className="mt-7 grid grid-cols-2 gap-x-3 gap-y-9 sm:gap-x-5 md:grid-cols-3 xl:grid-cols-4">
        {products.map((related) => (
          <ProductCard
            key={related.id}
            product={related}
            liked={likedSet.has(related.id)}
            onLike={onLike}
            onAdd={onAdd}
            onBuyNow={onBuyNow}
            onView={onViewProduct}
          />
        ))}
      </div>
    </section>
  )
}

/* ---------- Page ---------- */

export default function ProductDetailsPage({
  product,
  relatedProducts = EMPTY_LIST,
  deliveryAddress,
  likedIds = EMPTY_LIST,
  reviews,
  onBack,
  onLike,
  onAdd,
  onBuyNow,
  onViewProduct,
  onViewAllReviews,
}) {
  const [activeImageIndex, setActiveImageIndex] = useState(
    () => getCachedSelection(product.id)?.activeImageIndex || 0,
  )
  const [quantity, setQuantity] = useState(
    () =>
      Number(getCachedSelection(product.id)?.quantity) ||
      getProductMinimumOrderQuantity(product),
  )
  const [selectedVariantId, setSelectedVariantId] = useState(
    () => getCachedSelection(product.id)?.selectedVariantId || '',
  )
  const [showBulkPopover, setShowBulkPopover] = useState(false)
  const [bulkTierError, setBulkTierError] = useState(null)
  const popoverRef = useRef(null)

  useEffect(() => {
    productViewSelections.set(String(product.id), {
      activeImageIndex,
      quantity,
      selectedVariantId,
    })
  }, [activeImageIndex, product.id, quantity, selectedVariantId])

  // Document listeners exist only while the popover is open.
  useEffect(() => {
    if (!showBulkPopover) return undefined

    const handleClickOutside = (event) => {
      if (popoverRef.current && !popoverRef.current.contains(event.target)) {
        setShowBulkPopover(false)
      }
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setShowBulkPopover(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [showBulkPopover])

  /* Variant & display product */
  const variants = useMemo(() => getProductVariants(product), [product])
  const requiresVariantSelection = variants.length > 0
  const selectedVariantProduct = useMemo(
    () => productForVariant(product, selectedVariantId),
    [product, selectedVariantId],
  )
  const displayProduct = selectedVariantProduct || product
  const images = useMemo(
    () => (displayProduct.images?.length ? displayProduct.images : [displayProduct.image]),
    [displayProduct],
  )

  /* Stock & pricing */
  const stock = Math.max(0, Number(displayProduct.stock) || 0)
  const purchaseLimit = Math.min(stock, MAX_PURCHASE_LIMIT)
  const minimumOrderQuantity = getProductMinimumOrderQuantity(displayProduct)

  useEffect(() => {
    setBulkTierError(null)
  }, [stock])

  const applicableTier = getApplicablePricingTier(displayProduct, quantity)
  const applicableUnitPrice = applicableTier.unitPrice
  const priceAvailable = hasValidPrice(applicableUnitPrice)
  const hasBulkPricing =
    Boolean(displayProduct.enableBulkPricing) &&
    Array.isArray(displayProduct.pricingTiers) &&
    displayProduct.pricingTiers.length > 0
  const pricingTiers = useMemo(
    () =>
      normalizePricingTiers(displayProduct.pricingTiers).map((tier) => ({
        ...tier,
        unitPrice: getProductBasePrice(displayProduct, tier.unitPrice),
      })),
    [displayProduct],
  )

  /* Details */
  const likedSet = useMemo(() => new Set(likedIds), [likedIds])
  const liked = likedSet.has(product.id)
  const detailInformation = useMemo(
    () => getProductDetailInformation(displayProduct),
    [displayProduct],
  )
  const returnPolicy = useMemo(
    () => getProductReturnPolicyDisplay(displayProduct.returnPolicy),
    [displayProduct],
  )
  const displaySpecifications = useMemo(
    () => getDisplaySpecifications(displayProduct),
    [displayProduct],
  )
  const productInformation = useMemo(
    () =>
      [
        ['Brand', detailInformation.brand],
        ['Model number', detailInformation.modelNumber],
        ['SKU', detailInformation.sku],
        ['Manufacturer', detailInformation.manufacturer],
        ['Country of origin', detailInformation.countryOfOrigin],
      ].filter(([, value]) => String(value || '').trim()),
    [detailInformation],
  )
  const hasProductDetails =
    detailInformation.highlights.length > 0 ||
    displaySpecifications.length > 0 ||
    detailInformation.includedItems.length > 0 ||
    productInformation.length > 0 ||
    Boolean(detailInformation.warranty || returnPolicy)

  const deliveryEstimate = getDeliveryEstimate(stock)
  const deliveryDestination = deliveryAddress
    ? `${deliveryAddress.city} ${deliveryAddress.pincode}`
    : 'your location'

  const variantNotSelected = requiresVariantSelection && !selectedVariantProduct
  const purchaseDisabled =
    stock < minimumOrderQuantity || !priceAvailable || variantNotSelected

  /* Handlers */
  const updateQuantity = useCallback(
    (amount) => {
      setQuantity((current) =>
        clampProductQuantity(displayProduct, current + amount, purchaseLimit),
      )
    },
    [displayProduct, purchaseLimit],
  )

  const selectVariant = useCallback(
    (variantId) => {
      setSelectedVariantId(variantId)
      setActiveImageIndex(0)
      setQuantity(getProductMinimumOrderQuantity(product))
    },
    [product],
  )

  const selectTier = useCallback(
    (tier) => {
      const selectedQuantity = Math.max(tier.minQty, minimumOrderQuantity)
      if (selectedQuantity > stock) {
        setBulkTierError({
          minQty: tier.minQty,
          message: `Only ${stock} units are available. You cannot select a quantity of ${selectedQuantity}. Please choose a lower quantity.`,
        })
        return
      }
      setBulkTierError(null)
      setQuantity(selectedQuantity)
      setShowBulkPopover(false)
    },
    [minimumOrderQuantity, stock],
  )

  const closeBulkPopover = useCallback(() => setShowBulkPopover(false), [])
  const handleLike = useCallback(() => onLike(product.id), [onLike, product.id])

  const handleShare = useCallback(async () => {
    const shareData = {
      title: product.name,
      text: displayProduct.description,
      url: window.location.href,
    }
    try {
      if (navigator.share) await navigator.share(shareData)
      else if (navigator.clipboard) await navigator.clipboard.writeText(window.location.href)
    } catch {
      // Sharing was cancelled or is unavailable; nothing to recover.
    }
  }, [product.name, displayProduct.description])

  return (
    <div className="min-h-[calc(100dvh-8rem)] bg-[#f7f8f5]">
      <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 sm:py-7 lg:px-10 lg:py-10">
        <nav className="mb-5 flex items-center gap-2 overflow-hidden text-[11px] font-bold text-slate-400 sm:mb-7" aria-label="Breadcrumb">
          <button type="button" onClick={onBack} className="flex shrink-0 items-center gap-2 rounded-full bg-white px-3.5 py-2 text-slate-700 shadow-sm transition hover:bg-slate-950 hover:text-white">
            <ArrowLeft size={14} /> Back
          </button>
          <span className="hidden sm:inline">Home</span>
          <ChevronRight size={13} className="hidden shrink-0 sm:inline" />
          <span className="hidden sm:inline">{product.category}</span>
          <ChevronRight size={13} className="hidden shrink-0 sm:inline" />
          <span className="truncate text-slate-600">{product.name}</span>
        </nav>

        <section className="mx-auto max-w-[1220px] overflow-hidden rounded-[26px] bg-white shadow-[0_24px_70px_rgba(15,23,42,0.08)] lg:rounded-[32px]">
          <div className="grid lg:grid-cols-[1.08fr_.92fr]">
            <ProductGallery
              product={product}
              displayProduct={displayProduct}
              images={images}
              activeIndex={activeImageIndex}
              onSelectImage={setActiveImageIndex}
              liked={liked}
              stock={stock}
              onLike={handleLike}
              onShare={handleShare}
            />

            <div className="flex flex-col justify-center p-5 sm:p-7 lg:p-8">
              <span className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#ff5c35]">{product.category}</span>

              <h1 className="mt-3 max-w-full break-words font-sans text-3xl font-extrabold leading-[1.1] tracking-[-0.045em] text-[#020617] sm:max-w-none sm:break-normal sm:text-4xl">{product.name}</h1>
              <MobileDescription description={product.description} />
              <p className="mt-3 hidden text-sm leading-6 text-slate-600 sm:block">{product.description}</p>

              {requiresVariantSelection && (
                <VariantSelector
                  product={product}
                  variants={variants}
                  selectedVariantId={selectedVariantId}
                  hasSelection={Boolean(selectedVariantProduct)}
                  onSelect={selectVariant}
                />
              )}

              {product.reviewsCount > 0 && (
                <RatingSummary rating={product.rating} reviewsCount={product.reviewsCount} />
              )}

              <div className="relative mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-slate-100 py-3.5">
                <strong className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                  {priceAvailable ? formatCurrency(applicableUnitPrice) : 'Price unavailable'}
                </strong>
                {priceAvailable && <span className="text-[10px] font-bold text-slate-400">(Excl. GST)</span>}
                {hasBulkPricing && (
                  <button
                    type="button"
                    onClick={() => setShowBulkPopover((current) => !current)}
                    className="inline-flex items-center gap-1 rounded-full bg-[#e4f1e7] px-2.5 py-1 text-[10px] font-extrabold text-[#366643] transition hover:bg-[#d5e7d8]"
                  >
                    Bulk Pricing · Buy more, save more →
                  </button>
                )}

                {showBulkPopover && hasBulkPricing && (
                  <BulkPricingPopover
                    popoverRef={popoverRef}
                    pricingTiers={pricingTiers}
                    applicableTier={applicableTier}
                    bulkTierError={bulkTierError}
                    onSelectTier={selectTier}
                    onClose={closeBulkPopover}
                  />
                )}
              </div>

              <QuantitySelector
                quantity={quantity}
                minimumOrderQuantity={minimumOrderQuantity}
                purchaseLimit={purchaseLimit}
                stock={stock}
                onChange={updateQuantity}
              />

              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                <button type="button" disabled={purchaseDisabled} onClick={() => onAdd(displayProduct, quantity)} className="flex h-12 items-center justify-center gap-2 rounded-full bg-slate-950 px-4 text-xs font-extrabold text-white transition hover:bg-[#ff5c35] disabled:cursor-not-allowed disabled:bg-slate-300 sm:h-[52px]">
                  <ShoppingBag size={17} /> {variantNotSelected ? 'Select a variant' : 'Add to cart'}
                </button>
                <button type="button" disabled={purchaseDisabled} onClick={() => onBuyNow(displayProduct, quantity)} className="flex h-12 items-center justify-center gap-2 rounded-full bg-[#397a4a] px-4 text-xs font-extrabold text-white transition hover:bg-[#2f663d] disabled:cursor-not-allowed disabled:bg-slate-300 sm:h-[52px]">
                  <Zap size={17} fill="currentColor" /> Buy now
                </button>
              </div>

              <DeliveryInfo
                stock={stock}
                returnPolicy={returnPolicy}
                deliveryEstimate={deliveryEstimate}
                deliveryDestination={deliveryDestination}
              />
            </div>
          </div>
        </section>

        {hasProductDetails && (
          <ProductDetailsSection
            detailInformation={detailInformation}
            specifications={displaySpecifications}
            productInformation={productInformation}
            returnPolicy={returnPolicy}
          />
        )}

        <div className="mx-auto mt-6 max-w-[1220px]">
          <ProductReviews product={product} reviews={reviews} onViewAll={onViewAllReviews} />
        </div>

        {relatedProducts.length > 0 && (
          <RelatedProducts
            products={relatedProducts}
            likedSet={likedSet}
            onLike={onLike}
            onAdd={onAdd}
            onBuyNow={onBuyNow}
            onViewProduct={onViewProduct}
          />
        )}
      </div>
    </div>
  )
}