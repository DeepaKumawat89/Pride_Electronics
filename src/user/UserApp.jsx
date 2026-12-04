import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, X } from 'lucide-react'
import Header from './components/layout/Header'
import Footer from './components/layout/Footer'
import HeroSection from './components/home/HeroSection'
import CategoryStrip from './components/home/CategoryStrip'
import HomeScrollReveal from './components/home/HomeScrollReveal'
import HomepageProductSections from './components/home/HomepageProductSections'
import AllCategoriesPage from './components/categories/AllCategoriesPage'
import ProductsPage from './components/products/ProductsPage'
import CheckoutPage, { CheckoutPageSkeleton } from './components/checkout/CheckoutPage'
import ProductDetailsPage, { ProductDetailsSkeleton } from './components/products/ProductDetailsPage'
import ProductSeo from './components/seo/ProductSeo'
import HomeSeo from './components/seo/HomeSeo'
import CatalogSeo from './components/seo/CatalogSeo'
import CategoriesSeo from './components/seo/CategoriesSeo'
import BackButton from './components/common/BackButton'
import { useCart } from './hooks/useCart'
import { formatCurrency, hasValidPrice } from './utils/currency'
import {
  matchesProductQuery,
  normalizeSearchQuery,
} from './utils/productSearch'
import { sortCatalogProducts } from './utils/catalog'
import { normalizeAddress } from './utils/address'
import { getOrderDisplayId } from '../utils/orderIdentifiers'
import {
  emptyAccountState,
  removeSavedAddress,
  mergeInitialGuestAccount,
  normalizeAccountState,
  setDefaultSavedAddress,
  upsertSavedAddress,
} from './utils/accountState'
import {
  CHECKOUT_PATH,
  getProtectedPathForSection,
  getProtectedRoute,
} from './utils/protectedRoutes'
import { transitionAccountSession } from './utils/accountSession'
import {
  clearCheckoutSession,
  readCheckoutDraft,
  readCheckoutSelection,
  writeCheckoutDraft,
  writeCheckoutSelection,
} from './utils/checkoutSession'
import {
  getCashfreePaymentOutcome,
  recoverPendingCashfreePayments,
  runCashfreeCheckout,
} from './utils/cashfreeCheckout'
import { initialInvoiceSettings } from '../data/invoice'
import { initialAdminSettings } from '../data/adminSettings'
import {
  observeUserSession,
  saveUserProfile,
  signOutUser,
} from '../firebase/userAuth'
import {
  saveUserAccount,
  subscribeToUserAccount,
  subscribeToUserOrders,
  subscribeToUserReturns,
} from '../firebase/storeData'
import {
  getCustomerCouponUsage,
  verifyCustomerCashfreePayment,
} from '../firebase/customerData'
import {
  productHasVariants,
  variantCartKey,
} from '../utils/productVariants'
import {
  checkoutItemRequest,
  createBuyNowSelection,
  normalizeCheckoutSelection,
  removePurchasedItems,
  resolveCheckoutSelection,
} from './utils/checkoutSelection'
import { createOrderMoment } from '../utils/orderTimestamps'
import { getProductMinimumOrderQuantity } from '../utils/productMoq'
import { getProductPath, slugify } from '../utils/slugify'
import { buildTaxonomyRoutes } from '../utils/catalogRoutes'
import { getProductBySlugOrId } from '../firebase/products'

const ProductReviewsPage = lazy(() => import('./components/products/ProductReviewsPage'))
const AboutUs = lazy(() => import('./components/pages/AboutUs'))
const ContactUs = lazy(() => import('./components/pages/ContactUs'))
const PrivacyPolicy = lazy(() => import('./components/pages/PrivacyPolicy'))
const RefundAndCancellationPolicy = lazy(() => import('./components/pages/RefundAndCancellationPolicy'))
const ShippingAndDeliveryPolicy = lazy(() => import('./components/pages/ShippingAndDeliveryPolicy'))
const TermsAndConditions = lazy(() => import('./components/pages/TermsAndConditions'))
const AuthModal = lazy(() => import('./components/auth/AuthModal'))
const PasswordResetModal = lazy(() => import('./components/auth/PasswordResetModal'))
const OrderSuccessPage = lazy(() => import('./components/checkout/OrderSuccessPage'))
const AccountPanel = lazy(() => import('./components/profile/AccountPanel'))
const LogoutConfirmation = lazy(() =>
  import('./components/profile/AccountPanel').then((module) => ({
    default: module.LogoutConfirmation,
  })),
)

const LEGACY_PRODUCT_HASH_PREFIX = '#product-'
const LEGACY_PRODUCTS_HASH_PREFIX = '#products'
const LEGACY_PRODUCT_REVIEWS_SUFFIX = '-reviews'
const ORDER_SUCCESS_SESSION_KEY = 'pride_last_successful_order'
const INTENDED_ROUTE_SESSION_KEY = 'pride_intended_protected_route'
const PENDING_CASHFREE_ORDER_STORAGE_KEY = 'pride_pending_cashfree_order'
const HOME_SCROLL_SESSION_KEY = 'pride_home_scroll_position'
const CASHFREE_SDK_URL = 'https://sdk.cashfree.com/js/v3/cashfree.js'
const SITE_URL = 'https://pridecircuit.in'

const TOAST_DURATION_MS = 2600
const ERROR_TOAST_DURATION_MS = 4200
const ACCOUNT_SAVE_DEBOUNCE_MS = 350
const LOGOUT_SAVE_TIMEOUT_MS = 800
const CASHFREE_SCRIPT_TIMEOUT_MS = 15000

const PAID_PAYMENT_STATUSES = ['paid', 'successful', 'captured']
const DISABLED_ACCOUNT_STATUSES = ['disabled', 'suspended']
const CANCELLABLE_ORDER_STATUSES = ['Pending', 'Confirmed', 'Processing']

const ACCOUNT_DISABLED_MESSAGE = 'This account has been disabled. Please contact support.'
const ACCOUNT_LOAD_TOAST_MESSAGE = 'Unable to load your account data. Check your connection and try again.'
const ACCOUNT_LOAD_ERROR_MESSAGE =
  'Unable to load your saved cart and account data. Check your connection and try again.'
const PAYMENT_UNVERIFIED_MESSAGE = 'We could not verify the payment status. Please try again shortly.'
const PAYMENT_PENDING_MESSAGE =
  'We could not confirm the payment yet. Please check its status before trying again.'
const PAYMENT_CHECKING_MESSAGE =
  'We are still checking the payment status. Please wait before trying again.'
const PAYMENT_RETRY_MESSAGE = "You can try again whenever you're ready."
const PAYMENT_SESSION_EXPIRED_MESSAGE = 'Payment session expired. Please try again.'

const PRIMARY_BUTTON_CLASS = 'rounded-full bg-[#253329] px-5 py-3 text-xs font-extrabold text-white'

const CONTENT_PAGE_PATHS = {
  about: '/about-us',
  privacy: '/privacy-policy',
  terms: '/terms-and-conditions',
  refunds: '/refund-and-cancellation-policy',
  shipping: '/shipping-and-delivery-policy',
  contact: '/contact-us',
}
const LEGACY_CONTENT_PAGE_HASHES = {
  '#about-us': 'about',
  '#contact-us': 'contact',
  '#privacy-policy': 'privacy',
  '#terms-and-conditions': 'terms',
  '#refund-and-cancellation-policy': 'refunds',
  '#shipping-and-delivery-policy': 'shipping',
}
const CONTENT_PAGE_COMPONENTS = {
  about: AboutUs,
  privacy: PrivacyPolicy,
  terms: TermsAndConditions,
  refunds: RefundAndCancellationPolicy,
  shipping: ShippingAndDeliveryPolicy,
  contact: ContactUs,
}
const CONTENT_PAGE_SEO = {
  about: ['About Pride Circuit | Pride Circuit', 'Learn about Pride Circuit and our selection of electronics and automation products.'],
  contact: ['Contact Pride Circuit | Pride Circuit', 'Contact Pride Circuit for help with electronics, orders, delivery, and support.'],
  privacy: ['Privacy Policy | Pride Circuit', 'Read the Pride Circuit privacy policy and learn how customer information is handled.'],
  terms: ['Terms & Conditions | Pride Circuit', 'Review the terms and conditions that apply to Pride Circuit website purchases and services.'],
  refunds: ['Refund & Cancellation Policy | Pride Circuit', 'Review Pride Circuit order cancellation, return, and refund terms.'],
  shipping: ['Shipping & Delivery Policy | Pride Circuit', 'Review delivery methods, timelines, charges, and support information for Pride Circuit orders.'],
}

const EMPTY_CATALOG_SELECTION = {
  category: 'All',
  categoryId: '',
  categoryRoutePath: '',
  subcategory: '',
  subcategoryId: '',
  subcategoryRoutePath: '',
}

let cashfreeScriptPromise
const loadCashfreeScript = () => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Cashfree requires a browser.'))
  }
  if (typeof window.Cashfree === 'function') return Promise.resolve(window.Cashfree)
  if (cashfreeScriptPromise) return cashfreeScriptPromise

  cashfreeScriptPromise = new Promise((resolve, reject) => {
    const existingScript = document.querySelector('script[data-cashfree-sdk]')
    const script = existingScript || document.createElement('script')
    const timeout = window.setTimeout(() => {
      reject(new Error('Cashfree checkout is taking too long to load. Check your connection and retry.'))
    }, CASHFREE_SCRIPT_TIMEOUT_MS)
    const finish = (callback, value) => {
      window.clearTimeout(timeout)
      callback(value)
    }
    script.addEventListener(
      'load',
      () => {
        if (typeof window.Cashfree === 'function') finish(resolve, window.Cashfree)
        else finish(reject, new Error('Cashfree checkout could not be loaded.'))
      },
      { once: true },
    )
    script.addEventListener(
      'error',
      () => finish(reject, new Error('Cashfree checkout could not be loaded.')),
      { once: true },
    )
    if (!existingScript) {
      script.src = CASHFREE_SDK_URL
      script.async = true
      script.dataset.cashfreeSdk = 'true'
      document.head.appendChild(script)
    }
  }).catch((error) => {
    cashfreeScriptPromise = null
    throw error
  })
  return cashfreeScriptPromise
}

const isPaidOrder = (order) =>
  PAID_PAYMENT_STATUSES.includes(String(order?.paymentStatus || '').toLowerCase())
const isPendingStatus = (order) => String(order?.status || '').toLowerCase() === 'pending'
const sameText = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase()

function readSessionJson(key, fallback) {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null') || fallback
  } catch {
    return fallback
  }
}

const storeSuccessfulOrder = (order) =>
  sessionStorage.setItem(ORDER_SUCCESS_SESSION_KEY, JSON.stringify(order))

function readPendingCashfreeOrder() {
  try {
    return JSON.parse(localStorage.getItem(PENDING_CASHFREE_ORDER_STORAGE_KEY) || 'null')
  } catch {
    return null
  }
}

const clearPendingCashfreeOrder = () =>
  localStorage.removeItem(PENDING_CASHFREE_ORDER_STORAGE_KEY)

const rememberIntendedRoute = (path) => {
  const route = getProtectedRoute(path)
  if (route) sessionStorage.setItem(INTENDED_ROUTE_SESSION_KEY, route.path)
}

// Two frames let the destination render before the scroll position is applied.
const restoreScroll = (top) =>
  requestAnimationFrame(() =>
    requestAnimationFrame(() => window.scrollTo({ top, behavior: 'auto' })),
  )

const scrollToCatalog = () =>
  document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' })
const scrollToCatalogAfterPaint = () => requestAnimationFrame(scrollToCatalog)

const findCategoryRoute = (routes, id, name) =>
  id
    ? routes.find((item) => String(item.id) === String(id))
    : routes.find((item) => sameText(item.name, name))

function upsertMeta(attribute, key, content) {
  const selector = `meta[${attribute}="${key}"]`
  let element = document.head.querySelector(selector)
  if (!element) {
    element = document.createElement('meta')
    element.setAttribute(attribute, key)
    document.head.appendChild(element)
  }
  element.setAttribute('content', content)
}

function applyContentPageSeo(page) {
  const [title, description] = CONTENT_PAGE_SEO[page] || []
  if (!title || !description) return
  const canonicalUrl = `${SITE_URL}${CONTENT_PAGE_PATHS[page]}`
  document.title = title
  upsertMeta('name', 'description', description)
  upsertMeta('property', 'og:title', title)
  upsertMeta('property', 'og:description', description)
  upsertMeta('property', 'og:url', canonicalUrl)
  upsertMeta('property', 'og:type', 'website')
  upsertMeta('property', 'og:site_name', 'Pride Circuit')
  upsertMeta('name', 'twitter:card', 'summary')
  upsertMeta('name', 'twitter:title', title)
  upsertMeta('name', 'twitter:description', description)
  upsertMeta('name', 'twitter:url', canonicalUrl)
  let canonical = document.head.querySelector('link[rel="canonical"]')
  if (!canonical) {
    canonical = document.createElement('link')
    canonical.rel = 'canonical'
    document.head.appendChild(canonical)
  }
  canonical.href = canonicalUrl
}

function getContentPageFromPath(pathname) {
  return Object.keys(CONTENT_PAGE_PATHS).find((page) => CONTENT_PAGE_PATHS[page] === pathname)
}

function createProductsPath(category = 'All', query = '') {
  const params = new URLSearchParams()
  if (category && category !== 'All') params.set('category', category)
  if (query.trim()) params.set('query', query.trim())
  const search = params.toString()
  return `/products${search ? `?${search}` : ''}`
}

function parseLegacyProductsHash(hash) {
  if (hash !== LEGACY_PRODUCTS_HASH_PREFIX && !hash.startsWith(`${LEGACY_PRODUCTS_HASH_PREFIX}?`)) {
    return null
  }
  const params = new URLSearchParams(hash.slice(LEGACY_PRODUCTS_HASH_PREFIX.length + 1))
  return {
    category: params.get('category') || 'All',
    query: params.get('query') || '',
  }
}

// Single entry point for previously shared hash URLs. New navigation uses paths.
function replaceLegacyHashRoute(products, taxonomyRoutes) {
  const { hash, pathname, search } = window.location
  const legacyProducts = parseLegacyProductsHash(hash)
  if (legacyProducts) {
    const categoryMatches = taxonomyRoutes.categories.filter((category) =>
      sameText(category.name, legacyProducts.category),
    )
    const category = categoryMatches.length === 1 ? categoryMatches[0] : null
    const extraParams = new URLSearchParams(search)
    extraParams.delete('category')
    if (legacyProducts.query) extraParams.set('query', legacyProducts.query)
    const targetPath = category?.path || createProductsPath(legacyProducts.category, legacyProducts.query)
    const target = new URL(targetPath, window.location.origin)
    extraParams.forEach((value, key) => {
      if (!target.searchParams.has(key)) target.searchParams.append(key, value)
    })
    window.history.replaceState({ prideProducts: true }, '', `${target.pathname}${target.search}`)
    return true
  }
  const legacyContentPage = LEGACY_CONTENT_PAGE_HASHES[hash]
  if (legacyContentPage) {
    window.history.replaceState({ prideContentPage: legacyContentPage }, '', CONTENT_PAGE_PATHS[legacyContentPage])
    return true
  }
  if (hash === '#checkout' || hash === '#account-cart' || hash === '#order-success') {
    const path = hash === '#checkout' ? CHECKOUT_PATH : hash === '#account-cart' ? '/cart' : '/order-success'
    window.history.replaceState({ prideProtectedRedirect: path }, '', path)
    return true
  }
  if (hash === '#reviews' && pathname.startsWith('/product/')) {
    const productPath = pathname.replace(/\/+$/, '')
    window.history.replaceState(window.history.state, '', `${productPath}/reviews${search}`)
    return true
  }
  if (hash.startsWith(LEGACY_PRODUCT_HASH_PREFIX)) {
    const legacyProduct = hash.slice(LEGACY_PRODUCT_HASH_PREFIX.length)
    const isReviewsPage = legacyProduct.endsWith(LEGACY_PRODUCT_REVIEWS_SUFFIX)
    const identifier = decodeURIComponent(
      isReviewsPage ? legacyProduct.slice(0, -LEGACY_PRODUCT_REVIEWS_SUFFIX.length) : legacyProduct,
    )
    const product = products.find(
      (item) => String(item.id) === identifier || String(item.slug || '') === identifier,
    )
    if (product) {
      window.history.replaceState(
        { prideProduct: product.id },
        '',
        `${getProductPath(product)}${isReviewsPage ? '/reviews' : ''}${search}`,
      )
      return true
    }
  }
  return false
}

function parsePublicPath(pathname) {
  const path = String(pathname || '').replace(/\/+$/, '') || '/'
  if (path === '/categories') return { type: 'categories' }
  if (path === '/products') return { type: 'products', categorySlug: '' }
  const contentPage = getContentPageFromPath(path)
  if (contentPage) return { type: 'content', contentPage }
  if (path.startsWith('/product-category/') || path.startsWith('/category/')) {
    const legacy = path.startsWith('/category/')
    const prefix = legacy ? '/category/' : '/product-category/'
    const segments = path.slice(prefix.length).split('/').map(decodeURIComponent)
    return {
      type: 'category',
      categorySlug: segments[0],
      subcategorySlug: segments[1] || '',
      legacy,
    }
  }
  if (path.startsWith('/product/')) {
    if (path.endsWith('/reviews')) {
      const productPath = path.slice(0, -'/reviews'.length)
      const productId = productPath.startsWith('/product/id/')
        ? productPath.slice('/product/id/'.length)
        : productPath.slice('/product/'.length)
      return { type: 'product', productId: decodeURIComponent(productId), reviews: true }
    }
    if (path.startsWith('/product/id/')) {
      return {
        type: 'product',
        productId: decodeURIComponent(path.slice('/product/id/'.length)),
      }
    }
    return {
      type: 'product',
      productId: decodeURIComponent(path.slice('/product/'.length)),
    }
  }
  return null
}

// Resolves category/subcategory for catalog URLs and canonicalises the address bar.
function resolveCatalogRoute(publicPath, taxonomyRoutes) {
  const routeParams = new URLSearchParams(window.location.search)
  let categoryRoute = null
  let subcategoryRoute = null

  if (publicPath.type === 'category') {
    const { legacy, categorySlug, subcategorySlug } = publicPath
    const categoryMatches = taxonomyRoutes.categories.filter((item) =>
      legacy ? slugify(item.name) === categorySlug : item.slug === categorySlug,
    )
    if (categoryMatches.length === 1) categoryRoute = categoryMatches[0]
    if (categoryRoute && subcategorySlug) {
      const subcategoryMatches = taxonomyRoutes.subcategories.filter(
        (item) =>
          String(item.categoryId) === String(categoryRoute.id) &&
          (legacy ? slugify(item.name) === subcategorySlug : item.slug === subcategorySlug),
      )
      if (subcategoryMatches.length === 1) subcategoryRoute = subcategoryMatches[0]
    }
    if (categoryRoute && (legacy || !subcategorySlug || subcategoryRoute)) {
      const cleanPath = subcategoryRoute?.path || categoryRoute.path
      const cleanUrl = new URL(cleanPath, window.location.origin)
      routeParams.forEach((value, key) => cleanUrl.searchParams.append(key, value))
      if (legacy || window.location.pathname.replace(/\/$/, '') !== cleanPath.replace(/\/$/, '')) {
        window.history.replaceState(window.history.state, '', `${cleanUrl.pathname}${cleanUrl.search}`)
      }
    }
  } else {
    const requestedCategory = routeParams.get('category') || ''
    if (requestedCategory && requestedCategory !== 'All') {
      const categoryMatches = taxonomyRoutes.categories.filter((item) =>
        sameText(item.name, requestedCategory),
      )
      if (categoryMatches.length === 1) {
        categoryRoute = categoryMatches[0]
        const cleanUrl = new URL(categoryRoute.path, window.location.origin)
        routeParams.forEach((value, key) => {
          if (key !== 'category') cleanUrl.searchParams.append(key, value)
        })
        window.history.replaceState(window.history.state, '', `${cleanUrl.pathname}${cleanUrl.search}`)
      }
    }
  }

  return {
    categoryRoute,
    subcategoryRoute,
    categoryName: categoryRoute?.name || routeParams.get('category') || '',
    query: routeParams.get('query') || '',
  }
}

function LoadingSection({ label }) {
  return (
    <section
      className="grid min-h-[55vh] place-items-center px-6 text-center"
      aria-live="polite"
      aria-busy="true"
    >
      <div>
        <span className="mx-auto block size-9 animate-spin rounded-full border-4 border-[#75916f]/25 border-t-[#536a50]" />
        <p className="mt-4 text-sm font-bold text-[#425443]">{label}</p>
      </div>
    </section>
  )
}

function StatusCard({ title, description, children }) {
  return (
    <section className="grid min-h-[55vh] place-items-center px-6 text-center">
      <div className="max-w-md rounded-[28px] bg-white p-8 shadow-sm">
        <h1 className="text-lg font-extrabold text-slate-900">{title}</h1>
        <p className="mt-3 text-xs font-semibold leading-5 text-slate-500">{description}</p>
        {children}
      </div>
    </section>
  )
}

export default function UserApp({
  products = [],
  productsLoading = false,
  categoriesLoading = false,
  productsError = '',
  onRetryProducts,
  coupons = [],
  marketingSettings,
  shippingSettings,
  invoiceSettings = initialInvoiceSettings,
  adminSettings = initialAdminSettings,
  categories = [],
  subcategories = [],
  reviews = [],
  onNewOrder,
  onCreateReturnRequest,
  onCancelOrder,
  onSubmitOrderFeedback,
  onCustomerAuthenticated,
  onBeSellerClick,
}) {
  const minimumOrderEnabled = adminSettings.minimumOrderEnabled !== false
  const cart = useCart(null, products)
  const taxonomyRoutes = useMemo(
    () => buildTaxonomyRoutes(categories, subcategories),
    [categories, subcategories],
  )
  const hydrateCart = cart.hydrate
  const cartPersistence = cart.persistence
  const cartPersistenceRef = useRef(cartPersistence)

  // Catalog state
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const [categoryId, setCategoryId] = useState('')
  const [categoryRoutePath, setCategoryRoutePath] = useState('')
  const [subcategory, setSubcategory] = useState('')
  const [subcategoryId, setSubcategoryId] = useState('')
  const [subcategoryRoutePath, setSubcategoryRoutePath] = useState('')
  const [sortBy, setSortBy] = useState('newest')

  // View state
  const [productsOpen, setProductsOpen] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [contentPage, setContentPage] = useState(null)
  const [selectedProduct, setSelectedProduct] = useState(null)
  const [productRouteStatus, setProductRouteStatus] = useState(() =>
    parsePublicPath(window.location.pathname)?.type === 'product' ? 'pending' : '',
  )
  const [reviewsOpen, setReviewsOpen] = useState(false)
  const [authOpen, setAuthOpen] = useState(false)
  const [authInitialMode, setAuthInitialMode] = useState('login')
  const [checkoutOpen, setCheckoutOpen] = useState(
    () => getProtectedRoute(window.location.pathname)?.page === 'checkout',
  )
  const [checkoutSelection, setCheckoutSelection] = useState(null)
  const [checkoutCouponCode, setCheckoutCouponCode] = useState('')
  const [successfulOrder, setSuccessfulOrder] = useState(null)
  const [cashfreeRetrying, setCashfreeRetrying] = useState(false)
  const [orderToViewId, setOrderToViewId] = useState(null)
  const [accountSection, setAccountSection] = useState(null)
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false)

  // Pending post-login actions
  const [pendingCheckout, setPendingCheckout] = useState(false)
  const [pendingCart, setPendingCart] = useState(false)
  const [pendingWishlistRequest, setPendingWishlistRequest] = useState(null)

  // Account state
  const [user, setUser] = useState(null)
  const [authStatus, setAuthStatus] = useState('loading')
  const [accountReady, setAccountReady] = useState(false)
  const [accountError, setAccountError] = useState('')
  const [accountLoadAttempt, setAccountLoadAttempt] = useState(0)
  const [likedIds, setLikedIds] = useState([])
  const [orders, setOrders] = useState([])
  const [savedAddresses, setSavedAddresses] = useState([])
  const [savedPayments, setSavedPayments] = useState([])
  const [userReturns, setUserReturns] = useState([])
  const [couponUsage, setCouponUsage] = useState({})
  const [toast, setToast] = useState('')

  const likedIdsRef = useRef(likedIds)
  const homeScrollPosition = useRef(Number(readSessionJson(HOME_SCROLL_SESSION_KEY, 0)) || 0)
  const toastTimer = useRef(null)
  const onCustomerAuthenticatedRef = useRef(onCustomerAuthenticated)
  const accountHydrated = useRef(false)
  const accountSaveTimer = useRef(null)
  const accountSnapshot = useRef('')
  const accountStateRef = useRef(emptyAccountState())
  const remoteAccountRef = useRef(emptyAccountState())
  const pendingAccountSnapshot = useRef('')
  const accountSaveQueue = useRef(Promise.resolve())
  const accountSaveRevision = useRef(0)
  const productReturnSection = useRef(null)
  const finalizedPaidOrderIds = useRef(new Set())
  const paymentRecoveryAttempts = useRef(new Set())
  const finalizePaidOrderLocallyRef = useRef(null)
  const productHistoryActive = useRef(false)
  const productsHistoryActive = useRef(false)
  const productsReturnCatalog = useRef(null)
  const checkoutHistoryActive = useRef(false)
  const orderSuccessHistoryActive = useRef(false)
  const activeUserUid = useRef(null)
  const historyRouteSynced = useRef(false)

  const notify = useCallback((message, duration = TOAST_DURATION_MS) => {
    setToast(message)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), duration)
  }, [])

  useEffect(() => () => clearTimeout(toastTimer.current), [])

  useEffect(() => {
    onCustomerAuthenticatedRef.current = onCustomerAuthenticated
  }, [onCustomerAuthenticated])

  const selectCatalog = useCallback((selection) => {
    const next = { ...EMPTY_CATALOG_SELECTION, ...selection }
    setCategory(next.category)
    setCategoryId(next.categoryId)
    setCategoryRoutePath(next.categoryRoutePath)
    setSubcategory(next.subcategory)
    setSubcategoryId(next.subcategoryId)
    setSubcategoryRoutePath(next.subcategoryRoutePath)
  }, [])

  // Closes every storefront view, then opens the requested one.
  const showView = useCallback((view = null, page = null) => {
    setSuccessfulOrder(null)
    setCheckoutOpen(false)
    setSelectedProduct(null)
    setReviewsOpen(false)
    setProductsOpen(view === 'products')
    setCategoriesOpen(view === 'categories')
    setContentPage(view === 'content' ? page : null)
    setAccountSection(null)
  }, [])

  const showProtectedRoute = useCallback(
    (route) => {
      showView()
      if (route.page === 'order-success') {
        const savedOrder = readSessionJson(ORDER_SUCCESS_SESSION_KEY, null)
        orderSuccessHistoryActive.current = Boolean(savedOrder)
        setSuccessfulOrder(savedOrder)
        setCheckoutOpen(false)
        setAccountSection(savedOrder ? null : 'orders')
      } else if (route.page === 'checkout') {
        checkoutHistoryActive.current = true
        setCheckoutOpen(true)
        setAccountSection(null)
      } else {
        checkoutHistoryActive.current = false
        setCheckoutOpen(false)
        setOrderToViewId(null)
        setAccountSection(route.section)
      }
    },
    [showView],
  )

  useEffect(() => {
    if (contentPage) applyContentPageSeo(contentPage)
  }, [contentPage])

  const finalizePaidOrderLocally = (order) => {
    if (!order?.id || !isPaidOrder(order) || finalizedPaidOrderIds.current.has(order.id)) return
    finalizedPaidOrderIds.current.add(order.id)
    if (order.couponCode) {
      setCouponUsage((current) => ({
        ...current,
        [order.couponCode]: Number(current[order.couponCode] || 0) + 1,
      }))
    }
    if ((order.checkoutMode || 'cart') !== 'cart') return
    const remainingCartItems = removePurchasedItems(
      cartPersistenceRef.current.cartItems,
      order.items,
    )
    const updatedAccount = normalizeAccountState({
      ...accountStateRef.current,
      cartItems: remainingCartItems,
    })
    clearTimeout(accountSaveTimer.current)
    cartPersistenceRef.current = {
      ...cartPersistenceRef.current,
      cartItems: remainingCartItems,
    }
    accountStateRef.current = updatedAccount
    accountSnapshot.current = JSON.stringify(updatedAccount)
    cart.removeMany(order.items.map((item) => variantCartKey(item.productId, item.variantId)))
  }
  finalizePaidOrderLocallyRef.current = finalizePaidOrderLocally

  // Keeps the success page in sync with live order updates.
  useEffect(() => {
    if (!successfulOrder?.id) return
    const latestOrder = orders.find((order) => order.id === successfulOrder.id)
    if (!latestOrder) return
    finalizePaidOrderLocallyRef.current?.(latestOrder)
    if (isPaidOrder(latestOrder)) {
      clearCheckoutSession(user?.uid)
      setCheckoutSelection(null)
    }
    if (JSON.stringify(latestOrder) === JSON.stringify(successfulOrder)) return
    setSuccessfulOrder(latestOrder)
    storeSuccessfulOrder(latestOrder)
  }, [orders, successfulOrder, user?.uid])

  // Restores the redirect result and reconciles payments left pending (e.g. tab closed mid-payment).
  useEffect(() => {
    if (!user?.uid || !orders.length) return undefined
    let active = true
    const providerOrderId = new URLSearchParams(window.location.search).get('order_id')
    const rememberedPayment = readPendingCashfreeOrder()
    const rememberedForUser = rememberedPayment?.uid === user.uid
    const redirectedOrder = providerOrderId
      ? orders.find((order) => order.cashfreeOrderId === providerOrderId)
      : rememberedForUser
        ? orders.find((order) => order.id === rememberedPayment.orderId)
        : null

    if (redirectedOrder) {
      if (window.location.pathname === '/order-success') {
        setSuccessfulOrder(redirectedOrder)
        storeSuccessfulOrder(redirectedOrder)
      }
      if (
        !isPendingStatus(redirectedOrder) &&
        rememberedForUser &&
        rememberedPayment.orderId === redirectedOrder.id
      ) {
        clearPendingCashfreeOrder()
      }
    }

    recoverPendingCashfreePayments({
      orders,
      verifyPayment: verifyCustomerCashfreePayment,
      attemptedKeys: paymentRecoveryAttempts.current,
    }).then((recoveredOrders) => {
      if (!active || !recoveredOrders.length) return
      const recoveredById = new Map(recoveredOrders.map((order) => [order.id, order]))
      recoveredOrders.forEach((order) => finalizePaidOrderLocallyRef.current?.(order))
      if (recoveredOrders.some((order) => !isPendingStatus(order))) clearPendingCashfreeOrder()
      setOrders((current) => current.map((order) => recoveredById.get(order.id) || order))
      setSuccessfulOrder((current) => {
        const recovered = current?.id ? recoveredById.get(current.id) : null
        if (!recovered) return current
        storeSuccessfulOrder(recovered)
        return recovered
      })
    })
    return () => {
      active = false
    }
  }, [user?.uid, orders])

  const clearAuthenticatedState = useCallback(() => {
    clearCheckoutSession(activeUserUid.current)
    accountHydrated.current = false
    accountSnapshot.current = ''
    clearTimeout(accountSaveTimer.current)
    cartPersistenceRef.current = emptyAccountState()
    likedIdsRef.current = []
    accountStateRef.current = emptyAccountState()
    remoteAccountRef.current = emptyAccountState()
    pendingAccountSnapshot.current = ''
    accountSaveRevision.current += 1
    activeUserUid.current = null
    paymentRecoveryAttempts.current.clear()
    sessionStorage.removeItem(ORDER_SUCCESS_SESSION_KEY)
    setOrders([])
    setUserReturns([])
    setLikedIds([])
    setSavedAddresses([])
    setSavedPayments([])
    setCouponUsage({})
    setSuccessfulOrder(null)
    setOrderToViewId(null)
    setCheckoutOpen(false)
    setCheckoutSelection(null)
    setAccountSection(null)
    setLogoutConfirmOpen(false)
    setPendingCheckout(false)
    setPendingCart(false)
    setPendingWishlistRequest(null)
    hydrateCart({})
    setUser(null)
    setAccountReady(false)
    setAccountError('')
  }, [hydrateCart])

  const applyAccountToState = useCallback(
    (account) => {
      setLikedIds(account.wishlistIds)
      setSavedAddresses(account.addresses)
      setSavedPayments(account.paymentMethods)
      hydrateCart(account)
    },
    [hydrateCart],
  )

  // Reverts local account state to the last server-confirmed copy.
  const rollbackAccountState = useCallback(() => {
    pendingAccountSnapshot.current = ''
    const rollbackAccount = remoteAccountRef.current
    accountStateRef.current = rollbackAccount
    accountSnapshot.current = JSON.stringify(rollbackAccount)
    applyAccountToState(rollbackAccount)
  }, [applyAccountToState])

  // Serialises account writes so older saves can never overwrite newer ones.
  const enqueueAccountSave = useCallback((uid, account) => {
    const save = accountSaveQueue.current
      .catch(() => undefined)
      .then(() => saveUserAccount(uid, account))
    accountSaveQueue.current = save
    return save
  }, [])

  const signOutDisabledAccount = useCallback(() => {
    clearAuthenticatedState()
    setAuthStatus('unauthenticated')
    notify(ACCOUNT_DISABLED_MESSAGE, ERROR_TOAST_DURATION_MS)
    void signOutUser().catch(() => undefined)
  }, [clearAuthenticatedState, notify])

  const startUserSession = useCallback(
    (authenticatedUser) => {
      const session = transitionAccountSession(activeUserUid, authenticatedUser.uid)
      if (session.shouldClearPreviousUser) {
        clearAuthenticatedState()
        // clearAuthenticatedState also clears the active UID.
        activeUserUid.current = authenticatedUser.uid
      }
      if (session.userChanged) {
        setAccountReady(false)
        setAccountError('')
      }
      setUser(authenticatedUser)
      setAuthStatus('authenticated')
      onCustomerAuthenticatedRef.current?.(authenticatedUser)
    },
    [clearAuthenticatedState],
  )

  useEffect(() => {
    if (!user?.uid) return
    setCheckoutSelection((current) => {
      if (current) {
        writeCheckoutSelection(user.uid, current)
        return current
      }
      return readCheckoutSelection(user.uid)
    })
  }, [user?.uid])

  // Re-read whenever checkout opens so the draft is always fresh.
  const checkoutDraft = useMemo(
    () => readCheckoutDraft(user?.uid),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [checkoutOpen, user?.uid],
  )
  const persistCheckoutDraft = useCallback(
    (draft) => writeCheckoutDraft(user?.uid, draft),
    [user?.uid],
  )
  const customerEmail = user?.email || ''
  const customerCoupons = useMemo(
    () =>
      coupons.map((coupon) => ({
        ...coupon,
        usageBy: customerEmail
          ? { [customerEmail.trim().toLowerCase()]: Number(couponUsage[coupon.code] || 0) }
          : {},
      })),
    [couponUsage, coupons, customerEmail],
  )
  const activeCheckoutItems = useMemo(
    () => (checkoutSelection ? resolveCheckoutSelection(checkoutSelection, products) : cart.items),
    [cart.items, checkoutSelection, products],
  )

  useEffect(() => {
    cartPersistenceRef.current = cartPersistence
    likedIdsRef.current = likedIds
    accountStateRef.current = normalizeAccountState({
      wishlistIds: likedIds,
      addresses: savedAddresses,
      paymentMethods: savedPayments,
      ...cartPersistence,
    })
  }, [cartPersistence, likedIds, savedAddresses, savedPayments])

  // Route <-> view synchronisation (initial load, back/forward, legacy URLs).
  useEffect(() => {
    let active = true
    const handleRouteChange = async (event) => {
      replaceLegacyHashRoute(products, taxonomyRoutes)
      const isPopState = event?.type === 'popstate'
      const shouldResetScroll = isPopState || !historyRouteSynced.current
      const restoredScrollPosition = isPopState
        ? Math.max(0, Number(event.state?.prideScrollPosition) || 0)
        : 0
      historyRouteSynced.current = true
      const resetScroll = () => {
        if (shouldResetScroll && !window.location.hash) restoreScroll(restoredScrollPosition)
      }

      const protectedRoute = getProtectedRoute(window.location.pathname)
      if (protectedRoute && authStatus === 'loading') return
      if (protectedRoute && authStatus === 'unauthenticated') {
        rememberIntendedRoute(protectedRoute.path)
        window.history.replaceState({ prideProtectedRedirect: protectedRoute.path }, '', '/')
        checkoutHistoryActive.current = false
        setCheckoutOpen(false)
        setSuccessfulOrder(null)
        setAccountSection(null)
        setCategoriesOpen(false)
        setAuthOpen(true)
        return
      }
      if (protectedRoute && authStatus === 'authenticated') {
        orderSuccessHistoryActive.current = false
        checkoutHistoryActive.current = false
        showProtectedRoute(protectedRoute)
        resetScroll()
        return
      }

      if (orderSuccessHistoryActive.current && window.location.pathname !== '/order-success') {
        setSuccessfulOrder(null)
        orderSuccessHistoryActive.current = false
      }
      if (checkoutHistoryActive.current && window.location.pathname !== CHECKOUT_PATH) {
        setCheckoutOpen(false)
        checkoutHistoryActive.current = false
      }

      const publicPath = parsePublicPath(window.location.pathname)
      if (publicPath?.type === 'content') {
        showView('content', publicPath.contentPage)
        resetScroll()
        return
      }
      if (publicPath?.type !== 'product') setProductRouteStatus('')
      if (publicPath?.type === 'categories') {
        showView('categories')
        resetScroll()
        return
      }
      setCategoriesOpen(false)

      if (publicPath?.type === 'product') {
        let resolvedProduct =
          products.find((product) => String(product.slug || '') === publicPath.productId) ||
          products.find((product) => String(product.id) === publicPath.productId)
        if (!resolvedProduct) {
          setProductRouteStatus('pending')
          if (productsLoading) return
          try {
            resolvedProduct = await getProductBySlugOrId(publicPath.productId)
          } catch {
            if (active) setProductRouteStatus('error')
            return
          }
          if (!active) return
        }
        if (!resolvedProduct) {
          setProductRouteStatus('not-found')
          productHistoryActive.current = false
          setSelectedProduct(null)
          setReviewsOpen(false)
          setProductsOpen(false)
          setContentPage(null)
          setAccountSection(null)
          resetScroll()
          return
        }
        const isLegacyIdPath = window.location.pathname.startsWith('/product/id/')
        const legacyIdRoute = Boolean(
          resolvedProduct.slug &&
            (isLegacyIdPath || String(resolvedProduct.id) === publicPath.productId),
        )
        if (isLegacyIdPath || (legacyIdRoute && resolvedProduct.slug !== publicPath.productId)) {
          window.history.replaceState(
            { prideProduct: resolvedProduct.id },
            '',
            `${getProductPath(resolvedProduct)}${publicPath.reviews ? '/reviews' : ''}${window.location.search}`,
          )
        }
        setProductRouteStatus('ready')
        productHistoryActive.current = true
        setSelectedProduct(resolvedProduct)
        setReviewsOpen(Boolean(publicPath.reviews))
        setProductsOpen(false)
        setContentPage(null)
        setAccountSection(null)
        resetScroll()
        return
      }

      if (publicPath?.type === 'products' || publicPath?.type === 'category') {
        const route = resolveCatalogRoute(publicPath, taxonomyRoutes)
        productsHistoryActive.current = true
        productHistoryActive.current = false
        productReturnSection.current = null
        setProductsOpen(true)
        setSelectedProduct(null)
        setReviewsOpen(false)
        setAccountSection(null)
        selectCatalog({
          category: route.categoryName || 'All',
          categoryId: route.categoryRoute?.id || '',
          categoryRoutePath: route.categoryRoute?.path || '',
          subcategory: route.subcategoryRoute?.name || '',
          subcategoryId: route.subcategoryRoute?.id || '',
          subcategoryRoutePath: route.subcategoryRoute?.path || '',
        })
        setQuery(route.query)
        resetScroll()
        return
      }

      if (productHistoryActive.current) {
        setSelectedProduct(null)
        setReviewsOpen(false)
        setAccountSection(productReturnSection.current)
        productReturnSection.current = null
        productHistoryActive.current = false
      }
      if (productsHistoryActive.current) {
        setProductsOpen(false)
        productsHistoryActive.current = false
        if (productsReturnCatalog.current) {
          setQuery(productsReturnCatalog.current.query)
          setCategory(productsReturnCatalog.current.category)
          productsReturnCatalog.current = null
        }
      }
      if (window.location.pathname === '/') {
        setAccountSection(null)
        setContentPage(null)
        if (shouldResetScroll) restoreScroll(homeScrollPosition.current)
      }
    }
    handleRouteChange()
    window.addEventListener('popstate', handleRouteChange)
    return () => {
      active = false
      window.removeEventListener('popstate', handleRouteChange)
    }
  }, [authStatus, products, productsLoading, taxonomyRoutes, selectCatalog, showView, showProtectedRoute])

  useEffect(
    () =>
      observeUserSession(
        (authenticatedUser) => {
          if (authenticatedUser) {
            startUserSession(authenticatedUser)
            return
          }
          if (activeUserUid.current) clearAuthenticatedState()
          else setUser(null)
          activeUserUid.current = null
          setAuthStatus('unauthenticated')
        },
        (error, { terminal = true } = {}) => {
          if (terminal) {
            clearAuthenticatedState()
            setAuthStatus('unauthenticated')
          }
          notify(error.message, ERROR_TOAST_DURATION_MS)
        },
      ),
    [clearAuthenticatedState, notify, startUserSession],
  )

  // Live account, order and return subscriptions for the signed-in user.
  useEffect(() => {
    accountHydrated.current = false
    accountSnapshot.current = ''
    if (!user?.uid) return undefined

    const handleError = () => notify(ACCOUNT_LOAD_TOAST_MESSAGE, ERROR_TOAST_DURATION_MS)
    const handleAccountError = (error) => {
      if (error?.code === 'permission-denied') {
        signOutDisabledAccount()
        return
      }
      setAccountError(ACCOUNT_LOAD_ERROR_MESSAGE)
      handleError()
    }
    const unsubscribers = [
      subscribeToUserAccount(
        user.uid,
        (account) => {
          if (DISABLED_ACCOUNT_STATUSES.includes(String(account.status || '').trim().toLowerCase())) {
            signOutDisabledAccount()
            return
          }
          setUser((current) =>
            current?.uid === user.uid
              ? {
                  ...current,
                  gstDetails: account.gstDetails || null,
                  gstProfiles: Array.isArray(account.gstProfiles) ? account.gstProfiles : [],
                }
              : current,
          )
          const remoteAccount = normalizeAccountState(account)
          const remoteSnapshot = JSON.stringify(remoteAccount)
          remoteAccountRef.current = remoteAccount
          const keepPendingAccount =
            pendingAccountSnapshot.current && pendingAccountSnapshot.current !== remoteSnapshot
          if (pendingAccountSnapshot.current === remoteSnapshot) {
            pendingAccountSnapshot.current = ''
          }
          const synchronizedAccount = keepPendingAccount ? accountStateRef.current : remoteAccount
          const nextAccount = accountHydrated.current
            ? synchronizedAccount
            : mergeInitialGuestAccount(synchronizedAccount, {
                wishlistIds: likedIdsRef.current,
                ...cartPersistenceRef.current,
              })
          accountSnapshot.current = JSON.stringify(
            accountHydrated.current ? nextAccount : remoteAccount,
          )
          accountStateRef.current = nextAccount
          applyAccountToState(nextAccount)
          accountHydrated.current = true
          setAccountReady(true)
          setAccountError('')
        },
        handleAccountError,
      ),
      subscribeToUserOrders(user.uid, setOrders, handleError),
      subscribeToUserReturns(user.uid, setUserReturns, handleError),
    ]
    return () => {
      accountHydrated.current = false
      clearTimeout(accountSaveTimer.current)
      unsubscribers.forEach((unsubscribe) => unsubscribe())
    }
  }, [user?.uid, accountLoadAttempt, applyAccountToState, notify, signOutDisabledAccount])

  useEffect(() => {
    if (!user?.uid) return undefined
    let active = true
    getCustomerCouponUsage()
      .then((usage) => {
        if (active) setCouponUsage(usage)
      })
      .catch(() => {
        if (active) setCouponUsage({})
      })
    return () => {
      active = false
    }
  }, [user?.uid])

  // Debounced account persistence (wishlist, addresses, payments, cart).
  useEffect(() => {
    if (!user?.uid || !accountHydrated.current) return undefined
    const account = {
      wishlistIds: likedIds,
      addresses: savedAddresses,
      paymentMethods: savedPayments,
      ...cartPersistence,
    }
    const serializedAccount = JSON.stringify(account)
    if (serializedAccount === accountSnapshot.current) return undefined
    accountSnapshot.current = serializedAccount
    pendingAccountSnapshot.current = serializedAccount
    const revision = ++accountSaveRevision.current
    const uid = user.uid
    clearTimeout(accountSaveTimer.current)
    accountSaveTimer.current = setTimeout(() => {
      void enqueueAccountSave(uid, account).catch((error) => {
        if (revision !== accountSaveRevision.current || activeUserUid.current !== uid) return
        rollbackAccountState()
        setToast(error.message)
      })
    }, ACCOUNT_SAVE_DEBOUNCE_MS)
    return () => clearTimeout(accountSaveTimer.current)
  }, [cartPersistence, enqueueAccountSave, likedIds, rollbackAccountState, savedAddresses, savedPayments, user?.uid])

  const filteredProducts = useMemo(() => {
    const matchesCategory = (product) =>
      category === 'All' ||
      (categoryId && product.categoryId
        ? String(product.categoryId) === String(categoryId)
        : product.category === category)
    const matchesSubcategory = (product) =>
      !subcategory ||
      (subcategoryId && product.subcategoryId
        ? String(product.subcategoryId) === String(subcategoryId)
        : product.subcategory === subcategory)

    return sortCatalogProducts(
      products.filter(
        (product) =>
          matchesCategory(product) &&
          matchesSubcategory(product) &&
          matchesProductQuery(product, query),
      ),
      sortBy,
    )
  }, [products, query, category, categoryId, subcategory, subcategoryId, sortBy])

  const suggestedProducts = useMemo(() => {
    const queryMatches = normalizeSearchQuery(query)
      ? products.filter((product) => matchesProductQuery(product, query))
      : []
    const popularProducts = [...products].sort(
      (a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating,
    )
    const uniqueProducts = new Map(
      [...queryMatches, ...popularProducts].map((product) => [product.id, product]),
    )
    return [...uniqueProducts.values()].slice(0, 4)
  }, [products, query])

  const wishlistProducts = useMemo(() => {
    const liked = new Set(likedIds)
    return products.filter((product) => liked.has(product.id))
  }, [products, likedIds])

  const liveSelectedProduct = useMemo(
    () =>
      selectedProduct
        ? products.find((product) => String(product.id) === String(selectedProduct.id)) ||
          selectedProduct
        : null,
    [products, selectedProduct],
  )
  const relatedProducts = useMemo(() => {
    if (!liveSelectedProduct) return []
    const others = products.filter((product) => product.id !== liveSelectedProduct.id)
    const sameCategory = others.filter((product) => product.category === liveSelectedProduct.category)
    const otherRelevant = others
      .filter((product) => product.category !== liveSelectedProduct.category)
      .sort((a, b) => Number(b.featured) - Number(a.featured) || b.rating - a.rating)
    return [...sameCategory, ...otherRelevant].slice(0, 4)
  }, [products, liveSelectedProduct])
  const selectedProductReviews = useMemo(
    () =>
      liveSelectedProduct
        ? reviews.filter((review) => String(review.productId) === String(liveSelectedProduct.id))
        : [],
    [reviews, liveSelectedProduct],
  )

  const resetToStorefront = () => {
    if (window.location.pathname !== '/' || getProtectedRoute(window.location.pathname)) {
      window.history.replaceState(null, '', '/')
    }
    orderSuccessHistoryActive.current = false
    checkoutHistoryActive.current = false
    productHistoryActive.current = false
    productReturnSection.current = null
    productsHistoryActive.current = false
    productsReturnCatalog.current = null
    setOrderToViewId(null)
    showView()
  }

  const rememberHomeScrollPosition = () => {
    if (window.location.pathname !== '/') return
    homeScrollPosition.current = Math.max(window.scrollY, 0)
    sessionStorage.setItem(HOME_SCROLL_SESSION_KEY, JSON.stringify(homeScrollPosition.current))
  }

  const rememberCurrentRouteScroll = () => {
    window.history.replaceState(
      { ...(window.history.state || {}), prideScrollPosition: Math.max(window.scrollY, 0) },
      '',
      `${window.location.pathname}${window.location.search}${window.location.hash}`,
    )
  }

  const navigateHome = () => {
    resetToStorefront()
    setQuery('')
    selectCatalog()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const navigateToContentPage = (page) => {
    const pagePath = CONTENT_PAGE_PATHS[page]
    if (!pagePath) return
    rememberHomeScrollPosition()
    if (window.location.pathname !== pagePath) {
      window.history.pushState({ prideContentPage: page, prideContentPageReturn: true }, '', pagePath)
    }
    showView('content', page)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const closeContentPage = () => {
    if (
      getContentPageFromPath(window.location.pathname) &&
      window.history.state?.prideContentPageReturn
    ) {
      window.history.back()
      return
    }
    navigateHome()
  }

  const navigateToProducts = (nextCategory = 'All', nextQuery = '') => {
    rememberHomeScrollPosition()
    const productsPath = createProductsPath(nextCategory, nextQuery)
    if (!productsOpen) productsReturnCatalog.current = { query, category }
    if (`${window.location.pathname}${window.location.search}` !== productsPath) {
      window.history.pushState(
        { prideProducts: true, prideProductsReturn: true, category: nextCategory },
        '',
        productsPath,
      )
    }
    productsHistoryActive.current = true
    showView('products')
    setQuery(nextQuery)
    selectCatalog({ category: nextCategory })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const navigateToCategory = (selectedCategory) => {
    const nextCategory = selectedCategory?.name || String(selectedCategory || '')
    if (!nextCategory) return
    rememberHomeScrollPosition()
    const categoryRoute = findCategoryRoute(
      taxonomyRoutes.categories,
      selectedCategory?.id,
      nextCategory,
    )
    if (!categoryRoute) return
    if (!productsOpen) productsReturnCatalog.current = { query, category }
    window.history.pushState(
      { prideProducts: true, prideProductsReturn: true, category: nextCategory },
      '',
      categoryRoute.path,
    )
    productsHistoryActive.current = true
    showView('products')
    setQuery('')
    selectCatalog({
      category: nextCategory,
      categoryId: categoryRoute.id,
      categoryRoutePath: categoryRoute.path,
    })
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const navigateToCategories = () => {
    rememberHomeScrollPosition()
    if (window.location.pathname !== '/categories') {
      window.history.pushState({ prideCategories: true, prideCategoriesReturn: true }, '', '/categories')
    }
    showView('categories')
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const closeCategories = () => {
    if (window.history.state?.prideCategoriesReturn) {
      window.history.back()
      return
    }
    navigateHome()
  }

  const closeProducts = () => {
    const currentPublicPath = parsePublicPath(window.location.pathname)
    if (
      (window.location.pathname === '/products' ||
        currentPublicPath?.type === 'products' ||
        currentPublicPath?.type === 'category') &&
      window.history.state?.prideProductsReturn
    ) {
      window.history.back()
      return
    }
    setProductsOpen(false)
    navigateHome()
  }

  const handleProductsCategory = (nextCategory, categoryRecord) => {
    const isObject = typeof nextCategory === 'object'
    const categoryName = isObject ? nextCategory.name : nextCategory
    const categoryRecordId = categoryRecord?.id || (isObject && nextCategory.id)
    const categoryRoute =
      categoryName === 'All'
        ? null
        : findCategoryRoute(taxonomyRoutes.categories, categoryRecordId, categoryName)
    if (categoryName !== 'All' && !categoryRoute) return
    const nextUrl = new URL(
      categoryRoute?.path || createProductsPath('All', query),
      window.location.origin,
    )
    if (query.trim()) nextUrl.searchParams.set('query', query.trim())
    window.history.replaceState(
      { ...window.history.state, prideProducts: true, category: categoryName },
      '',
      `${nextUrl.pathname}${nextUrl.search}`,
    )
    selectCatalog({
      category: categoryName,
      categoryId: categoryRoute?.id || '',
      categoryRoutePath: categoryRoute?.path || '',
    })
    scrollToCatalogAfterPaint()
  }

  const handleProductsSubcategory = (categoryName, nextSubcategory, categoryRecord, subcategoryRecord) => {
    const categoryRoute = findCategoryRoute(taxonomyRoutes.categories, categoryRecord?.id, categoryName)
    const subcategoryRoute = subcategoryRecord?.id
      ? taxonomyRoutes.subcategories.find((item) => String(item.id) === String(subcategoryRecord.id))
      : taxonomyRoutes.subcategories.find(
          (item) =>
            String(item.categoryId) === String(categoryRoute?.id) &&
            sameText(item.name, nextSubcategory),
        )
    if (!categoryRoute || !subcategoryRoute) return
    const nextUrl = new URL(subcategoryRoute.path, window.location.origin)
    if (query.trim()) nextUrl.searchParams.set('query', query.trim())
    window.history.replaceState(
      { ...window.history.state, prideProducts: true, category: categoryName, subcategory: nextSubcategory },
      '',
      `${nextUrl.pathname}${nextUrl.search}`,
    )
    selectCatalog({
      category: categoryName,
      categoryId: categoryRoute.id,
      categoryRoutePath: categoryRoute.path,
      subcategory: nextSubcategory,
      subcategoryId: subcategoryRoute.id,
      subcategoryRoutePath: subcategoryRoute.path,
    })
  }

  const handleProductsSearch = (nextQuery) => {
    setQuery(nextQuery)
    const nextUrl = new URL(categoryRoutePath || createProductsPath('All'), window.location.origin)
    if (nextQuery.trim()) nextUrl.searchParams.set('query', nextQuery.trim())
    else nextUrl.searchParams.delete('query')
    window.history.replaceState(
      { ...window.history.state, prideProducts: true, category },
      '',
      `${nextUrl.pathname}${nextUrl.search}`,
    )
    scrollToCatalogAfterPaint()
  }

  const handleSearchSubmit = (nextQuery) => {
    if (window.location.pathname === '/products') {
      setCategory('All')
      setQuery(nextQuery)
      window.history.replaceState(
        { ...window.history.state, prideProducts: true, category: 'All' },
        '',
        createProductsPath('All', nextQuery),
      )
      scrollToCatalogAfterPaint()
      return
    }
    if (window.location.pathname.startsWith('/product-category/')) {
      handleProductsSearch(nextQuery)
      return
    }
    navigateToProducts('All', nextQuery)
  }

  const addToWishlist = (productId) =>
    setLikedIds((current) => (current.includes(productId) ? current : [...current, productId]))

  const handleLike = (productId) => {
    if (!user) {
      setPendingWishlistRequest({ productId })
      rememberIntendedRoute('/wishlist')
      setAuthOpen(true)
      notify('Please login or sign up to save products to your wishlist')
      return
    }
    setLikedIds((current) =>
      current.includes(productId)
        ? current.filter((id) => id !== productId)
        : [...current, productId],
    )
  }

  const handleAdd = (product, quantity = 1) => {
    if (productHasVariants(product) && !product.selectedVariantId) {
      navigateToProduct(product)
      notify(`Select a variant for ${product.name} before adding it to your cart`)
      return
    }
    if (!cart.add(product, quantity)) {
      notify(`${product.name} is currently out of stock`)
      return
    }
    const minimumOrderQuantity = getProductMinimumOrderQuantity(product)
    const minimumApplied = (Number(quantity) || 1) < minimumOrderQuantity
    notify(
      `${product.name} added to your cart${minimumApplied ? ` · MOQ ${minimumOrderQuantity} applied` : ''}`,
    )
  }

  const navigateToProduct = (product) => {
    rememberCurrentRouteScroll()
    rememberHomeScrollPosition()
    if (!productHistoryActive.current) productReturnSection.current = accountSection
    productHistoryActive.current = true
    const productPath = getProductPath(product)
    if (window.location.pathname !== productPath) {
      window.history.pushState({ prideProduct: product.id }, '', productPath)
    }
    setSelectedProduct(product)
    setReviewsOpen(false)
    setCategoriesOpen(false)
    setAccountSection(null)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const closeProductDetails = () => {
    if (window.location.pathname.startsWith('/product/')) {
      if (!window.history.state?.prideProduct) {
        navigateHome()
        return
      }
      window.history.back()
      return
    }
    setSelectedProduct(null)
  }

  const navigateToReviews = () => {
    if (!liveSelectedProduct) return
    const reviewsPath = `${getProductPath(liveSelectedProduct)}/reviews`
    if (window.location.pathname !== reviewsPath) {
      window.history.pushState({ prideProductReviews: liveSelectedProduct.id }, '', reviewsPath)
    }
    setReviewsOpen(true)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const closeReviews = () => {
    if (window.location.pathname.endsWith('/reviews')) {
      if (window.history.state?.prideProductReviews) {
        window.history.back()
      } else if (liveSelectedProduct) {
        window.history.replaceState(
          { prideProduct: liveSelectedProduct.id },
          '',
          getProductPath(liveSelectedProduct),
        )
        setReviewsOpen(false)
      }
      return
    }
    setReviewsOpen(false)
  }

  const navigateToProtectedPath = (path, { replace = false, authenticated = false } = {}) => {
    const route = getProtectedRoute(path)
    if (!route) return false
    if (!authenticated && (authStatus !== 'authenticated' || !user)) {
      rememberIntendedRoute(route.path)
      if (getProtectedRoute(window.location.pathname)) {
        window.history.replaceState({ prideProtectedRedirect: route.path }, '', '/')
      }
      setAuthOpen(true)
      return false
    }

    rememberCurrentRouteScroll()
    rememberHomeScrollPosition()
    sessionStorage.removeItem(INTENDED_ROUTE_SESSION_KEY)
    if (window.location.pathname !== route.path) {
      window.history[replace ? 'replaceState' : 'pushState'](
        { prideProtectedRoute: route.path, prideProtectedReturn: !replace },
        '',
        route.path,
      )
    }
    showProtectedRoute(route)
    window.scrollTo({ top: 0, behavior: 'auto' })
    return true
  }

  const navigateToCheckout = (options) => {
    if (!navigateToProtectedPath(CHECKOUT_PATH, options)) return
    checkoutHistoryActive.current = true
    setCheckoutOpen(true)
    setAccountSection(null)
  }

  const closeCheckout = () => {
    if (window.location.pathname === CHECKOUT_PATH && window.history.state?.prideProtectedReturn) {
      window.history.back()
      return
    }
    if (window.location.pathname === CHECKOUT_PATH) {
      window.history.replaceState(null, '', '/')
    }
    setCheckoutOpen(false)
  }

  const closeOrderSuccess = () => {
    if (window.location.pathname === '/order-success') {
      window.history.back()
      return
    }
    setSuccessfulOrder(null)
  }

  const viewSuccessfulOrder = () => {
    navigateToProtectedPath('/orders', { replace: true })
    orderSuccessHistoryActive.current = false
    checkoutHistoryActive.current = false
    productHistoryActive.current = false
    productReturnSection.current = null
    setOrderToViewId(successfulOrder?.id || null)
    setSuccessfulOrder(null)
    setSelectedProduct(null)
    setReviewsOpen(false)
    setAccountSection('orders')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const handleBuyNow = (product, quantity) => {
    if (productHasVariants(product) && !product.selectedVariantId) {
      navigateToProduct(product)
      notify(`Select a variant for ${product.name} before buying`)
      return
    }
    const selection = createBuyNowSelection(product, quantity)
    const [checkoutItem] = resolveCheckoutSelection(selection, products)
    if (
      !selection ||
      !checkoutItem ||
      !hasValidPrice(checkoutItem.product.price) ||
      Number(checkoutItem.product.stock) < checkoutItem.quantity
    ) {
      notify('Unable to prepare this product for checkout')
      return
    }
    notify(`${product.name} is ready for checkout`)
    handleCheckout({ skipCartValidation: true, selection })
  }

  const handleAuthSuccess = (authenticatedUser, mode) => {
    startUserSession(authenticatedUser)
    const firstName = authenticatedUser.name.split(' ')[0]
    const verificationSent = authenticatedUser.verificationEmailSent
    notify(
      mode === 'signup'
        ? verificationSent
          ? `Welcome to Pride, ${firstName}! Check your email to verify your account.`
          : `Welcome to Pride, ${firstName}!`
        : verificationSent
          ? `Welcome back, ${firstName}! Verify your email to enable mobile login.`
          : `Welcome back, ${firstName}!`,
    )
    const wishlistProductId = pendingWishlistRequest?.productId
    const intendedRoute = getProtectedRoute(sessionStorage.getItem(INTENDED_ROUTE_SESSION_KEY))
    if (intendedRoute) {
      if (wishlistProductId != null) addToWishlist(wishlistProductId)
      setPendingCheckout(false)
      setPendingCart(false)
      setPendingWishlistRequest(null)
      navigateToProtectedPath(intendedRoute.path, { authenticated: true })
      return
    }
    if (pendingCheckout) {
      setPendingCheckout(false)
      navigateToCheckout({ authenticated: true })
    }
    if (pendingCart) {
      setPendingCart(false)
      navigateToProtectedPath('/cart', { authenticated: true })
    }
    if (pendingWishlistRequest) {
      if (wishlistProductId != null) addToWishlist(wishlistProductId)
      setPendingWishlistRequest(null)
      navigateToProtectedPath('/wishlist', { authenticated: true })
    }
  }

  const handleUpdateUser = async (updatedUser) => {
    try {
      const savedUser = await saveUserProfile(updatedUser)
      setUser(savedUser)
      onCustomerAuthenticatedRef.current?.(savedUser)
      notify(
        savedUser.emailChangePending
          ? 'Profile updated. Verify the new email address before it changes.'
          : 'Profile updated successfully',
      )
    } catch (error) {
      notify(error.message || 'Unable to update your profile.')
    }
  }

  const persistAddresses = (nextAddresses, successMessage) => {
    const nextAccount = normalizeAccountState({
      ...accountStateRef.current,
      addresses: nextAddresses,
    })
    const serializedAccount = JSON.stringify(nextAccount)
    const revision = ++accountSaveRevision.current
    const uid = user?.uid
    clearTimeout(accountSaveTimer.current)
    pendingAccountSnapshot.current = serializedAccount
    accountStateRef.current = nextAccount
    accountSnapshot.current = serializedAccount
    setSavedAddresses(nextAccount.addresses)

    if (!uid) return nextAccount.addresses
    const isLatestSave = () =>
      revision === accountSaveRevision.current && activeUserUid.current === uid
    void enqueueAccountSave(uid, nextAccount)
      .then(() => {
        if (isLatestSave()) notify(successMessage)
      })
      .catch((error) => {
        if (!isLatestSave()) return
        rollbackAccountState()
        notify(error.message || 'Unable to save the address.')
      })
    return nextAccount.addresses
  }

  const handleSaveAddress = (address) => {
    const result = upsertSavedAddress(
      accountStateRef.current.addresses,
      normalizeAddress(address),
      globalThis.crypto?.randomUUID?.() || `address-${Date.now()}`,
    )
    persistAddresses(
      result.addresses,
      result.existed ? 'Address updated successfully' : 'Address saved successfully',
    )
    return result.savedAddress
  }

  const hasSavedAddress = (addressId) =>
    accountStateRef.current.addresses.some((item) => String(item.id) === String(addressId))

  const handleDeleteAddress = (addressId) => {
    if (!hasSavedAddress(addressId)) return
    persistAddresses(
      removeSavedAddress(accountStateRef.current.addresses, addressId),
      'Address deleted',
    )
  }

  const handleDefaultAddress = (addressId) => {
    if (!hasSavedAddress(addressId)) return
    persistAddresses(
      setDefaultSavedAddress(accountStateRef.current.addresses, addressId),
      'Default delivery address updated',
    )
  }

  const handleSavePayment = (payment) => {
    const exists = savedPayments.some((item) => item.id === payment.id)
    let next = exists
      ? savedPayments.map((item) => (item.id === payment.id ? payment : item))
      : [...savedPayments, { ...payment, id: `payment-${Date.now()}` }]
    const savedPayment = next.find((item) => item.id === payment.id) || next[next.length - 1]
    if (savedPayment.isDefault || next.length === 1) {
      next = next.map((item) => ({ ...item, isDefault: item.id === savedPayment.id }))
    }
    setSavedPayments(next)
    notify(exists ? 'Payment method updated' : 'Payment method saved securely')
  }

  const handleDeletePayment = (paymentId) => {
    const remaining = savedPayments.filter((item) => item.id !== paymentId)
    if (remaining.length && !remaining.some((item) => item.isDefault)) {
      remaining[0] = { ...remaining[0], isDefault: true }
    }
    setSavedPayments(remaining)
    notify('Payment method deleted')
  }

  const handleDefaultPayment = (paymentId) => {
    setSavedPayments(savedPayments.map((item) => ({ ...item, isDefault: item.id === paymentId })))
    notify('Default payment method updated')
  }

  const handleLogout = async () => {
    if (getProtectedRoute(window.location.pathname)) {
      window.history.replaceState(null, '', '/')
    }
    try {
      clearTimeout(accountSaveTimer.current)
      if (user?.uid && accountHydrated.current) {
        // Best-effort final save, capped so logout is never blocked.
        await Promise.race([
          saveUserAccount(user.uid, accountStateRef.current).catch(() => undefined),
          new Promise((resolve) => window.setTimeout(resolve, LOGOUT_SAVE_TIMEOUT_MS)),
        ])
      }
      await signOutUser()
      clearAuthenticatedState()
      setAuthStatus('unauthenticated')
      notify('You have been logged out successfully')
    } catch (error) {
      notify(error.message || 'Unable to log out. Please try again.')
    }
  }

  const handleProfileSelect = (section) => {
    setOrderToViewId(null)
    const path = getProtectedPathForSection(section)
    if (path) navigateToProtectedPath(path)
  }

  const openWishlist = () => {
    if (!user) setPendingWishlistRequest({ productId: null })
    navigateToProtectedPath('/wishlist')
  }

  const navigateToCart = () => {
    if (!user) setPendingCart(true)
    navigateToProtectedPath('/cart')
  }

  const handleRemoveCartItem = (itemKey) => {
    const target = (cartPersistenceRef.current.cartItems || []).find(
      (item) => variantCartKey(item.productId, item.variantId) === itemKey,
    )
    if (target) cart.remove(itemKey)
  }

  const isBuyNowCheckout = checkoutSelection?.mode === 'buy-now'

  const updateBuyNowItems = (transformItems) => {
    setCheckoutSelection((current) => {
      if (!current?.items) return current
      const nextItems = transformItems(current.items)
      if (!nextItems.length) {
        closeCheckout()
        return null
      }
      const nextSelection = { ...current, items: nextItems }
      writeCheckoutSelection(user?.uid, nextSelection)
      return nextSelection
    })
  }

  const handleCheckoutUpdateQuantity = (itemKey, delta) => {
    if (!isBuyNowCheckout) {
      cart.changeQuantity(itemKey, delta)
      return
    }
    updateBuyNowItems((items) =>
      items
        .map((item) => {
          if (variantCartKey(item.productId, item.variantId) !== itemKey) return item
          const nextQuantity = item.quantity + delta
          return nextQuantity > 0 ? { ...item, quantity: nextQuantity } : item
        })
        .filter((item) => item.quantity > 0),
    )
  }

  const handleCheckoutRemoveItem = (itemKey) => {
    if (!isBuyNowCheckout) {
      cart.remove(itemKey)
      return
    }
    updateBuyNowItems((items) =>
      items.filter((item) => variantCartKey(item.productId, item.variantId) !== itemKey),
    )
  }

  const handleOpenPolicy = (policyKey) => {
    const path = CONTENT_PAGE_PATHS[policyKey]
    if (path) window.open(path, '_blank')
  }

  const handleAccountSectionChange = (nextSection) => {
    setOrderToViewId(null)
    const path = getProtectedPathForSection(nextSection)
    if (path) navigateToProtectedPath(path, { replace: true })
  }

  const closeAccountPanel = () => {
    setOrderToViewId(null)
    if (getProtectedRoute(window.location.pathname) && window.history.state?.prideProtectedReturn) {
      window.history.back()
      return
    }
    if (getProtectedRoute(window.location.pathname)) {
      window.history.replaceState(null, '', '/')
    }
    setAccountSection(null)
  }

  const retryAccountData = () => {
    setAccountReady(false)
    setAccountError('')
    setAccountLoadAttempt((attempt) => attempt + 1)
  }

  const handleAccountCheckout = (checkoutOptions) => {
    setAccountSection(null)
    handleCheckout({ ...checkoutOptions, selection: null })
  }

  const handleCheckout = ({ couponCode = '', skipCartValidation = false, selection = null } = {}) => {
    const normalizedSelection = normalizeCheckoutSelection(selection)
    const checkoutItems = normalizedSelection
      ? resolveCheckoutSelection(normalizedSelection, products)
      : cart.items
    const hasUnavailableItems = checkoutItems.some(
      ({ product, quantity }) =>
        !hasValidPrice(product.price) ||
        Number(product.stock) <= 0 ||
        quantity > Number(product.stock),
    )
    setCheckoutCouponCode(couponCode)
    if (
      !checkoutItems.length ||
      hasUnavailableItems ||
      (!skipCartValidation && cart.issues.removedProductCount > 0)
    ) {
      notify('Review unavailable or updated cart items before checkout')
      return
    }
    setCheckoutSelection(normalizedSelection)
    writeCheckoutSelection(user?.uid, normalizedSelection)
    if (user) {
      navigateToCheckout()
      return
    }
    setPendingCheckout(true)
    setAuthOpen(true)
    notify('Please login or sign up to continue to checkout')
  }

  // Ensures unsaved cart/account edits reach the server before payment starts.
  const flushPendingAccountChanges = async () => {
    if (!user?.uid) return
    clearTimeout(accountSaveTimer.current)
    if (!pendingAccountSnapshot.current) {
      await accountSaveQueue.current.catch(() => undefined)
      return
    }
    const account = accountStateRef.current
    await enqueueAccountSave(user.uid, account)
    if (pendingAccountSnapshot.current === JSON.stringify(account)) {
      pendingAccountSnapshot.current = ''
    }
  }

  const buildCashfreeOrder = (checkoutDetails, placedMoment) => ({
    clientRequestId: checkoutDetails.requestId,
    checkoutMode: isBuyNowCheckout ? 'buy-now' : 'cart',
    expectedTotalPaise: checkoutDetails.expectedTotalPaise,
    customer: user?.name || 'Pride customer',
    email: user?.email || '',
    date: placedMoment.date,
    total: formatCurrency(checkoutDetails.total ?? cart.subtotal),
    discount: checkoutDetails.discount || 0,
    deliveryCharges: checkoutDetails.shipping || 0,
    taxAmount: checkoutDetails.tax || 0,
    couponCode: checkoutDetails.couponCode || '',
    itemsCount: activeCheckoutItems.reduce((sum, item) => sum + item.quantity, 0),
    status: 'Pending',
    orderTime: placedMoment.time,
    deliveryDate: checkoutDetails.delivery?.estimatedDate || 'Being scheduled',
    deliveryOption: checkoutDetails.delivery?.name || 'Standard delivery',
    paymentStatus: 'Pending',
    paymentDate: null,
    shippingAddress: checkoutDetails.address || null,
    billingAddress: checkoutDetails.billingAddress || checkoutDetails.address || null,
    gstProfile: checkoutDetails.gstProfile || null,
    deliveryId: checkoutDetails.delivery?.id || 'standard',
    paymentMethod: 'Cashfree',
    paymentEnvironment: 'Cashfree Production',
    items: activeCheckoutItems.map(checkoutItemRequest),
  })

  const handlePlaceOrder = async (checkoutDetails = {}, retryOrder = null) => {
    await loadCashfreeScript()
    const order = retryOrder
      ? {
          ...retryOrder,
          expectedTotalPaise: Number(retryOrder.totalPaise),
          paymentMethod: 'Cashfree',
        }
      : buildCashfreeOrder(checkoutDetails, createOrderMoment())

    const paymentAttempt = await runCashfreeCheckout({
      order,
      createOrder: async (pendingOrder) =>
        (await onNewOrder?.(pendingOrder)) || { order: pendingOrder },
      openCheckout: async (paymentSessionId) => {
        if (typeof window.Cashfree !== 'function') {
          throw new Error('Cashfree checkout could not be loaded.')
        }
        const cashfree = window.Cashfree({ mode: 'production' })
        return cashfree.checkout({ paymentSessionId, redirectTarget: '_modal' })
      },
      verifyPayment: verifyCustomerCashfreePayment,
      onOrderCreated: (pendingOrder) => {
        localStorage.setItem(
          PENDING_CASHFREE_ORDER_STORAGE_KEY,
          JSON.stringify({ uid: user?.uid || '', orderId: pendingOrder.id }),
        )
      },
    })

    const savedOrder = paymentAttempt.order
    if (!isPendingStatus(savedOrder)) clearPendingCashfreeOrder()
    finalizePaidOrderLocally(savedOrder)
    setOrders((current) =>
      current.some((item) => item.id === savedOrder.id)
        ? current.map((item) => (item.id === savedOrder.id ? savedOrder : item))
        : [savedOrder, ...current],
    )

    if (paymentAttempt.outcome === 'pending') {
      return {
        ...savedOrder,
        keepCheckoutOpen: true,
        message: PAYMENT_PENDING_MESSAGE,
        notice: {
          tone: 'blue',
          heading: 'Payment verification in progress',
          description: PAYMENT_PENDING_MESSAGE,
        },
      }
    }

    if (paymentAttempt.outcome === 'failed') {
      const safelyCancelled =
        String(savedOrder.status || '').toLowerCase() === 'cancelled' &&
        savedOrder.inventoryState === 'released'
      const safelyExpired =
        safelyCancelled &&
        String(savedOrder.paymentStatus || '').toLowerCase() === 'expired'
      const message = safelyExpired
        ? PAYMENT_SESSION_EXPIRED_MESSAGE
        : safelyCancelled
          ? PAYMENT_RETRY_MESSAGE
          : PAYMENT_CHECKING_MESSAGE
      return {
        ...savedOrder,
        keepCheckoutOpen: true,
        restartCheckout: safelyCancelled,
        message,
        notice: safelyCancelled
          ? {
              tone: 'amber',
              heading: safelyExpired ? 'Payment session expired' : 'Payment not completed',
              description: message,
              retrySafe: true,
            }
          : {
              tone: 'blue',
              heading: 'Payment verification in progress',
              description: message,
            },
      }
    }

    storeSuccessfulOrder(savedOrder)
    orderSuccessHistoryActive.current = true
    window.history.replaceState({ prideOrderSuccess: savedOrder.id }, '', '/order-success')
    setSuccessfulOrder(savedOrder)
    setCheckoutOpen(false)
    setCheckoutSelection(null)
    clearCheckoutSession(user?.uid)
    checkoutHistoryActive.current = false
    window.scrollTo({ top: 0, behavior: 'auto' })
    const orderDisplayId = getOrderDisplayId(savedOrder)
    if (paymentAttempt.outcome === 'paid') {
      notify(`Payment verified. Order ${orderDisplayId} is confirmed.`)
    } else if (paymentAttempt.outcome === 'refund_pending') {
      notify(`Refund for order ${orderDisplayId} is being processed.`)
    } else if (paymentAttempt.outcome === 'refund_action_required') {
      notify(`Refund for order ${orderDisplayId} requires support review.`)
    }
    return savedOrder
  }

  const handleCancelUserOrder = async (orderId) => {
    const order = orders.find((item) => item.id === orderId)
    if (!order || !CANCELLABLE_ORDER_STATUSES.includes(order.status)) {
      notify('This order can no longer be cancelled')
      return false
    }
    try {
      const savedOrder = await onCancelOrder?.(orderId)
      if (savedOrder) {
        setOrders((current) => current.map((item) => (item.id === orderId ? savedOrder : item)))
      }
      try {
        const remembered = JSON.parse(
          localStorage.getItem(PENDING_CASHFREE_ORDER_STORAGE_KEY) || 'null',
        )
        if (remembered?.orderId === orderId) clearPendingCashfreeOrder()
      } catch {
        clearPendingCashfreeOrder()
      }
      notify(`Order ${getOrderDisplayId(savedOrder || order)} cancelled successfully`)
      return true
    } catch (error) {
      notify(error.message || 'Unable to cancel the order')
      return false
    }
  }

  const syncSuccessfulOrder = (order) => {
    setSuccessfulOrder(order)
    setOrders((current) => current.map((item) => (item.id === order.id ? order : item)))
    storeSuccessfulOrder(order)
  }

  const handleVerifyCashfreeOrder = async () => {
    if (!successfulOrder?.id) return
    try {
      const { order: verifiedOrder } = await verifyCustomerCashfreePayment(successfulOrder.id)
      if (!verifiedOrder) return
      finalizePaidOrderLocally(verifiedOrder)
      syncSuccessfulOrder(verifiedOrder)
    } catch {
      notify(PAYMENT_UNVERIFIED_MESSAGE)
    }
  }

  const handleRetryCashfreePayment = async () => {
    if (!successfulOrder?.id || cashfreeRetrying) return
    setCashfreeRetrying(true)
    try {
      const verification = await verifyCustomerCashfreePayment(successfulOrder.id)
      const latestOrder = verification.order || successfulOrder
      syncSuccessfulOrder(latestOrder)
      if (getCashfreePaymentOutcome(latestOrder) !== 'failed') {
        notify('This payment is not ready to retry. Check its status again shortly.')
        return
      }
      await handlePlaceOrder({}, latestOrder)
    } catch {
      // The retry may have failed after the payment went through, so re-check before reporting.
      try {
        const verification = await verifyCustomerCashfreePayment(successfulOrder.id)
        const latestOrder = verification.order || successfulOrder
        syncSuccessfulOrder(latestOrder)
        notify(
          getCashfreePaymentOutcome(latestOrder) === 'paid'
            ? 'Payment verified successfully. Your order is confirmed.'
            : PAYMENT_UNVERIFIED_MESSAGE,
        )
      } catch {
        notify(PAYMENT_UNVERIFIED_MESSAGE)
      }
    } finally {
      setCashfreeRetrying(false)
    }
  }

  const handleSubmitFeedback = async (orderId, feedback) => {
    try {
      await onSubmitOrderFeedback?.(orderId, feedback)
      setOrders((current) =>
        current.map((order) => (order.id === orderId ? { ...order, feedback } : order)),
      )
      notify('Thank you. Your feedback was submitted successfully')
    } catch (error) {
      notify(error.message || 'Unable to submit your feedback')
    }
  }

  const handleCreateReturnRequest = async (orderId, details) => {
    try {
      const request = await onCreateReturnRequest?.(orderId, details)
      if (request) {
        setUserReturns((current) =>
          current.some((item) => item.id === request.id) ? current : [request, ...current],
        )
        notify('Return request submitted successfully')
      }
      return request
    } catch (error) {
      notify(error.message || 'Unable to submit the return request')
      throw error
    }
  }

  const ContentPage = contentPage ? CONTENT_PAGE_COMPONENTS[contentPage] : null
  const passwordActionParams = new URLSearchParams(window.location.search)
  const passwordResetActionRequested = passwordActionParams.get('mode') === 'resetPassword'
  const passwordResetActionCode = passwordActionParams.get('oobCode') || ''
  const requestedPublicRoute = parsePublicPath(window.location.pathname)
  const requestedProtectedRoute = getProtectedRoute(window.location.pathname)
  const protectedAuthPending = authStatus === 'loading' && Boolean(requestedProtectedRoute)
  const protectedAccountDataOpen = checkoutOpen || Boolean(accountSection)
  const catalogDataRequired = checkoutOpen || ['cart', 'wishlist'].includes(accountSection)
  const protectedDataPending =
    protectedAccountDataOpen &&
    authStatus === 'authenticated' &&
    !accountError &&
    (!accountReady || (catalogDataRequired && productsLoading))
  const protectedDataError =
    protectedAccountDataOpen && (accountError || (catalogDataRequired ? productsError : ''))
  const isProductRoute = requestedPublicRoute?.type === 'product'
  const publicProductPending =
    isProductRoute && !liveSelectedProduct && (productsLoading || productRouteStatus === 'pending')
  const publicProductNotFound =
    isProductRoute && !liveSelectedProduct && productRouteStatus === 'not-found'
  const publicProductError =
    isProductRoute &&
    !liveSelectedProduct &&
    !productsLoading &&
    (productsError || productRouteStatus === 'error')
  const homepageOpen =
    !isProductRoute &&
    !liveSelectedProduct &&
    !ContentPage &&
    !productsOpen &&
    !categoriesOpen &&
    !checkoutOpen &&
    !successfulOrder &&
    !accountSection &&
    !requestedProtectedRoute
  const isAuthenticatedUser = authStatus === 'authenticated' && Boolean(user)
  const checkoutPageKey = `${checkoutSelection?.mode || 'cart'}-${
    checkoutSelection?.items
      ?.map((item) => variantCartKey(item.productId, item.variantId))
      .join('-') || 'all'
  }`

  useEffect(() => {
    const destinationReady = isProductRoute
      ? Boolean(liveSelectedProduct) || publicProductNotFound || publicProductError
      : !productsLoading
    if (destinationReady) document.documentElement.dataset.prideAppReady = 'true'
  }, [isProductRoute, liveSelectedProduct, productsLoading, publicProductError, publicProductNotFound])

  const renderMainContent = () => {
    if (publicProductPending) return <ProductDetailsSkeleton />
    if (publicProductNotFound) {
      return (
        <StatusCard
          title="Product not found"
          description="This product is not available from Pride Circuit."
        >
          <button
            type="button"
            onClick={() => navigateToProducts('All')}
            className={`mt-5 ${PRIMARY_BUTTON_CLASS}`}
          >
            Browse products
          </button>
        </StatusCard>
      )
    }
    if (publicProductError) {
      return (
        <StatusCard
          title="Product details are temporarily unavailable"
          description="We could not load the public catalog. Please retry in a moment."
        >
          <button type="button" onClick={onRetryProducts} className={`mt-5 ${PRIMARY_BUTTON_CLASS}`}>
            Retry loading
          </button>
        </StatusCard>
      )
    }
    if (protectedAuthPending || protectedDataPending) {
      return requestedProtectedRoute?.page === 'checkout' ? (
        <CheckoutPageSkeleton />
      ) : (
        <LoadingSection
          label={
            protectedDataPending
              ? 'Loading your latest saved data from Firebase…'
              : 'Checking your account…'
          }
        />
      )
    }
    if (protectedDataError) {
      return (
        <StatusCard title="Account data is unavailable" description={protectedDataError}>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {accountError && (
              <button type="button" onClick={retryAccountData} className={PRIMARY_BUTTON_CLASS}>
                Retry loading
              </button>
            )}
            <BackButton
              onClick={checkoutOpen ? closeCheckout : closeAccountPanel}
            >
              Back to store
            </BackButton>
          </div>
        </StatusCard>
      )
    }
    if (successfulOrder && isAuthenticatedUser) {
      return (
        <OrderSuccessPage
          order={successfulOrder}
          onVerifyPayment={handleVerifyCashfreeOrder}
          onRetryPayment={handleRetryCashfreePayment}
          paymentRetrying={cashfreeRetrying}
          onContinueShopping={closeOrderSuccess}
          onViewOrders={viewSuccessfulOrder}
        />
      )
    }
    if (checkoutOpen && isAuthenticatedUser) {
      return (
        <CheckoutPage
          key={checkoutPageKey}
          items={activeCheckoutItems}
          initialCouponCode={checkoutCouponCode}
          coupons={customerCoupons}
          savedAddresses={savedAddresses}
          savedPayments={savedPayments}
          user={user}
          onSaveAddress={handleSaveAddress}
          onPrepareCheckout={flushPendingAccountChanges}
          onBack={closeCheckout}
          onPlaceOrder={handlePlaceOrder}
          onUpdateQuantity={handleCheckoutUpdateQuantity}
          onRemoveItem={handleCheckoutRemoveItem}
          onOpenPolicy={handleOpenPolicy}
          checkoutMode={isBuyNowCheckout ? 'buy-now' : 'cart'}
          shippingSettings={shippingSettings}
          taxSettings={invoiceSettings.tax}
          minimumOrderEnabled={minimumOrderEnabled}
          storeName={adminSettings.store.name}
          initialDraft={checkoutDraft}
          onDraftChange={persistCheckoutDraft}
        />
      )
    }
    if (liveSelectedProduct && reviewsOpen) {
      return (
        <ProductReviewsPage
          product={liveSelectedProduct}
          reviews={selectedProductReviews}
          onBack={closeReviews}
        />
      )
    }
    if (liveSelectedProduct) {
      return (
        <ProductDetailsPage
          key={liveSelectedProduct.id}
          product={liveSelectedProduct}
          relatedProducts={relatedProducts}
          deliveryAddress={savedAddresses.find((address) => address.isDefault) || savedAddresses[0]}
          likedIds={user ? likedIds : []}
          onBack={closeProductDetails}
          onLike={handleLike}
          onAdd={handleAdd}
          onBuyNow={handleBuyNow}
          onViewProduct={navigateToProduct}
          onViewAllReviews={navigateToReviews}
          shippingSettings={shippingSettings}
          taxSettings={invoiceSettings.tax}
          returnPolicyDefaults={adminSettings.returnPolicyDefaults}
          reviews={selectedProductReviews}
        />
      )
    }
    if (categoriesOpen) {
      return (
        <AllCategoriesPage
          categories={categories}
          products={products}
          loading={productsLoading || categoriesLoading}
          onBack={closeCategories}
          onSelect={navigateToCategory}
        />
      )
    }
    if (ContentPage) return <ContentPage onBack={closeContentPage} />
    if (productsOpen) {
      return (
        <ProductsPage
          products={products}
          filteredProducts={filteredProducts}
          suggestedProducts={suggestedProducts}
          categories={categories}
          subcategories={subcategories}
          query={query}
          activeCategory={category}
          activeCategoryId={categoryId}
          activeSubcategory={subcategory}
          sortBy={sortBy}
          likedIds={user ? likedIds : []}
          loading={productsLoading}
          error={productsError}
          onRetry={onRetryProducts}
          onBack={closeProducts}
          onQueryChange={setQuery}
          onSearchSubmit={handleProductsSearch}
          onCategoryChange={handleProductsCategory}
          onSubcategoryChange={handleProductsSubcategory}
          onSortChange={setSortBy}
          onProductSelect={navigateToProduct}
          onLike={handleLike}
          onAdd={handleAdd}
          onBuyNow={handleBuyNow}
        />
      )
    }
    return null
  }

  return (
    <div className="customer-shell min-h-screen overflow-x-clip bg-[#f7f8f5] pb-[calc(5rem+env(safe-area-inset-bottom))] sm:pb-16 lg:pb-0">
      {homepageOpen && <HomeSeo />}
      {!isProductRoute && categoriesOpen && <CategoriesSeo />}
      {isProductRoute && liveSelectedProduct && <ProductSeo product={liveSelectedProduct} />}
      {isProductRoute && publicProductNotFound && <ProductSeo product={null} notFound />}
      {!isProductRoute && !liveSelectedProduct && productsOpen && (
        <CatalogSeo
          category={category}
          subcategory={subcategory}
          routePath={subcategoryRoutePath || categoryRoutePath}
          products={filteredProducts}
        />
      )}
      <Header
        products={products}
        searchQuery={query}
        user={user}
        authStatus={authStatus}
        cartCount={cart.count}
        wishlistCount={user ? likedIds.length : 0}
        accountSection={accountSection}
        productsOpen={productsOpen}
        contentPageOpen={Boolean(ContentPage) || categoriesOpen}
        onHome={navigateHome}
        onProductsOpen={() => navigateToProducts('All')}
        onCartOpen={navigateToCart}
        onWishlistOpen={openWishlist}
        onSearch={setQuery}
        onSearchSubmit={handleSearchSubmit}
        onProductSelect={navigateToProduct}
        onAuthOpen={() => setAuthOpen(true)}
        onProfileSelect={handleProfileSelect}
        onLogout={() => setLogoutConfirmOpen(true)}
        hidePhoneNavigation={authOpen && !passwordResetActionRequested}
      />
      <Suspense fallback={<LoadingSection label="Loading page…" />}>
        <main>
          <div hidden={!homepageOpen} aria-hidden={!homepageOpen || undefined}>
            <HomeScrollReveal>
              <HeroSection banner={marketingSettings?.homeBanner} onShopNow={scrollToCatalog} />
              <CategoryStrip
                categories={categories}
                products={products}
                promotions={marketingSettings?.categoryPromotions}
                onSelect={navigateToCategory}
                onViewAll={navigateToCategories}
              />
              <HomepageProductSections
                products={products}
                initialLoading={productsLoading && products.length === 0}
                categories={categories}
                featuredProductIds={marketingSettings?.featuredProductIds || []}
                likedIds={user ? likedIds : []}
                onLike={handleLike}
                onAdd={handleAdd}
                onBuyNow={handleBuyNow}
                onView={navigateToProduct}
              />
            </HomeScrollReveal>
          </div>
          {renderMainContent()}
        </main>
      </Suspense>
      {!checkoutOpen && (
        <Footer onBeSellerClick={onBeSellerClick} onPageOpen={navigateToContentPage} />
      )}

      {authOpen && !passwordResetActionRequested && (
        <Suspense fallback={null}>
          <AuthModal
            key={authInitialMode}
            initialMode={authInitialMode}
            open
            onClose={() => {
              setAuthOpen(false)
              setAuthInitialMode('login')
              sessionStorage.removeItem(INTENDED_ROUTE_SESSION_KEY)
              setPendingCheckout(false)
              setPendingCart(false)
              setPendingWishlistRequest(null)
            }}
            onSuccess={handleAuthSuccess}
          />
        </Suspense>
      )}
      {passwordResetActionRequested && (
        <Suspense fallback={null}>
          <PasswordResetModal
            key={passwordResetActionCode || 'invalid-reset-code'}
            actionCode={passwordResetActionCode}
            onComplete={() => {
              window.history.replaceState(null, '', '/')
              setAuthInitialMode('login')
              setAuthOpen(true)
            }}
            onRequestNewLink={() => {
              window.history.replaceState(null, '', '/')
              setAuthInitialMode('forgot')
              setAuthOpen(true)
            }}
          />
        </Suspense>
      )}
      {isAuthenticatedUser && accountReady && !protectedDataPending && !protectedDataError && (
        <Suspense fallback={null}>
          <AccountPanel
            key={orderToViewId || 'account-panel'}
            section={accountSection}
            user={user}
            wishlistProducts={wishlistProducts}
            orders={orders}
            returnRequests={userReturns}
            coupons={customerCoupons}
            initialOrderId={orderToViewId}
            cartItems={cart.items}
            savedCartItems={cart.savedItems}
            cartIssues={cart.issues}
            savedAddresses={savedAddresses}
            savedPayments={savedPayments}
            onSectionChange={handleAccountSectionChange}
            onClose={closeAccountPanel}
            onUpdateUser={handleUpdateUser}
            onRemoveWishlist={handleLike}
            onViewProduct={navigateToProduct}
            onAddToCart={handleAdd}
            onChangeQuantity={cart.changeQuantity}
            onRemoveCartItem={handleRemoveCartItem}
            onSaveCartItem={cart.saveForLater}
            onMoveSavedItemToCart={cart.moveToCart}
            onRemoveSavedItem={cart.removeSaved}
            onDismissUnavailableCartItems={cart.removeUnavailable}
            onSaveAddress={handleSaveAddress}
            onDeleteAddress={handleDeleteAddress}
            onSetDefaultAddress={handleDefaultAddress}
            onSavePayment={handleSavePayment}
            onDeletePayment={handleDeletePayment}
            onSetDefaultPayment={handleDefaultPayment}
            onCheckout={handleAccountCheckout}
            onCreateReturnRequest={handleCreateReturnRequest}
            onCancelOrder={handleCancelUserOrder}
            onSubmitOrderFeedback={handleSubmitFeedback}
            onLogout={handleLogout}
            shippingSettings={shippingSettings}
            invoiceSettings={invoiceSettings}
            minimumOrderEnabled={minimumOrderEnabled}
            returnPolicyDefaults={adminSettings.returnPolicyDefaults}
          />
        </Suspense>
      )}
      {logoutConfirmOpen && (
        <Suspense fallback={null}>
          <LogoutConfirmation
            onCancel={() => setLogoutConfirmOpen(false)}
            onConfirm={() => {
              setLogoutConfirmOpen(false)
              handleLogout()
            }}
          />
        </Suspense>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 z-[60] flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-3 rounded-full bg-slate-950 px-5 py-3.5 text-xs font-bold text-white shadow-2xl sm:bottom-5">
          <CheckCircle2 size={17} className="shrink-0 text-[#8fd0a4]" />
          <span className="flex-1 truncate">{toast}</span>
          <button type="button" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  )
}
