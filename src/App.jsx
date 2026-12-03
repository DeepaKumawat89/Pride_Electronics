// import { lazy, Suspense, useEffect, useRef, useState } from 'react'
// import { onIdTokenChanged } from 'firebase/auth'
// import UserApp from './user/UserApp'
// import MaintenancePage from './user/components/pages/MaintenancePage'
// import { initialMarketingSettings } from './data/marketing'
// import { initialShippingSettings } from './data/shipping'
// import { initialInvoiceSettings } from './data/invoice'
// import { initialAdminSettings } from './data/adminSettings'
// import {
//   adjustProductStock,
// } from './admin/utils/inventory'
// import {
//   transitionReturnRequest,
// } from './admin/utils/returns'
// import {
//   createProduct,
//   createProductId,
//   getProducts,
//   removeProduct,
//   saveProduct,
//   saveProducts,
//   subscribeToProducts,
//   updateProductRatingStats,
// } from './firebase/products'
// import {
//   copyProductImages,
//   MAX_PRODUCT_IMAGES,
//   MIN_PRODUCT_IMAGES,
//   removeProductImages,
//   uploadProductImages,
//   uploadVariantImages,
// } from './firebase/productImages'
// import { auth } from './firebase/firebase'
// import {
//   getPublicCollectionValues,
//   getPublishedReviews,
//   getPublicSetting,
//   removeRecord,
//   saveRecord,
//   saveRecords,
//   saveSetting,
//   subscribeToCollection,
//   subscribeToSetting,
// } from './firebase/storeData'
// import {
//   getMaintenanceMode,
//   getInitialMaintenanceState,
//   subscribeToMaintenanceMode,
//   updateMaintenanceMode,
// } from './firebase/maintenance'
// import {
//   cancelCustomerOrder,
//   createCustomerReturn,
//   placeCustomerOrder,
//   submitCustomerOrderFeedback,
// } from './firebase/customerData'
// import {
//   updateCustomerAccountStatus,
//   updateInvoiceSettings as saveInvoiceSettings,
//   requestCashfreeRefund,
//   updateOrderStatus as updateAdminOrderStatus,
//   adjustInventory as adjustAdminInventory,
//   auditRefundInventory as auditAdminRefundInventory,
// } from './firebase/adminData'
// import {
//   categoryForProduct,
//   legacySubcategoriesForProducts,
//   legacyTaxonomyPatch,
//   normalizeProductTaxonomy,
//   productBelongsToCategory,
//   productBelongsToSubcategory,
//   subcategoryForProduct,
// } from './utils/catalogTaxonomy'
// import { productForStorefront } from './utils/productVariants'

// const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))

// const STOREFRONT_CACHE_KEY = 'pride_storefront_cache_v1'
// const STOREFRONT_CACHE_TTL_MS = 2 * 60 * 1000
// const HOMEPAGE_COLLECTION_CACHE_TTL_MS = 10 * 60 * 1000
// let publicProductsRequest = null
// let publicHomepageRequest = null

// const readStorefrontCache = () => {
//   try {
//     const cached = JSON.parse(sessionStorage.getItem(STOREFRONT_CACHE_KEY) || 'null')
//     return cached && typeof cached === 'object' ? cached : null
//   } catch {
//     return null
//   }
// }

// let storefrontMemoryCache = readStorefrontCache()

// const updateStorefrontCache = (patch) => {
//   storefrontMemoryCache = { ...(storefrontMemoryCache || {}), ...patch }
//   try {
//     sessionStorage.setItem(
//       STOREFRONT_CACHE_KEY,
//       JSON.stringify(storefrontMemoryCache),
//     )
//   } catch {
//     // A full or disabled session store should not block the storefront.
//   }
// }

// const getPublicProductsOnce = () => {
//   if (!publicProductsRequest) {
//     publicProductsRequest = getProducts().finally(() => {
//       publicProductsRequest = null
//     })
//   }
//   return publicProductsRequest
// }

// const getPublicHomepageOnce = () => {
//   if (!publicHomepageRequest) {
//     publicHomepageRequest = Promise.all([
//       getPublicCollectionValues('coupons'),
//       getPublicCollectionValues('categories'),
//       getPublicCollectionValues('subcategories'),
//       getPublicSetting('marketing'),
//       getPublicSetting('shipping'),
//       getPublicSetting('storefront'),
//     ]).finally(() => {
//       publicHomepageRequest = null
//     })
//   }
//   return publicHomepageRequest
// }

// const keepCurrentIfUnchanged = (current, next) =>
//   JSON.stringify(current) === JSON.stringify(next) ? current : next

// const getChangedProducts = (currentProducts, nextProducts) =>
//   nextProducts.filter((nextProduct) => {
//     const currentProduct = currentProducts.find(
//       (product) => product.id === nextProduct.id,
//     )
//     return JSON.stringify(currentProduct) !== JSON.stringify(nextProduct)
//   })

// const prepareProductVariants = async (productId, variants = [], currentVariants = []) => {
//   const uploadedPaths = []
//   const replacedPaths = []
//   const prepared = []
//   try {
//     for (const variant of variants) {
//       const { imageFiles = [], ...fields } = variant
//       const current = currentVariants.find((item) => String(item.id) === String(variant.id))
//       let media = {
//         images: fields.images || current?.images || [],
//         imageStoragePaths: fields.imageStoragePaths || current?.imageStoragePaths || [],
//         thumbnails: fields.thumbnails || current?.thumbnails || [],
//         thumbnailStoragePaths:
//           fields.thumbnailStoragePaths || current?.thumbnailStoragePaths || [],
//       }
//       if (imageFiles.length) {
//         const uploaded = await uploadVariantImages(productId, variant.id, imageFiles)
//         uploadedPaths.push(...uploaded.paths, ...uploaded.thumbnailPaths)
//         replacedPaths.push(
//           ...(current?.imageStoragePaths || []),
//           ...(current?.thumbnailStoragePaths || []),
//         )
//         media = {
//           images: uploaded.urls,
//           imageStoragePaths: uploaded.paths,
//           thumbnails: uploaded.thumbnailUrls,
//           thumbnailStoragePaths: uploaded.thumbnailPaths,
//         }
//       }
//       prepared.push({
//         ...fields,
//         ...media,
//         image: media.images[0] || '',
//         thumbnail: media.thumbnails[0] || media.images[0] || '',
//         stock: Math.max(0, Number(fields.stock) || 0),
//         reservedStock: current
//           ? Math.max(
//               Number(current.reservedStock || 0),
//               Number(fields.reservedStock || 0),
//             )
//           : 0,
//       })
//     }
//     const retainedIds = new Set(prepared.map((variant) => String(variant.id)))
//     currentVariants.forEach((variant) => {
//       if (!retainedIds.has(String(variant.id))) {
//         replacedPaths.push(...(variant.imageStoragePaths || []))
//         replacedPaths.push(...(variant.thumbnailStoragePaths || []))
//       }
//     })
//     return { variants: prepared, uploadedPaths, replacedPaths }
//   } catch (error) {
//     await removeProductImages(uploadedPaths, {
//       ignoreErrors: true,
//       skipAuthorizationCheck: true,
//     })
//     throw error
//   }
// }
// const mergeSetting = (fallback, stored) =>
//   stored
//     ? Object.fromEntries(
//         Object.entries(fallback).map(([section, defaultValue]) => [
//           section,
//           Array.isArray(defaultValue)
//             ? stored[section] || defaultValue
//             : typeof defaultValue === 'object'
//               ? { ...defaultValue, ...(stored[section] || {}) }
//               : stored[section] ?? defaultValue,
//         ]),
//       )
//     : fallback

// const dateValue = (value) =>
//   value?.toDate?.().toISOString().slice(0, 10) ||
//   String(value || '').slice(0, 10)

// const customerFromUserRecord = (user) => ({
//   ...user,
//   id: user.id,
//   name: user.name || 'Pride Customer',
//   phone: user.phone || user.mobile || '',
//   role: user.membershipRole || (user.role === 'customer' ? 'Customer' : user.role) || 'Customer',
//   status: user.status || 'Active',
//   joinedDate: user.joinedDate || dateValue(user.createdAt),
//   registrationDate: user.registrationDate || user.joinedDate || dateValue(user.createdAt),
//   ordersCount: Number(user.ordersCount || 0),
//   totalSpent: user.totalSpent || `₹${Number(user.totalSpentValue || 0).toLocaleString('en-IN')}`,
//   addresses: user.addresses || [],
//   wishlist: user.wishlistIds || user.wishlist || [],
// })

// function App() {
//   const [activePortal, setActivePortal] = useState(() =>
//     window.location.pathname.startsWith('/admin') ? 'admin' : 'user',
//   ) // 'user' | 'admin'
//   const storefrontCache = useRef(
//     window.location.pathname.startsWith('/admin') ? null : storefrontMemoryCache,
//   ).current
//   const [productsList, setProductsList] = useState(() => storefrontCache?.products || [])
//   const [productsLoading, setProductsLoading] = useState(
//     () => !storefrontCache?.productsUpdatedAt,
//   )
//   const [productsError, setProductsError] = useState('')
//   const [productsLoadAttempt, setProductsLoadAttempt] = useState(0)
//   const [ordersList, setOrdersList] = useState([])
//   const [refundsList, setRefundsList] = useState([])
//   const [customersList, setCustomersList] = useState([])
//   const [returnsList, setReturnsList] = useState([])
//   const [couponsList, setCouponsList] = useState(() => storefrontCache?.coupons || [])
//   const [categoriesList, setCategoriesList] = useState(() => storefrontCache?.categories || [])
//   const [subcategoriesList, setSubcategoriesList] = useState(() => storefrontCache?.subcategories || [])
//   const [publicReviews, setPublicReviews] = useState([])
//   const [adminReviews, setAdminReviews] = useState([])
//   const [adminAuthenticated, setAdminAuthenticated] = useState(false)
//   const [marketingSettings, setMarketingSettings] = useState(() =>
//     mergeSetting(initialMarketingSettings, storefrontCache?.marketing),
//   )
//   const [shippingSettings, setShippingSettings] = useState(() =>
//     mergeSetting(initialShippingSettings, storefrontCache?.shipping),
//   )
//   const [invoiceSettings, setInvoiceSettings] = useState(() => ({
//     ...initialInvoiceSettings,
//     tax: {
//       ...initialInvoiceSettings.tax,
//       ...(storefrontCache?.storefront?.tax || {}),
//       gstEnabled: true,
//       pricesIncludeTax: false,
//     },
//   }))
//   const [invoiceSettingsLoading, setInvoiceSettingsLoading] = useState(
//     () => !storefrontCache?.homepageUpdatedAt,
//   )
//   const [invoiceSettingsError, setInvoiceSettingsError] = useState('')
//   const [adminSettings, setAdminSettings] = useState(() => ({
//     ...initialAdminSettings,
//     store: { ...initialAdminSettings.store, ...(storefrontCache?.storefront?.store || {}) },
//     payment: { ...initialAdminSettings.payment, ...(storefrontCache?.storefront?.payment || {}) },
//   }))
//   const [initialMaintenanceState] = useState(getInitialMaintenanceState)
//   const [maintenanceEnabled, setMaintenanceEnabled] = useState(
//     initialMaintenanceState.enabled,
//   )
//   const [maintenanceLoading, setMaintenanceLoading] = useState(
//     initialMaintenanceState.loading,
//   )
//   const [maintenanceError, setMaintenanceError] = useState('')
//   const taxonomyMigrationKey = useRef('')

//   useEffect(() => {
//     const syncPortalWithLocation = () =>
//       setActivePortal(
//         window.location.pathname.startsWith('/admin') ? 'admin' : 'user',
//       )
//     window.addEventListener('popstate', syncPortalWithLocation)
//     return () => window.removeEventListener('popstate', syncPortalWithLocation)
//   }, [])

//   useEffect(() => {
//     let active = true
//     const onValue = (enabled) => {
//       if (!active) return
//       setMaintenanceEnabled(enabled)
//       setMaintenanceError('')
//       setMaintenanceLoading(false)
//     }
//     const onError = (error) => {
//       if (!active) return
//       setMaintenanceError(
//         error?.message || 'Unable to confirm the current website status.',
//       )
//       setMaintenanceLoading(false)
//     }
//     if (activePortal === 'admin' && adminAuthenticated) {
//       const unsubscribe = subscribeToMaintenanceMode(onValue, onError)
//       return () => {
//         active = false
//         unsubscribe()
//       }
//     }
//     void getMaintenanceMode()
//       .then(onValue)
//       .catch(onError)
//       .finally(() => {
//         if (active) setMaintenanceLoading(false)
//       })
//     return () => {
//       active = false
//     }
//   }, [activePortal, adminAuthenticated, initialMaintenanceState])

//   useEffect(() => {
//     let active = true
//     let refreshTimer = null
//     let lastPublicRefreshAt = storefrontCache?.productsUpdatedAt || 0
//     const onProducts = (products) => {
//       if (!active) return
//       setProductsList((current) =>
//         keepCurrentIfUnchanged(current, products),
//       )
//       if (activePortal === 'user') {
//         lastPublicRefreshAt = Date.now()
//         updateStorefrontCache({ products, productsUpdatedAt: lastPublicRefreshAt })
//       }
//       setProductsError('')
//       setProductsLoading(false)
//     }
//     const onError = (error) => {
//       if (!active) return
//       const hadCachedProducts = Boolean(lastPublicRefreshAt)
//       if (activePortal === 'user' && productsLoadAttempt === 0) {
//         lastPublicRefreshAt = Date.now()
//       }
//       if (
//         activePortal === 'user' &&
//         productsLoadAttempt === 0 &&
//         hadCachedProducts
//       ) {
//         setProductsLoading(false)
//         return
//       }
//       setProductsError(
//         error?.message || 'Unable to load products from Firestore.',
//       )
//       setProductsLoading(false)
//     }

//     // Public catalog data is not collaborative state. A one-shot read avoids
//     // depending on Firestore's long-lived Listen channel during crawler renders.
//     // Authenticated admins retain real-time inventory updates.
//     if (activePortal === 'admin' && adminAuthenticated) {
//       const unsubscribe = subscribeToProducts(onProducts, onError)
//       return () => {
//         active = false
//         window.clearTimeout(refreshTimer)
//         unsubscribe()
//       }
//     }

//     const schedulePublicRefresh = () => {
//       if (!active || productsLoadAttempt !== 0) return
//       const delay = Math.max(
//         STOREFRONT_CACHE_TTL_MS - (Date.now() - lastPublicRefreshAt),
//         1_000,
//       )
//       refreshTimer = window.setTimeout(() => {
//         if (!active) return
//         if (document.hidden) {
//           lastPublicRefreshAt = Date.now()
//           schedulePublicRefresh()
//           return
//         }
//         void getPublicProductsOnce()
//           .then(onProducts)
//           .catch(onError)
//           .finally(schedulePublicRefresh)
//       }, delay)
//     }

//     const cacheIsFresh =
//       productsLoadAttempt === 0 &&
//       storefrontCache?.productsUpdatedAt &&
//       Date.now() - storefrontCache.productsUpdatedAt < STOREFRONT_CACHE_TTL_MS
//     if (cacheIsFresh) {
//       setProductsLoading(false)
//       schedulePublicRefresh()
//       return () => {
//         active = false
//         window.clearTimeout(refreshTimer)
//       }
//     }

//     void getPublicProductsOnce()
//       .then(onProducts)
//       .catch(onError)
//       .finally(schedulePublicRefresh)
//     return () => {
//       active = false
//       window.clearTimeout(refreshTimer)
//     }
//   }, [activePortal, adminAuthenticated, productsLoadAttempt, storefrontCache])

//   useEffect(() => {
//     const reportError = (error) => {
//       if (activePortal === 'admin') {
//         setProductsError(error.message || 'Unable to load store data from Firestore.')
//       }
//     }
//     const applyMarketing = (value) => {
//       const next = mergeSetting(initialMarketingSettings, value)
//       setMarketingSettings((current) => keepCurrentIfUnchanged(current, next))
//     }
//     const applyShipping = (value) => {
//       const next = mergeSetting(initialShippingSettings, value)
//       setShippingSettings((current) => keepCurrentIfUnchanged(current, next))
//     }
//     const applyStorefront = (value) => {
//         setAdminSettings((current) => keepCurrentIfUnchanged(current, {
//           ...current,
//           store: { ...initialAdminSettings.store, ...(value?.store || {}) },
//           payment: { ...initialAdminSettings.payment, ...(value?.payment || {}) },
//         }))
//         setInvoiceSettings((current) => keepCurrentIfUnchanged(current, {
//           ...current,
//           tax: {
//             ...initialInvoiceSettings.tax,
//             ...(value?.tax || {}),
//             gstEnabled: true,
//             pricesIncludeTax: false,
//           },
//         }))
//         setInvoiceSettingsError('')
//         setInvoiceSettingsLoading(false)
//       }
//     const reportStorefrontError = (error) => {
//         reportError(error)
//         setInvoiceSettingsError(error.message || 'Unable to load public tax settings.')
//         setInvoiceSettingsLoading(false)
//       }

//     if (activePortal === 'admin' && adminAuthenticated) {
//       const unsubscribers = [
//         subscribeToCollection('coupons', setCouponsList, reportError),
//         subscribeToCollection('categories', setCategoriesList, reportError),
//         subscribeToCollection('subcategories', setSubcategoriesList, reportError),
//         subscribeToSetting('marketing', applyMarketing, reportError),
//         subscribeToSetting('shipping', applyShipping, reportError),
//         subscribeToSetting('storefront', applyStorefront, reportStorefrontError),
//       ]
//       return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
//     }

//     let active = true
//     let refreshTimer = null
//     let lastHomepageRefreshAt = storefrontCache?.homepageUpdatedAt || 0
//     const applyHomepageValues = ([
//       coupons,
//       categories,
//       subcategories,
//       marketing,
//       shipping,
//       storefront,
//     ]) => {
//       if (!active) return
//       setCouponsList((current) => keepCurrentIfUnchanged(current, coupons))
//       setCategoriesList((current) => keepCurrentIfUnchanged(current, categories))
//       setSubcategoriesList((current) => keepCurrentIfUnchanged(current, subcategories))
//       applyMarketing(marketing)
//       applyShipping(shipping)
//       applyStorefront(storefront)
//       lastHomepageRefreshAt = Date.now()
//       updateStorefrontCache({
//         coupons,
//         categories,
//         subcategories,
//         marketing,
//         shipping,
//         storefront,
//         homepageUpdatedAt: lastHomepageRefreshAt,
//       })
//     }
//     const handleHomepageError = (error) => {
//       if (!active) return
//       if (!lastHomepageRefreshAt) reportStorefrontError(error)
//       lastHomepageRefreshAt = Date.now()
//     }
//     const scheduleHomepageRefresh = () => {
//       if (!active) return
//       const delay = Math.max(
//         HOMEPAGE_COLLECTION_CACHE_TTL_MS -
//           (Date.now() - lastHomepageRefreshAt),
//         1_000,
//       )
//       refreshTimer = window.setTimeout(() => {
//         if (!active) return
//         if (document.hidden) {
//           lastHomepageRefreshAt = Date.now()
//           scheduleHomepageRefresh()
//           return
//         }
//         void getPublicHomepageOnce()
//           .then(applyHomepageValues)
//           .catch(handleHomepageError)
//           .finally(scheduleHomepageRefresh)
//       }, delay)
//     }
//     const cacheIsFresh =
//       storefrontCache?.homepageUpdatedAt &&
//       Date.now() - storefrontCache.homepageUpdatedAt <
//         HOMEPAGE_COLLECTION_CACHE_TTL_MS
//     if (cacheIsFresh) {
//       scheduleHomepageRefresh()
//       return () => {
//         active = false
//         window.clearTimeout(refreshTimer)
//       }
//     }

//     void getPublicHomepageOnce()
//       .then(applyHomepageValues)
//       .catch(handleHomepageError)
//       .finally(scheduleHomepageRefresh)
//     return () => {
//       active = false
//       window.clearTimeout(refreshTimer)
//     }
//   }, [activePortal, adminAuthenticated, storefrontCache])

//   useEffect(() => {
//     if (activePortal !== 'user') return undefined
//     let active = true
//     void getPublishedReviews()
//       .then((reviews) => {
//         if (active) setPublicReviews(reviews)
//       })
//       .catch(() => {
//         if (active) setPublicReviews([])
//       })
//     return () => {
//       active = false
//     }
//   }, [activePortal])

//   useEffect(() => {
//     if (
//       activePortal !== 'admin' ||
//       !adminAuthenticated ||
//       productsLoading ||
//       !categoriesList.length
//     ) return
//     const legacySubcategories = legacySubcategoriesForProducts(
//       productsList,
//       categoriesList,
//       subcategoriesList,
//     )
//     const effectiveSubcategories = [
//       ...subcategoriesList,
//       ...legacySubcategories,
//     ]
//     const productsToMigrate = productsList.flatMap((product) => {
//       const patch = legacyTaxonomyPatch(
//         product,
//         categoriesList,
//         effectiveSubcategories,
//       )
//       return Object.keys(patch).length ? [{ ...product, ...patch }] : []
//     })
//     if (!productsToMigrate.length && !legacySubcategories.length) return

//     const migrationKey = [
//       ...productsToMigrate.map(
//         (product) =>
//           `${product.id}:${product.categoryId}:${product.category}:${product.subcategoryId}:${product.subcategory}`,
//       ),
//       ...legacySubcategories.map((subcategory) => subcategory.id),
//     ]
//       .sort()
//       .join('|')
//     if (taxonomyMigrationKey.current === migrationKey) return
//     taxonomyMigrationKey.current = migrationKey
//     void Promise.all([
//       productsToMigrate.length ? saveProducts(productsToMigrate) : Promise.resolve(),
//       legacySubcategories.length
//         ? saveRecords('subcategories', legacySubcategories)
//         : Promise.resolve(),
//     ]).catch((error) => {
//       taxonomyMigrationKey.current = ''
//       setProductsError(
//         error.message || 'Unable to migrate legacy product category references.',
//       )
//     })
//   }, [
//     activePortal,
//     adminAuthenticated,
//     categoriesList,
//     productsList,
//     productsLoading,
//     subcategoriesList,
//   ])

//   useEffect(() => {
//     let restrictedUnsubscribers = []
//     let authRevision = 0
//     const stopRestrictedListeners = () => {
//       restrictedUnsubscribers.forEach((unsubscribe) => unsubscribe())
//       restrictedUnsubscribers = []
//     }
//     const clearRestrictedData = () => {
//       setOrdersList([])
//       setRefundsList([])
//       setCustomersList([])
//       setReturnsList([])
//       setAdminReviews([])
//       setInvoiceSettings((current) => ({
//         ...initialInvoiceSettings,
//         tax: { ...initialInvoiceSettings.tax, ...current.tax },
//       }))
//     }
//     const unsubscribeAuth = onIdTokenChanged(auth, async (user) => {
//       const revision = ++authRevision
//       stopRestrictedListeners()
//       if (!user) {
//         setAdminAuthenticated(false)
//         clearRestrictedData()
//         return
//       }
//       const authorized = await user
//         .getIdTokenResult()
//         .then((token) => token.claims.admin === true)
//         .catch(() => false)
//       if (revision !== authRevision) return
//       setAdminAuthenticated(authorized)
//       if (!authorized || activePortal !== 'admin') {
//         clearRestrictedData()
//         return
//       }
//       const ignoreUnauthorized = () => {}
//       restrictedUnsubscribers = [
//         subscribeToCollection('orders', setOrdersList, ignoreUnauthorized, { sort: true }),
//         subscribeToCollection('refunds', setRefundsList, ignoreUnauthorized, { sort: true }),
//         subscribeToCollection('returns', setReturnsList, ignoreUnauthorized, { sort: true }),
//         subscribeToCollection('users', (users) => setCustomersList(users.map(customerFromUserRecord)), ignoreUnauthorized),
//         subscribeToCollection('reviews', setAdminReviews, ignoreUnauthorized, { sort: true }),
//         subscribeToSetting('admin', (value) =>
//           setAdminSettings(mergeSetting(initialAdminSettings, value)), ignoreUnauthorized),
//         subscribeToSetting('invoice', (value) => {
//           setInvoiceSettings(mergeSetting(initialInvoiceSettings, value))
//           setInvoiceSettingsError('')
//           setInvoiceSettingsLoading(false)
//         }, (error) => {
//           setInvoiceSettingsError(error.message || 'Unable to load private invoice settings.')
//           setInvoiceSettingsLoading(false)
//         }),
//       ]
//     })
//     return () => {
//       unsubscribeAuth()
//       stopRestrictedListeners()
//     }
//   }, [activePortal])

//   const switchPortal = (portal) => {
//     const path = portal === 'admin' ? '/admin' : '/'
//     if (window.location.pathname !== path) {
//       window.history.pushState({ pridePortal: portal }, '', path)
//     }
//     setActivePortal(portal)
//     window.scrollTo({ top: 0, behavior: 'auto' })
//   }

//   const reviewsList =
//     activePortal === 'admin' && adminAuthenticated
//       ? adminReviews
//       : publicReviews

//   const persistSettings = (setter, settingName) => (valueOrUpdater) =>
//     setter((current) => {
//       const next = typeof valueOrUpdater === 'function'
//         ? valueOrUpdater(current)
//         : valueOrUpdater
//       void saveSetting(settingName, next).catch((error) =>
//         setProductsError(error.message || `Unable to save ${settingName} settings.`),
//       )
//       return next
//     })
//   const updateMarketingSettings = persistSettings(
//     setMarketingSettings,
//     'marketing',
//   )
//   const updateInvoiceSettings = async (settings, operationalAddress) => {
//     const saved = await saveInvoiceSettings(settings, operationalAddress)
//     if (saved?.settings) {
//       setInvoiceSettings(mergeSetting(initialInvoiceSettings, saved.settings))
//     }
//     if (saved?.store) {
//       setAdminSettings((current) => ({
//         ...current,
//         store: { ...current.store, ...saved.store },
//       }))
//     }
//     if (saved?.pickup) {
//       setShippingSettings((current) => ({
//         ...current,
//         pickup: { ...current.pickup, ...saved.pickup },
//       }))
//     }
//     return saved?.settings
//   }
//   const handleUpdateMaintenance = async (enabled) => {
//     const savedEnabled = await updateMaintenanceMode(enabled)
//     setMaintenanceEnabled(savedEnabled)
//     setMaintenanceError('')
//     return savedEnabled
//   }
//   const handleCustomerAuthenticated = () => {}

//   // Handlers for Admin actions on Products
//   const handleAddProduct = async (newProduct) => {
//     const { imageFiles = [], ...productFields } = newProduct
//     const sourceImages = Array.isArray(productFields.images)
//       ? productFields.images.filter(Boolean)
//       : [productFields.image].filter(Boolean)
//     const sourceImagePaths = Array.isArray(productFields.imageStoragePaths)
//       ? productFields.imageStoragePaths.slice(0, sourceImages.length)
//       : []
//     const productId = createProductId()
//     let uploadedImages = {
//       paths: [],
//       urls: [],
//       thumbnailPaths: [],
//       thumbnailUrls: [],
//     }
//     let preparedVariants = { variants: [], uploadedPaths: [], replacedPaths: [] }

//     try {
//       if (imageFiles.length) {
//         uploadedImages = await uploadProductImages(productId, imageFiles)
//       } else if (sourceImages.length) {
//         uploadedImages = await copyProductImages(
//           productId,
//           sourceImages,
//           sourceImagePaths,
//         )
//       }
//       preparedVariants = await prepareProductVariants(
//         productId,
//         productFields.variants,
//       )
//       const images = uploadedImages.urls.length
//         ? uploadedImages.urls
//         : sourceImages
//       if (
//         images.length < MIN_PRODUCT_IMAGES ||
//         images.length > MAX_PRODUCT_IMAGES
//       ) {
//         throw new Error(
//           `A product must have between ${MIN_PRODUCT_IMAGES} and ${MAX_PRODUCT_IMAGES} unique images.`,
//         )
//       }
//       const openingStock = preparedVariants.variants.length
//         ? preparedVariants.variants.reduce((total, variant) => total + Number(variant.stock || 0), 0)
//         : Math.max(0, Number(productFields.stock) || 0)
//       const reservedStock = preparedVariants.variants.reduce(
//         (total, variant) => total + Number(variant.reservedStock || 0),
//         0,
//       )
//       const product = await createProduct({
//         ...productFields,
//         variants: preparedVariants.variants,
//         id: productId,
//         image: images[0] || '',
//         images,
//         imageStoragePaths: uploadedImages.paths.length
//           ? uploadedImages.paths
//           : images.map(() => ''),
//         thumbnail: uploadedImages.thumbnailUrls[0] || images[0] || '',
//         thumbnails: uploadedImages.thumbnailUrls.length
//           ? uploadedImages.thumbnailUrls
//           : images,
//         thumbnailStoragePaths: uploadedImages.thumbnailPaths.length
//           ? uploadedImages.thumbnailPaths
//           : images.map(() => ''),
//         videos: [],
//         stock: openingStock,
//         reservedStock,
//       })
//       const result = preparedVariants.variants.length
//         ? { history: [] }
//         : adjustProductStock(
//             [{ ...product, stock: 0 }],
//             product.id,
//             {
//               type: 'add',
//               quantity: openingStock,
//               note: 'Opening stock for newly created or duplicated product',
//             },
//           )
//       setProductsList((current) =>
//         current.some((item) => item.id === product.id)
//           ? current
//           : [product, ...current],
//       )
//       void saveRecords('inventoryHistory', result.history).catch((error) =>
//         setProductsError(error.message || 'Unable to save inventory history.'),
//       )
//       return product
//     } catch (error) {
//       await removeProductImages([
//         ...uploadedImages.paths,
//         ...uploadedImages.thumbnailPaths,
//       ], {
//         ignoreErrors: true,
//         skipAuthorizationCheck: true,
//       })
//       await removeProductImages(preparedVariants.uploadedPaths, {
//         ignoreErrors: true,
//         skipAuthorizationCheck: true,
//       })
//       throw error
//     }
//   }

//   const handleUpdateProduct = async (updatedProduct) => {
//     const { imageFiles = [], ...productFields } = updatedProduct
//     const currentProduct = productsList.find(
//       (product) => product.id === productFields.id,
//     )
//     if (!currentProduct) throw new Error('Product not found.')
//     let uploadedImages = {
//       paths: [],
//       urls: [],
//       thumbnailPaths: [],
//       thumbnailUrls: [],
//     }
//     let preparedVariants = { variants: [], uploadedPaths: [], replacedPaths: [] }
//     try {
//       if (imageFiles.length) {
//         uploadedImages = await uploadProductImages(currentProduct.id, imageFiles)
//       }
//       preparedVariants = await prepareProductVariants(
//         currentProduct.id,
//         productFields.variants,
//         currentProduct.variants || [],
//       )
//       const retainedImages = Array.isArray(productFields.images)
//         ? productFields.images.filter(Boolean)
//         : [productFields.image].filter(Boolean)
//       const retainedImagePaths = Array.isArray(productFields.imageStoragePaths)
//         ? productFields.imageStoragePaths.slice(0, retainedImages.length)
//         : []
//       const retainedThumbnails = Array.isArray(productFields.thumbnails)
//         ? productFields.thumbnails.slice(0, retainedImages.length)
//         : []
//       const retainedThumbnailPaths = Array.isArray(productFields.thumbnailStoragePaths)
//         ? productFields.thumbnailStoragePaths.slice(0, retainedImages.length)
//         : []
//       const images = [...retainedImages, ...uploadedImages.urls]
//       const imageStoragePaths = [
//         ...retainedImages.map((_, index) => retainedImagePaths[index] || ''),
//         ...uploadedImages.paths,
//       ]
//       const thumbnails = [
//         ...retainedImages.map(
//           (image, index) => retainedThumbnails[index] || image,
//         ),
//         ...uploadedImages.thumbnailUrls,
//       ]
//       const thumbnailStoragePaths = [
//         ...retainedImages.map((_, index) => retainedThumbnailPaths[index] || ''),
//         ...uploadedImages.thumbnailPaths,
//       ]
//       if (
//         images.length < MIN_PRODUCT_IMAGES ||
//         images.length > MAX_PRODUCT_IMAGES
//       ) {
//         throw new Error(
//           `A product must have between ${MIN_PRODUCT_IMAGES} and ${MAX_PRODUCT_IMAGES} unique images.`,
//         )
//       }
//       const mediaFields = {
//         image: images[0] || '',
//         images,
//         imageStoragePaths,
//         thumbnail: thumbnails[0] || images[0] || '',
//         thumbnails,
//         thumbnailStoragePaths,
//       }
//       const retainedPathSet = new Set(retainedImagePaths.filter(Boolean))
//       const removedImagePaths = (currentProduct.imageStoragePaths || [])
//         .filter(Boolean)
//         .filter((path) => !retainedPathSet.has(path))
//       const retainedThumbnailPathSet = new Set(retainedThumbnailPaths.filter(Boolean))
//       const removedThumbnailPaths = (currentProduct.thumbnailStoragePaths || [])
//         .filter(Boolean)
//         .filter((path) => !retainedThumbnailPathSet.has(path))
//       const hasVariants = preparedVariants.variants.length > 0
//       const reservedStock = hasVariants
//         ? preparedVariants.variants.reduce((total, variant) => total + Number(variant.reservedStock || 0), 0)
//         : Number(currentProduct.reservedStock || 0)
//       const requestedStock = Math.max(
//         reservedStock,
//         hasVariants
//           ? preparedVariants.variants.reduce((total, variant) => total + Number(variant.stock || 0), 0)
//           : Number(productFields.stock) || 0,
//       )
//       const updatedProducts = productsList.map((product) =>
//         product.id === productFields.id
//           ? {
//               ...productFields,
//               variants: preparedVariants.variants,
//               ...mediaFields,
//               videos: [],
//               stock: currentProduct.stock,
//               reservedStock,
//             }
//           : product,
//       )
//       let savedProduct
//       if (hasVariants || requestedStock === Number(currentProduct.stock)) {
//         savedProduct = await saveProduct(
//           {
//             ...updatedProducts.find((product) => product.id === productFields.id),
//             ...(hasVariants ? { stock: requestedStock, reservedStock } : {}),
//           },
//         )
//       } else {
//         await saveProduct(
//           updatedProducts.find((product) => product.id === productFields.id),
//         )
//         const inventoryResult = await adjustAdminInventory(productFields.id, {
//           type: 'adjust',
//           quantity: requestedStock,
//           note: 'Stock updated from product editor',
//         })
//         savedProduct = inventoryResult.product
//       }
//       setProductsList((current) =>
//         current.map((product) =>
//           product.id === savedProduct.id ? savedProduct : product,
//         ),
//       )
//       try {
//         await removeProductImages([...removedImagePaths, ...removedThumbnailPaths])
//         await removeProductImages(preparedVariants.replacedPaths)
//       } catch (cleanupError) {
//         setProductsError(
//           cleanupError.message || 'The product was saved, but an old image could not be removed.',
//         )
//       }
//       return savedProduct
//     } catch (error) {
//       await removeProductImages([
//         ...uploadedImages.paths,
//         ...uploadedImages.thumbnailPaths,
//       ], {
//         ignoreErrors: true,
//         skipAuthorizationCheck: true,
//       })
//       await removeProductImages(preparedVariants.uploadedPaths, {
//         ignoreErrors: true,
//         skipAuthorizationCheck: true,
//       })
//       throw error
//     }
//   }

//   const handleDeleteProduct = async (productId) => {
//     const product = productsList.find((item) => item.id === productId)
//     await removeProduct(productId)
//     setProductsList((prev) => prev.filter((p) => p.id !== productId))
//     try {
//       await removeProductImages([
//         ...(product?.imageStoragePaths || []),
//         ...(product?.thumbnailStoragePaths || []),
//       ])
//       await removeProductImages(
//         (product?.variants || []).flatMap((variant) => [
//           ...(variant.imageStoragePaths || []),
//           ...(variant.thumbnailStoragePaths || []),
//         ]),
//       )
//     } catch (cleanupError) {
//       setProductsError(
//         cleanupError.message || 'The product was deleted, but an image could not be removed.',
//       )
//     }
//   }

//   // Handler for Admin action on Order Status
//   const handleUpdateOrderStatus = async (orderId, newStatus, options = {}) => {
//     const order = ordersList.find((item) => item.id === orderId)
//     if (!order) return
//     if (newStatus === 'Refunded' && order.paymentMethod === 'Cashfree') {
//       try {
//         await requestCashfreeRefund(orderId)
//         setProductsError('Cashfree refund requested. The order will update after Cashfree confirms it.')
//       } catch (error) {
//         setProductsError(error.message || 'Unable to request the Cashfree refund.')
//       }
//       return
//     }
//     try {
//       const result = await updateAdminOrderStatus(orderId, newStatus, options)
//       if (result?.order) {
//         setOrdersList((current) => current.map((item) =>
//           item.id === orderId ? result.order : item,
//         ))
//       }
//       if (result?.products?.length) {
//         const changedProducts = new Map(
//           result.products.map((product) => [String(product.id), product]),
//         )
//         setProductsList((current) => current.map((product) =>
//           changedProducts.get(String(product.id)) || product,
//         ))
//       }
//       setProductsError('')
//       return result?.order
//     } catch (error) {
//       setProductsError(error.message || 'Unable to update the order securely.')
//       return null
//     }
//   }

//   const handleCreateReturnRequest = createCustomerReturn

//   const handleUpdateReturn = (requestId, action, options = {}) => {
//     const currentRequest = returnsList.find((item) => item.id === requestId)
//     if (!currentRequest) return
//     if (action === 'complete_refund') {
//       const order = ordersList.find((item) => item.id === currentRequest.orderId)
//       if (order?.paymentMethod === 'Cashfree') {
//         void handleUpdateOrderStatus(order.id, 'Refunded')
//         return
//       }
//     }
//     const result = transitionReturnRequest(
//       returnsList,
//       requestId,
//       action,
//       options,
//     )
//     if (result.error) return
//     setReturnsList(result.requests)
//     if (result.updatedRequest) {
//       void saveRecord('returns', result.updatedRequest, { merge: true }).catch(
//         (error) =>
//           setProductsError(error.message || 'Unable to update the return request.'),
//       )
//     }
//     if (action === 'inspect') {
//       handleUpdateOrderStatus(currentRequest.orderId, 'Returned', {
//         returnDisposition:
//           options.inspectionResult === 'Sellable' ? 'restock' : 'damaged',
//       })
//     }
//     if (action === 'complete_refund') {
//       handleUpdateOrderStatus(currentRequest.orderId, 'Refunded')
//     }
//   }

//   const handleCancelOrder = cancelCustomerOrder

//   const handleRequestCashfreeRefund = async (orderId, paymentId = '') => {
//     try {
//       await requestCashfreeRefund(orderId, paymentId)
//       setProductsError('Cashfree refund requested. The order will update after Cashfree confirms it.')
//     } catch (error) {
//       setProductsError(error.message || 'Unable to request the Cashfree refund.')
//     }
//   }

//   const handleSubmitOrderFeedback = submitCustomerOrderFeedback

//   // Handler for User checkout order placement
//   const handleNewOrder = placeCustomerOrder

//   const handleAddCoupon = (coupon) => {
//     setCouponsList((current) => [coupon, ...current])
//     void saveRecord('coupons', coupon).catch((error) =>
//       setProductsError(error.message || 'Unable to add the coupon.'),
//     )
//   }
//   const handleUpdateCoupon = (coupon) => {
//     setCouponsList((current) =>
//       current.map((item) => (item.id === coupon.id ? coupon : item)),
//     )
//     void saveRecord('coupons', coupon).catch((error) =>
//       setProductsError(error.message || 'Unable to update the coupon.'),
//     )
//   }
//   const handleDeleteCoupon = (couponId) => {
//     setCouponsList((current) =>
//       current.filter((coupon) => coupon.id !== couponId),
//     )
//     void removeRecord('coupons', couponId).catch((error) =>
//       setProductsError(error.message || 'Unable to delete the coupon.'),
//     )
//   }

//   const handleAddCategory = (category) => {
//     setCategoriesList((current) => [...current, category])
//     void saveRecord('categories', category).catch((error) =>
//       setProductsError(error.message || 'Unable to add the category.'),
//     )
//   }
//   const handleUpdateCategory = (category, previousName) => {
//     setCategoriesList((current) =>
//       current.map((item) => (item.id === category.id ? category : item)),
//     )
//     void saveRecord('categories', category, { merge: true }).catch((error) =>
//       setProductsError(error.message || 'Unable to update the category.'),
//     )
//     if (previousName && previousName !== category.name) {
//       const previousCategory = { ...category, name: previousName }
//       const renamedProducts = productsList.map((product) =>
//         productBelongsToCategory(product, previousCategory)
//           ? {
//               ...product,
//               categoryId: category.id,
//               category: category.name,
//             }
//           : product,
//       )
//       setProductsList(renamedProducts)
//       void saveProducts(
//         getChangedProducts(productsList, renamedProducts),
//       ).catch((error) =>
//         setProductsError(error.message || 'Unable to update product categories.'),
//       )
//       const renamedSubcategories = subcategoriesList.map((subcategory) =>
//         String(subcategory.categoryId) === String(category.id)
//           ? { ...subcategory, categoryName: category.name }
//           : subcategory,
//       )
//       setSubcategoriesList(renamedSubcategories)
//       void saveRecords(
//         'subcategories',
//         renamedSubcategories.filter(
//           (subcategory) => String(subcategory.categoryId) === String(category.id),
//         ),
//       ).catch((error) =>
//         setProductsError(error.message || 'Unable to update subcategories.'),
//       )
//     }
//   }
//   const handleDeleteCategory = (categoryId) => {
//     const category = categoriesList.find((item) => item.id === categoryId)
//     if (!category) return 'Category not found.'
//     if (productsList.some((product) => productBelongsToCategory(product, category))) {
//       return 'Move or delete products in this category before deleting it.'
//     }
//     if (
//       subcategoriesList.some(
//         (subcategory) => String(subcategory.categoryId) === String(category.id),
//       )
//     ) {
//       return 'Delete or move this category\'s subcategories before deleting it.'
//     }
//     setCategoriesList((current) =>
//       current.filter((item) => item.id !== categoryId),
//     )
//     void removeRecord('categories', categoryId).catch((error) =>
//       setProductsError(error.message || 'Unable to delete the category.'),
//     )
//     return ''
//   }

//   const handleAddSubcategory = (subcategory) => {
//     setSubcategoriesList((current) => [...current, subcategory])
//     void saveRecord('subcategories', subcategory).catch((error) =>
//       setProductsError(error.message || 'Unable to add the subcategory.'),
//     )
//   }
//   const handleUpdateSubcategory = (subcategory, previousSubcategory) => {
//     setSubcategoriesList((current) =>
//       current.map((item) => (item.id === subcategory.id ? subcategory : item)),
//     )
//     void saveRecord('subcategories', subcategory, { merge: true }).catch((error) =>
//       setProductsError(error.message || 'Unable to update the subcategory.'),
//     )

//     if (!previousSubcategory) return
//     const category = categoriesList.find(
//       (item) => String(item.id) === String(subcategory.categoryId),
//     )
//     if (!category) return
//     const updatedProducts = productsList.map((product) =>
//       productBelongsToSubcategory(product, previousSubcategory)
//         ? {
//             ...product,
//             categoryId: category.id,
//             category: category.name,
//             subcategoryId: subcategory.id,
//             subcategory: subcategory.name,
//           }
//         : product,
//     )
//     const changedProducts = getChangedProducts(productsList, updatedProducts)
//     if (!changedProducts.length) return
//     setProductsList(updatedProducts)
//     void saveProducts(changedProducts).catch((error) =>
//       setProductsError(error.message || 'Unable to update product subcategories.'),
//     )
//   }
//   const handleDeleteSubcategory = (subcategoryId) => {
//     const subcategory = subcategoriesList.find(
//       (item) => String(item.id) === String(subcategoryId),
//     )
//     if (!subcategory) return 'Subcategory not found.'
//     if (
//       productsList.some((product) =>
//         productBelongsToSubcategory(product, subcategory),
//       )
//     ) {
//       return 'Move or delete products in this subcategory before deleting it.'
//     }
//     setSubcategoriesList((current) =>
//       current.filter((item) => String(item.id) !== String(subcategoryId)),
//     )
//     void removeRecord('subcategories', subcategoryId).catch((error) =>
//       setProductsError(error.message || 'Unable to delete the subcategory.'),
//     )
//     return ''
//   }

//   const handleUpdateReview = (review) => {
//     const updatedReviews = adminReviews.map((item) =>
//       item.id === review.id ? review : item,
//     )
//     setAdminReviews(updatedReviews)
//     void saveRecord('reviews', review, { merge: true })
//       .then(() => {
//         if (review.productId) {
//           void updateProductRatingStats(review.productId, updatedReviews)
//         }
//       })
//       .catch((error) =>
//         setProductsError(error.message || 'Unable to update the review.'),
//       )
//   }
//   const handleDeleteReview = (reviewId) => {
//     const targetReview = adminReviews.find((r) => r.id === reviewId)
//     const updatedReviews = adminReviews.filter((review) => review.id !== reviewId)
//     setAdminReviews(updatedReviews)
//     void removeRecord('reviews', reviewId)
//       .then(() => {
//         if (targetReview?.productId) {
//           void updateProductRatingStats(targetReview.productId, updatedReviews)
//         }
//       })
//       .catch((error) =>
//         setProductsError(error.message || 'Unable to delete the review.'),
//       )
//   }

//   const handleUpdateCustomer = async (customerId, status) => {
//     await updateCustomerAccountStatus(customerId, status)
//     setCustomersList((current) =>
//       current.map((customer) =>
//         customer.id === customerId ? { ...customer, status } : customer,
//       ),
//     )
//   }

//   const handleAdjustStock = async (productId, adjustment) => {
//     try {
//       const result = await adjustAdminInventory(productId, adjustment)
//       if (result?.product) {
//         setProductsList((current) => current.map((product) =>
//           product.id === productId ? result.product : product,
//         ))
//       }
//       return ''
//     } catch (error) {
//       return error.message || 'Unable to save the stock adjustment.'
//     }
//   }

//   const handleAuditRefundInventory = () => auditAdminRefundInventory(100)

//   const configuredFeaturedProductIds = (
//     marketingSettings.featuredProductIds || []
//   ).filter((productId) =>
//     productsList.some((product) => String(product.id) === String(productId)),
//   )
//   const managedCategories = categoriesList.length
//     ? categoriesList
//     : [...new Set(productsList.map((product) => product.category).filter(Boolean))].map(
//         (name) => ({
//           id: `category-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
//           name,
//           description: '',
//           enabled: true,
//         }),
//       )
//   const managedSubcategories = subcategoriesList
//   const publishedReviewsList = (reviewsList || []).filter(
//     (review) => review.status === 'Published',
//   )
//   const productRatingsMap = new Map()
//   publishedReviewsList.forEach((review) => {
//     if (!review.productId) return
//     const pid = String(review.productId)
//     const existing = productRatingsMap.get(pid) || { count: 0, sum: 0 }
//     existing.count += 1
//     existing.sum += Number(review.rating || 0)
//     productRatingsMap.set(pid, existing)
//   })

//   const catalogProducts = productsList.map((product) => {
//     const normalized = normalizeProductTaxonomy(
//       product,
//       managedCategories,
//       managedSubcategories,
//     )
//     const stats = productRatingsMap.get(String(product.id))
//     const count = stats ? stats.count : 0
//     const rating = count > 0 ? Math.round((stats.sum / count) * 10) / 10 : 0
//     return {
//       ...normalized,
//       rating,
//       reviewsCount: count,
//     }
//   })
//   const storefrontProducts = catalogProducts
//     .filter(
//       (product) => {
//         const category = categoryForProduct(product, managedCategories)
//         const subcategory = subcategoryForProduct(
//           product,
//           managedSubcategories,
//           category,
//         )
//         return (
//           product.enabled !== false &&
//           category?.enabled !== false &&
//           subcategory?.enabled !== false
//         )
//       },
//     )
//     .map((product) => ({
//       ...productForStorefront(product),
//       featured: configuredFeaturedProductIds.length
//         ? configuredFeaturedProductIds.some(
//             (productId) => String(productId) === String(product.id),
//           )
//         : product.featured,
//     }))

//   return (
//     <div className="min-h-screen bg-[#f7f8f5] font-sans text-slate-950 antialiased">
//       {/* Render Selected View */}
//       {activePortal === 'user' ? (
//         maintenanceEnabled ? (
//           <MaintenancePage
//           />
//         ) : (
//           <UserApp
//             products={storefrontProducts}
//             productsLoading={productsLoading}
//             categoriesLoading={invoiceSettingsLoading}
//             productsError={productsError}
//             onRetryProducts={() => {
//               setProductsLoading(true)
//               setProductsError('')
//               setProductsLoadAttempt((attempt) => attempt + 1)
//             }}
//             coupons={couponsList}
//             marketingSettings={marketingSettings}
//             shippingSettings={shippingSettings}
//             invoiceSettings={invoiceSettings}
//             adminSettings={adminSettings}
//             categories={managedCategories}
//             subcategories={managedSubcategories}
//             reviews={reviewsList.filter((review) => review.status === 'Published')}
//             onNewOrder={handleNewOrder}
//             onCreateReturnRequest={handleCreateReturnRequest}
//             onCancelOrder={handleCancelOrder}
//             onSubmitOrderFeedback={handleSubmitOrderFeedback}
//             onCustomerAuthenticated={handleCustomerAuthenticated}
//             onBeSellerClick={() => switchPortal('admin')}
//           />
//         )
//       ) : (
//         <Suspense
//           fallback={
//             <div className="grid min-h-screen place-items-center bg-[#f7f8f5] text-sm font-semibold text-slate-500">
//               Loading admin portal…
//             </div>
//           }
//         >
//           <AdminApp
//             products={catalogProducts}
//             orders={ordersList}
//             refunds={refundsList}
//             returns={returnsList}
//             coupons={couponsList}
//             customers={customersList}
//             productsLoading={productsLoading}
//             productsError={productsError}
//             categories={managedCategories}
//             subcategories={managedSubcategories}
//             reviews={reviewsList}
//             marketingSettings={marketingSettings}
//             shippingSettings={shippingSettings}
//             invoiceSettings={invoiceSettings}
//             invoiceSettingsLoading={invoiceSettingsLoading}
//             invoiceSettingsError={invoiceSettingsError}
//             adminSettings={adminSettings}
//             maintenanceEnabled={maintenanceEnabled}
//             maintenanceLoading={maintenanceLoading}
//             maintenanceError={maintenanceError}
//             onAddProduct={handleAddProduct}
//             onUpdateProduct={handleUpdateProduct}
//             onDeleteProduct={handleDeleteProduct}
//             onAdjustStock={handleAdjustStock}
//             onAuditRefundInventory={handleAuditRefundInventory}
//             onUpdateOrderStatus={handleUpdateOrderStatus}
//             onRequestCashfreeRefund={handleRequestCashfreeRefund}
//             onUpdateReturn={handleUpdateReturn}
//             onAddCoupon={handleAddCoupon}
//             onUpdateCoupon={handleUpdateCoupon}
//             onDeleteCoupon={handleDeleteCoupon}
//             onAddCategory={handleAddCategory}
//             onUpdateCategory={handleUpdateCategory}
//             onDeleteCategory={handleDeleteCategory}
//             onAddSubcategory={handleAddSubcategory}
//             onUpdateSubcategory={handleUpdateSubcategory}
//             onDeleteSubcategory={handleDeleteSubcategory}
//             onUpdateReview={handleUpdateReview}
//             onDeleteReview={handleDeleteReview}
//             onUpdateCustomer={handleUpdateCustomer}
//             onUpdateMarketingSettings={updateMarketingSettings}
//             onUpdateInvoiceSettings={updateInvoiceSettings}
//             onUpdateMaintenance={handleUpdateMaintenance}
//           />
//         </Suspense>
//       )}
//     </div>
//   )
// }

// export default App


import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { onIdTokenChanged } from 'firebase/auth'
import UserApp from './user/UserApp'
import MaintenancePage from './user/components/pages/MaintenancePage'
import { initialMarketingSettings } from './data/marketing'
import { initialShippingSettings } from './data/shipping'
import { initialInvoiceSettings } from './data/invoice'
import { initialAdminSettings } from './data/adminSettings'
import { adjustProductStock } from './admin/utils/inventory'
import {
  createProduct,
  createProductId,
  getProducts,
  removeProduct,
  saveProduct,
  saveProducts,
  subscribeToProducts,
  updateProductRatingStats,
} from './firebase/products'
import {
  copyProductImages,
  MAX_PRODUCT_IMAGES,
  MIN_PRODUCT_IMAGES,
  removeProductImages,
  uploadProductImages,
  uploadVariantImages,
} from './firebase/productImages'
import { auth } from './firebase/firebase'
import {
  getPublicCollectionValues,
  getPublishedReviews,
  getPublicSetting,
  removeRecord,
  saveRecord,
  saveRecords,
  saveSetting,
  subscribeToCollection,
  subscribeToSetting,
} from './firebase/storeData'
import {
  getMaintenanceMode,
  getInitialMaintenanceState,
  subscribeToMaintenanceMode,
  updateMaintenanceMode,
} from './firebase/maintenance'
import {
  cancelCustomerOrder,
  createCustomerReturn,
  placeCustomerOrder,
  submitCustomerOrderFeedback,
} from './firebase/customerData'
import {
  updateCustomerAccountStatus,
  updateInvoiceSettings as saveInvoiceSettings,
  requestCashfreeRefund,
  updateOrderStatus as updateAdminOrderStatus,
  adjustInventory as adjustAdminInventory,
  auditRefundInventory as auditAdminRefundInventory,
  updateReturnRequest as updateAdminReturnRequest,
} from './firebase/adminData'
import {
  categoryForProduct,
  legacySubcategoriesForProducts,
  legacyTaxonomyPatch,
  normalizeProductTaxonomy,
  productBelongsToCategory,
  productBelongsToSubcategory,
  subcategoryForProduct,
} from './utils/catalogTaxonomy'
import { productForStorefront } from './utils/productVariants'
import {
  applyReturnPolicyDefaults,
  normalizeReturnPolicyDefaults,
} from './utils/productReturnPolicy'

const AdminApp = lazy(() => import('./admin/AdminApp.jsx'))

// ─── Constants ───────────────────────────────────────────────────────────────

const STOREFRONT_CACHE_KEY = 'pride_storefront_cache_v1'
const STOREFRONT_CACHE_TTL_MS = 2 * 60 * 1000
const HOMEPAGE_COLLECTION_CACHE_TTL_MS = 10 * 60 * 1000
const MIN_REFRESH_DELAY_MS = 1_000
const CASHFREE_REFUND_NOTICE =
  'Cashfree refund requested. The order will update after Cashfree confirms it.'
const SILENT_CLEANUP = { ignoreErrors: true, skipAuthorizationCheck: true }

// ─── Generic helpers ─────────────────────────────────────────────────────────

const noop = () => {}
const isAdminPath = () => window.location.pathname.startsWith('/admin')
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const keepCurrentIfUnchanged = (current, next) =>
  isSame(current, next) ? current : next
const sumBy = (items, field) =>
  items.reduce((total, item) => total + Number(item[field] || 0), 0)
const leadingItems = (value, count) =>
  Array.isArray(value) ? value.slice(0, count) : []
const imageListOf = (fields) =>
  Array.isArray(fields.images)
    ? fields.images.filter(Boolean)
    : [fields.image].filter(Boolean)

/** Shares one in-flight request between concurrent callers. */
const singleFlight = (request) => {
  let pending = null
  return () => {
    if (!pending) {
      pending = request().finally(() => {
        pending = null
      })
    }
    return pending
  }
}

/**
 * Re-runs `refresh` once the cache TTL elapses. Hidden tabs skip the fetch
 * and just wait another cycle.
 */
const createRefreshScheduler = ({
  ttl,
  enabled = true,
  isActive,
  getLastRefreshAt,
  markRefreshed,
  refresh,
}) => {
  let timer = null
  const schedule = () => {
    if (!isActive() || !enabled) return
    const delay = Math.max(
      ttl - (Date.now() - getLastRefreshAt()),
      MIN_REFRESH_DELAY_MS,
    )
    timer = window.setTimeout(() => {
      if (!isActive()) return
      if (document.hidden) {
        markRefreshed()
        schedule()
        return
      }
      void refresh().finally(schedule)
    }, delay)
  }
  return { schedule, cancel: () => window.clearTimeout(timer) }
}

// ─── Storefront cache ────────────────────────────────────────────────────────

const readStorefrontCache = () => {
  try {
    const cached = JSON.parse(sessionStorage.getItem(STOREFRONT_CACHE_KEY) || 'null')
    return cached && typeof cached === 'object' ? cached : null
  } catch {
    return null
  }
}

let storefrontMemoryCache = readStorefrontCache()

const updateStorefrontCache = (patch) => {
  storefrontMemoryCache = { ...(storefrontMemoryCache || {}), ...patch }
  try {
    sessionStorage.setItem(
      STOREFRONT_CACHE_KEY,
      JSON.stringify(storefrontMemoryCache),
    )
  } catch {
    // A full or disabled session store must not block the storefront.
  }
}

const getPublicProductsOnce = singleFlight(getProducts)

const getPublicHomepageOnce = singleFlight(() =>
  Promise.all([
    getPublicCollectionValues('coupons'),
    getPublicCollectionValues('categories'),
    getPublicCollectionValues('subcategories'),
    getPublicSetting('marketing'),
    getPublicSetting('shipping'),
    getPublicSetting('storefront'),
  ]),
)

// ─── Data helpers ────────────────────────────────────────────────────────────

const getChangedProducts = (currentProducts, nextProducts) => {
  const currentById = new Map(
    currentProducts.map((product) => [product.id, product]),
  )
  return nextProducts.filter(
    (nextProduct) => !isSame(currentById.get(nextProduct.id), nextProduct),
  )
}

const mergeSetting = (fallback, stored) =>
  stored
    ? Object.fromEntries(
        Object.entries(fallback).map(([section, defaultValue]) => [
          section,
          Array.isArray(defaultValue)
            ? stored[section] || defaultValue
            : typeof defaultValue === 'object'
              ? { ...defaultValue, ...(stored[section] || {}) }
              : stored[section] ?? defaultValue,
        ]),
      )
    : fallback

const dateValue = (value) =>
  value?.toDate?.().toISOString().slice(0, 10) ||
  String(value || '').slice(0, 10)

const customerFromUserRecord = (user) => ({
  ...user,
  id: user.id,
  name: user.name || 'Pride Customer',
  phone: user.phone || user.mobile || '',
  role:
    user.membershipRole ||
    (user.role === 'customer' ? 'Customer' : user.role) ||
    'Customer',
  status: user.status || 'Active',
  joinedDate: user.joinedDate || dateValue(user.createdAt),
  registrationDate:
    user.registrationDate || user.joinedDate || dateValue(user.createdAt),
  ordersCount: Number(user.ordersCount || 0),
  totalSpent:
    user.totalSpent ||
    `₹${Number(user.totalSpentValue || 0).toLocaleString('en-IN')}`,
  addresses: user.addresses || [],
  wishlist: user.wishlistIds || user.wishlist || [],
})

const emptyImageUpload = () => ({
  paths: [],
  urls: [],
  thumbnailPaths: [],
  thumbnailUrls: [],
})

const emptyPreparedVariants = () => ({
  variants: [],
  uploadedPaths: [],
  replacedPaths: [],
})

const discardUploads = (paths) => removeProductImages(paths, SILENT_CLEANUP)

const assertImageCount = (images) => {
  if (images.length < MIN_PRODUCT_IMAGES || images.length > MAX_PRODUCT_IMAGES) {
    throw new Error(
      `A product must have between ${MIN_PRODUCT_IMAGES} and ${MAX_PRODUCT_IMAGES} unique images.`,
    )
  }
}

/** Uploads new variant images and reports which stored files become unused. */
const prepareProductVariants = async (
  productId,
  variants = [],
  currentVariants = [],
) => {
  const uploadedPaths = []
  const replacedPaths = []
  const prepared = []
  try {
    for (const variant of variants) {
      const { imageFiles = [], ...fields } = variant
      const current = currentVariants.find(
        (item) => String(item.id) === String(variant.id),
      )
      let media = {
        images: fields.images || current?.images || [],
        imageStoragePaths:
          fields.imageStoragePaths || current?.imageStoragePaths || [],
        thumbnails: fields.thumbnails || current?.thumbnails || [],
        thumbnailStoragePaths:
          fields.thumbnailStoragePaths || current?.thumbnailStoragePaths || [],
      }
      if (imageFiles.length) {
        const uploaded = await uploadVariantImages(productId, variant.id, imageFiles)
        uploadedPaths.push(...uploaded.paths, ...uploaded.thumbnailPaths)
        replacedPaths.push(
          ...(current?.imageStoragePaths || []),
          ...(current?.thumbnailStoragePaths || []),
        )
        media = {
          images: uploaded.urls,
          imageStoragePaths: uploaded.paths,
          thumbnails: uploaded.thumbnailUrls,
          thumbnailStoragePaths: uploaded.thumbnailPaths,
        }
      }
      prepared.push({
        ...fields,
        ...media,
        image: media.images[0] || '',
        thumbnail: media.thumbnails[0] || media.images[0] || '',
        stock: Math.max(0, Number(fields.stock) || 0),
        reservedStock: current
          ? Math.max(
              Number(current.reservedStock || 0),
              Number(fields.reservedStock || 0),
            )
          : 0,
      })
    }
    const retainedIds = new Set(prepared.map((variant) => String(variant.id)))
    currentVariants.forEach((variant) => {
      if (!retainedIds.has(String(variant.id))) {
        replacedPaths.push(
          ...(variant.imageStoragePaths || []),
          ...(variant.thumbnailStoragePaths || []),
        )
      }
    })
    return { variants: prepared, uploadedPaths, replacedPaths }
  } catch (error) {
    await discardUploads(uploadedPaths)
    throw error
  }
}

// ─── App ─────────────────────────────────────────────────────────────────────

function App() {
  const [activePortal, setActivePortal] = useState(() =>
    isAdminPath() ? 'admin' : 'user',
  ) // 'user' | 'admin'
  const storefrontCache = useRef(
    isAdminPath() ? null : storefrontMemoryCache,
  ).current

  const [productsList, setProductsList] = useState(() => storefrontCache?.products || [])
  const [productsLoading, setProductsLoading] = useState(
    () => !storefrontCache?.productsUpdatedAt,
  )
  const [productsError, setProductsError] = useState('')
  const [productsLoadAttempt, setProductsLoadAttempt] = useState(0)
  const [ordersList, setOrdersList] = useState([])
  const [refundsList, setRefundsList] = useState([])
  const [customersList, setCustomersList] = useState([])
  const [returnsList, setReturnsList] = useState([])
  const [couponsList, setCouponsList] = useState(() => storefrontCache?.coupons || [])
  const [categoriesList, setCategoriesList] = useState(() => storefrontCache?.categories || [])
  const [subcategoriesList, setSubcategoriesList] = useState(
    () => storefrontCache?.subcategories || [],
  )
  const [publicReviews, setPublicReviews] = useState([])
  const [adminReviews, setAdminReviews] = useState([])
  const [adminAuthenticated, setAdminAuthenticated] = useState(false)
  const [marketingSettings, setMarketingSettings] = useState(() =>
    mergeSetting(initialMarketingSettings, storefrontCache?.marketing),
  )
  const [shippingSettings, setShippingSettings] = useState(() =>
    mergeSetting(initialShippingSettings, storefrontCache?.shipping),
  )
  const [invoiceSettings, setInvoiceSettings] = useState(() => ({
    ...initialInvoiceSettings,
    tax: {
      ...initialInvoiceSettings.tax,
      ...(storefrontCache?.storefront?.tax || {}),
      gstEnabled: true,
      pricesIncludeTax: false,
    },
  }))
  const [invoiceSettingsLoading, setInvoiceSettingsLoading] = useState(
    () => !storefrontCache?.homepageUpdatedAt,
  )
  const [invoiceSettingsError, setInvoiceSettingsError] = useState('')
  const [adminSettings, setAdminSettings] = useState(() => ({
    ...initialAdminSettings,
    minimumOrderEnabled:
      storefrontCache?.storefront?.minimumOrderEnabled !== false,
    returnPolicyDefaults: normalizeReturnPolicyDefaults(
      storefrontCache?.storefront?.returnPolicyDefaults ||
        initialAdminSettings.returnPolicyDefaults,
    ),
    store: { ...initialAdminSettings.store, ...(storefrontCache?.storefront?.store || {}) },
    payment: { ...initialAdminSettings.payment, ...(storefrontCache?.storefront?.payment || {}) },
  }))
  const [initialMaintenanceState] = useState(getInitialMaintenanceState)
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(
    initialMaintenanceState.enabled,
  )
  const [maintenanceLoading, setMaintenanceLoading] = useState(
    initialMaintenanceState.loading,
  )
  const [maintenanceError, setMaintenanceError] = useState('')
  const taxonomyMigrationKey = useRef('')
  const marketingRef = useRef(marketingSettings)

  /** Builds an error handler that surfaces `fallback` when no message exists. */
  const failWith = (fallback) => (error) =>
    setProductsError(error?.message || fallback)

  useEffect(() => {
    marketingRef.current = marketingSettings
  }, [marketingSettings])

  // ─── Portal routing ───────────────────────────────────────────────────────

  useEffect(() => {
    const syncPortalWithLocation = () =>
      setActivePortal(isAdminPath() ? 'admin' : 'user')
    window.addEventListener('popstate', syncPortalWithLocation)
    return () => window.removeEventListener('popstate', syncPortalWithLocation)
  }, [])

  // ─── Maintenance mode ─────────────────────────────────────────────────────

  useEffect(() => {
    let active = true
    const onValue = (enabled) => {
      if (!active) return
      setMaintenanceEnabled(enabled)
      setMaintenanceError('')
      setMaintenanceLoading(false)
    }
    const onError = (error) => {
      if (!active) return
      setMaintenanceError(
        error?.message || 'Unable to confirm the current website status.',
      )
      setMaintenanceLoading(false)
    }
    if (activePortal === 'admin' && adminAuthenticated) {
      const unsubscribe = subscribeToMaintenanceMode(onValue, onError)
      return () => {
        active = false
        unsubscribe()
      }
    }
    void getMaintenanceMode()
      .then(onValue)
      .catch(onError)
      .finally(() => {
        if (active) setMaintenanceLoading(false)
      })
    return () => {
      active = false
    }
  }, [activePortal, adminAuthenticated])

  // ─── Products ─────────────────────────────────────────────────────────────

  useEffect(() => {
    let active = true
    let lastPublicRefreshAt = storefrontCache?.productsUpdatedAt || 0

    const onProducts = (products) => {
      if (!active) return
      setProductsList((current) => keepCurrentIfUnchanged(current, products))
      if (activePortal === 'user') {
        lastPublicRefreshAt = Date.now()
        updateStorefrontCache({ products, productsUpdatedAt: lastPublicRefreshAt })
      }
      setProductsError('')
      setProductsLoading(false)
    }
    const onError = (error) => {
      if (!active) return
      const hadCachedProducts = Boolean(lastPublicRefreshAt)
      if (activePortal === 'user' && productsLoadAttempt === 0) {
        lastPublicRefreshAt = Date.now()
      }
      if (
        activePortal === 'user' &&
        productsLoadAttempt === 0 &&
        hadCachedProducts
      ) {
        setProductsLoading(false)
        return
      }
      setProductsError(
        error?.message || 'Unable to load products from Firestore.',
      )
      setProductsLoading(false)
    }

    // Public catalog data is not collaborative state. A one-shot read avoids
    // depending on Firestore's long-lived Listen channel during crawler renders.
    // Authenticated admins retain real-time inventory updates.
    if (activePortal === 'admin' && adminAuthenticated) {
      const unsubscribe = subscribeToProducts(onProducts, onError)
      return () => {
        active = false
        unsubscribe()
      }
    }

    const refresh = () => getPublicProductsOnce().then(onProducts).catch(onError)
    const scheduler = createRefreshScheduler({
      ttl: STOREFRONT_CACHE_TTL_MS,
      enabled: productsLoadAttempt === 0,
      isActive: () => active,
      getLastRefreshAt: () => lastPublicRefreshAt,
      markRefreshed: () => {
        lastPublicRefreshAt = Date.now()
      },
      refresh,
    })

    const cacheIsFresh =
      productsLoadAttempt === 0 &&
      storefrontCache?.productsUpdatedAt &&
      Date.now() - storefrontCache.productsUpdatedAt < STOREFRONT_CACHE_TTL_MS
    if (cacheIsFresh) {
      setProductsLoading(false)
      scheduler.schedule()
    } else {
      void refresh().finally(scheduler.schedule)
    }
    return () => {
      active = false
      scheduler.cancel()
    }
  }, [activePortal, adminAuthenticated, productsLoadAttempt, storefrontCache])

  // ─── Coupons, taxonomy and settings ───────────────────────────────────────

  useEffect(() => {
    const reportError = (error) => {
      if (activePortal === 'admin') {
        setProductsError(error.message || 'Unable to load store data from Firestore.')
      }
    }
    const applyMarketing = (value) => {
      const next = mergeSetting(initialMarketingSettings, value)
      setMarketingSettings((current) => keepCurrentIfUnchanged(current, next))
    }
    const applyShipping = (value) => {
      const next = mergeSetting(initialShippingSettings, value)
      setShippingSettings((current) => keepCurrentIfUnchanged(current, next))
    }
    const applyStorefront = (value) => {
      setAdminSettings((current) =>
        keepCurrentIfUnchanged(current, {
          ...current,
          minimumOrderEnabled: value?.minimumOrderEnabled !== false,
          returnPolicyDefaults: normalizeReturnPolicyDefaults(
            value?.returnPolicyDefaults || current.returnPolicyDefaults,
          ),
          store: { ...initialAdminSettings.store, ...(value?.store || {}) },
          payment: { ...initialAdminSettings.payment, ...(value?.payment || {}) },
        }),
      )
      setInvoiceSettings((current) =>
        keepCurrentIfUnchanged(current, {
          ...current,
          tax: {
            ...initialInvoiceSettings.tax,
            ...(value?.tax || {}),
            gstEnabled: true,
            pricesIncludeTax: false,
          },
        }),
      )
      setInvoiceSettingsError('')
      setInvoiceSettingsLoading(false)
    }
    const reportStorefrontError = (error) => {
      reportError(error)
      setInvoiceSettingsError(error.message || 'Unable to load public tax settings.')
      setInvoiceSettingsLoading(false)
    }

    if (activePortal === 'admin' && adminAuthenticated) {
      const unsubscribers = [
        subscribeToCollection('coupons', setCouponsList, reportError),
        subscribeToCollection('categories', setCategoriesList, reportError),
        subscribeToCollection('subcategories', setSubcategoriesList, reportError),
        subscribeToSetting('marketing', applyMarketing, reportError),
        subscribeToSetting('shipping', applyShipping, reportError),
        subscribeToSetting('storefront', applyStorefront, reportStorefrontError),
      ]
      return () => unsubscribers.forEach((unsubscribe) => unsubscribe())
    }

    let active = true
    let lastHomepageRefreshAt = storefrontCache?.homepageUpdatedAt || 0
    const unsubscribeStorefront = subscribeToSetting(
      'storefront',
      (value) => {
        if (!active) return
        applyStorefront(value)
        updateStorefrontCache({ storefront: value })
      },
      reportStorefrontError,
    )

    const applyHomepageValues = ([
      coupons,
      categories,
      subcategories,
      marketing,
      shipping,
      storefront,
    ]) => {
      if (!active) return
      setCouponsList((current) => keepCurrentIfUnchanged(current, coupons))
      setCategoriesList((current) => keepCurrentIfUnchanged(current, categories))
      setSubcategoriesList((current) => keepCurrentIfUnchanged(current, subcategories))
      applyMarketing(marketing)
      applyShipping(shipping)
      applyStorefront(storefront)
      lastHomepageRefreshAt = Date.now()
      updateStorefrontCache({
        coupons,
        categories,
        subcategories,
        marketing,
        shipping,
        storefront,
        homepageUpdatedAt: lastHomepageRefreshAt,
      })
    }
    const handleHomepageError = (error) => {
      if (!active) return
      if (!lastHomepageRefreshAt) reportStorefrontError(error)
      lastHomepageRefreshAt = Date.now()
    }

    const refresh = () =>
      getPublicHomepageOnce().then(applyHomepageValues).catch(handleHomepageError)
    const scheduler = createRefreshScheduler({
      ttl: HOMEPAGE_COLLECTION_CACHE_TTL_MS,
      isActive: () => active,
      getLastRefreshAt: () => lastHomepageRefreshAt,
      markRefreshed: () => {
        lastHomepageRefreshAt = Date.now()
      },
      refresh,
    })

    const cacheIsFresh =
      storefrontCache?.homepageUpdatedAt &&
      Date.now() - storefrontCache.homepageUpdatedAt <
        HOMEPAGE_COLLECTION_CACHE_TTL_MS
    if (cacheIsFresh) {
      scheduler.schedule()
    } else {
      void refresh().finally(scheduler.schedule)
    }
    return () => {
      active = false
      unsubscribeStorefront()
      scheduler.cancel()
    }
  }, [activePortal, adminAuthenticated, storefrontCache])

  // ─── Public reviews ───────────────────────────────────────────────────────

  useEffect(() => {
    if (activePortal !== 'user') return undefined
    let active = true
    void getPublishedReviews()
      .then((reviews) => {
        if (active) setPublicReviews(reviews)
      })
      .catch(() => {
        if (active) setPublicReviews([])
      })
    return () => {
      active = false
    }
  }, [activePortal])

  // ─── Legacy taxonomy migration (admin only) ───────────────────────────────

  useEffect(() => {
    if (
      activePortal !== 'admin' ||
      !adminAuthenticated ||
      productsLoading ||
      !categoriesList.length
    ) {
      return
    }
    const legacySubcategories = legacySubcategoriesForProducts(
      productsList,
      categoriesList,
      subcategoriesList,
    )
    const effectiveSubcategories = [...subcategoriesList, ...legacySubcategories]
    const productsToMigrate = productsList.flatMap((product) => {
      const patch = legacyTaxonomyPatch(
        product,
        categoriesList,
        effectiveSubcategories,
      )
      return Object.keys(patch).length ? [{ ...product, ...patch }] : []
    })
    if (!productsToMigrate.length && !legacySubcategories.length) return

    const migrationKey = [
      ...productsToMigrate.map(
        (product) =>
          `${product.id}:${product.categoryId}:${product.category}:${product.subcategoryId}:${product.subcategory}`,
      ),
      ...legacySubcategories.map((subcategory) => subcategory.id),
    ]
      .sort()
      .join('|')
    if (taxonomyMigrationKey.current === migrationKey) return
    taxonomyMigrationKey.current = migrationKey

    void Promise.all([
      productsToMigrate.length ? saveProducts(productsToMigrate) : Promise.resolve(),
      legacySubcategories.length
        ? saveRecords('subcategories', legacySubcategories)
        : Promise.resolve(),
    ]).catch((error) => {
      taxonomyMigrationKey.current = ''
      failWith('Unable to migrate legacy product category references.')(error)
    })
  }, [
    activePortal,
    adminAuthenticated,
    categoriesList,
    productsList,
    productsLoading,
    subcategoriesList,
  ])

  // ─── Admin auth + restricted listeners ────────────────────────────────────

  useEffect(() => {
    let restrictedUnsubscribers = []
    let authRevision = 0

    const stopRestrictedListeners = () => {
      restrictedUnsubscribers.forEach((unsubscribe) => unsubscribe())
      restrictedUnsubscribers = []
    }
    const clearRestrictedData = () => {
      setOrdersList([])
      setRefundsList([])
      setCustomersList([])
      setReturnsList([])
      setAdminReviews([])
      setInvoiceSettings((current) => ({
        ...initialInvoiceSettings,
        tax: { ...initialInvoiceSettings.tax, ...current.tax },
      }))
    }

    const unsubscribeAuth = onIdTokenChanged(auth, async (user) => {
      const revision = ++authRevision
      stopRestrictedListeners()
      if (!user) {
        setAdminAuthenticated(false)
        clearRestrictedData()
        return
      }
      const authorized = await user
        .getIdTokenResult()
        .then((token) => token.claims.admin === true)
        .catch(() => false)
      if (revision !== authRevision) return // a newer auth event superseded this one
      setAdminAuthenticated(authorized)
      if (!authorized || activePortal !== 'admin') {
        clearRestrictedData()
        return
      }
      restrictedUnsubscribers = [
        subscribeToCollection('orders', setOrdersList, noop, { sort: true }),
        subscribeToCollection('refunds', setRefundsList, noop, { sort: true }),
        subscribeToCollection('returns', setReturnsList, noop, { sort: true }),
        subscribeToCollection(
          'users',
          (users) => setCustomersList(users.map(customerFromUserRecord)),
          noop,
        ),
        subscribeToCollection('reviews', setAdminReviews, noop, { sort: true }),
        subscribeToSetting(
          'admin',
          (value) => setAdminSettings((current) => ({
            ...mergeSetting(initialAdminSettings, value),
            minimumOrderEnabled: current.minimumOrderEnabled,
          })),
          noop,
        ),
        subscribeToSetting(
          'invoice',
          (value) => {
            setInvoiceSettings(mergeSetting(initialInvoiceSettings, value))
            setInvoiceSettingsError('')
            setInvoiceSettingsLoading(false)
          },
          (error) => {
            setInvoiceSettingsError(
              error.message || 'Unable to load private invoice settings.',
            )
            setInvoiceSettingsLoading(false)
          },
        ),
      ]
    })
    return () => {
      unsubscribeAuth()
      stopRestrictedListeners()
    }
  }, [activePortal])

  const switchPortal = (portal) => {
    const path = portal === 'admin' ? '/admin' : '/'
    if (window.location.pathname !== path) {
      window.history.pushState({ pridePortal: portal }, '', path)
    }
    setActivePortal(portal)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  const reviewsList =
    activePortal === 'admin' && adminAuthenticated ? adminReviews : publicReviews

  // ─── Settings handlers ────────────────────────────────────────────────────

  const updateMarketingSettings = (valueOrUpdater) => {
    const next =
      typeof valueOrUpdater === 'function'
        ? valueOrUpdater(marketingRef.current)
        : valueOrUpdater
    marketingRef.current = next
    setMarketingSettings(next)
    void saveSetting('marketing', next).catch(
      failWith('Unable to save marketing settings.'),
    )
  }

  const updateInvoiceSettings = async (settings, operationalAddress) => {
    const saved = await saveInvoiceSettings(settings, operationalAddress)
    if (saved?.settings) {
      setInvoiceSettings(mergeSetting(initialInvoiceSettings, saved.settings))
    }
    if (saved?.store) {
      setAdminSettings((current) => ({
        ...current,
        store: { ...current.store, ...saved.store },
      }))
    }
    if (saved?.pickup) {
      setShippingSettings((current) => ({
        ...current,
        pickup: { ...current.pickup, ...saved.pickup },
      }))
    }
    return saved?.settings
  }

  const handleUpdateMaintenance = async (enabled) => {
    const savedEnabled = await updateMaintenanceMode(enabled)
    setMaintenanceEnabled(savedEnabled)
    setMaintenanceError('')
    return savedEnabled
  }

  const updateMinimumOrderEnabled = async (enabled) => {
    const normalizedEnabled = enabled === true
    await saveSetting('storefront', { minimumOrderEnabled: normalizedEnabled })
    setAdminSettings((current) => ({
      ...current,
      minimumOrderEnabled: normalizedEnabled,
    }))
    updateStorefrontCache({
      storefront: {
        ...(storefrontMemoryCache?.storefront || {}),
        minimumOrderEnabled: normalizedEnabled,
      },
    })
    return normalizedEnabled
  }

  const updateReturnPolicyDefaults = async (defaults) => {
    const normalizedDefaults = normalizeReturnPolicyDefaults(defaults)
    await Promise.all([
      saveSetting('admin', { returnPolicyDefaults: normalizedDefaults }),
      saveSetting('storefront', { returnPolicyDefaults: normalizedDefaults }),
    ])
    setAdminSettings((current) => ({
      ...current,
      returnPolicyDefaults: normalizedDefaults,
    }))
    updateStorefrontCache({
      storefront: {
        ...(storefrontMemoryCache?.storefront || {}),
        returnPolicyDefaults: normalizedDefaults,
      },
    })
    return normalizedDefaults
  }

  // ─── Product handlers ─────────────────────────────────────────────────────

  const handleAddProduct = async (newProduct) => {
    const { imageFiles = [], ...productFields } = newProduct
    const sourceImages = imageListOf(productFields)
    const sourceImagePaths = leadingItems(
      productFields.imageStoragePaths,
      sourceImages.length,
    )
    const productId = createProductId()
    let uploadedImages = emptyImageUpload()
    let preparedVariants = emptyPreparedVariants()

    try {
      if (imageFiles.length) {
        uploadedImages = await uploadProductImages(productId, imageFiles)
      } else if (sourceImages.length) {
        uploadedImages = await copyProductImages(
          productId,
          sourceImages,
          sourceImagePaths,
        )
      }
      preparedVariants = await prepareProductVariants(
        productId,
        productFields.variants,
      )
      const images = uploadedImages.urls.length ? uploadedImages.urls : sourceImages
      assertImageCount(images)

      const { variants } = preparedVariants
      const openingStock = variants.length
        ? sumBy(variants, 'stock')
        : Math.max(0, Number(productFields.stock) || 0)
      const reservedStock = sumBy(variants, 'reservedStock')

      const product = await createProduct({
        ...productFields,
        variants,
        id: productId,
        image: images[0] || '',
        images,
        imageStoragePaths: uploadedImages.paths.length
          ? uploadedImages.paths
          : images.map(() => ''),
        thumbnail: uploadedImages.thumbnailUrls[0] || images[0] || '',
        thumbnails: uploadedImages.thumbnailUrls.length
          ? uploadedImages.thumbnailUrls
          : images,
        thumbnailStoragePaths: uploadedImages.thumbnailPaths.length
          ? uploadedImages.thumbnailPaths
          : images.map(() => ''),
        videos: [],
        stock: openingStock,
        reservedStock,
      })
      const result = variants.length
        ? { history: [] }
        : adjustProductStock([{ ...product, stock: 0 }], product.id, {
            type: 'add',
            quantity: openingStock,
            note: 'Opening stock for newly created or duplicated product',
          })
      setProductsList((current) =>
        current.some((item) => item.id === product.id)
          ? current
          : [product, ...current],
      )
      void saveRecords('inventoryHistory', result.history).catch(
        failWith('Unable to save inventory history.'),
      )
      return product
    } catch (error) {
      await discardUploads([
        ...uploadedImages.paths,
        ...uploadedImages.thumbnailPaths,
      ])
      await discardUploads(preparedVariants.uploadedPaths)
      throw error
    }
  }

  const handleUpdateProduct = async (updatedProduct) => {
    const { imageFiles = [], ...productFields } = updatedProduct
    const currentProduct = productsList.find(
      (product) => product.id === productFields.id,
    )
    if (!currentProduct) throw new Error('Product not found.')

    let uploadedImages = emptyImageUpload()
    let preparedVariants = emptyPreparedVariants()

    try {
      if (imageFiles.length) {
        uploadedImages = await uploadProductImages(currentProduct.id, imageFiles)
      }
      preparedVariants = await prepareProductVariants(
        currentProduct.id,
        productFields.variants,
        currentProduct.variants || [],
      )

      const retainedImages = imageListOf(productFields)
      const count = retainedImages.length
      const retainedImagePaths = leadingItems(productFields.imageStoragePaths, count)
      const retainedThumbnails = leadingItems(productFields.thumbnails, count)
      const retainedThumbnailPaths = leadingItems(
        productFields.thumbnailStoragePaths,
        count,
      )

      const images = [...retainedImages, ...uploadedImages.urls]
      assertImageCount(images)

      const thumbnails = [
        ...retainedImages.map((image, index) => retainedThumbnails[index] || image),
        ...uploadedImages.thumbnailUrls,
      ]
      const mediaFields = {
        image: images[0] || '',
        images,
        imageStoragePaths: [
          ...retainedImages.map((_, index) => retainedImagePaths[index] || ''),
          ...uploadedImages.paths,
        ],
        thumbnail: thumbnails[0] || images[0] || '',
        thumbnails,
        thumbnailStoragePaths: [
          ...retainedImages.map((_, index) => retainedThumbnailPaths[index] || ''),
          ...uploadedImages.thumbnailPaths,
        ],
      }

      const unusedPaths = (stored, retained) => {
        const keep = new Set(retained.filter(Boolean))
        return (stored || []).filter(Boolean).filter((path) => !keep.has(path))
      }
      const removedImagePaths = unusedPaths(
        currentProduct.imageStoragePaths,
        retainedImagePaths,
      )
      const removedThumbnailPaths = unusedPaths(
        currentProduct.thumbnailStoragePaths,
        retainedThumbnailPaths,
      )

      const { variants } = preparedVariants
      const hasVariants = variants.length > 0
      const reservedStock = hasVariants
        ? sumBy(variants, 'reservedStock')
        : Number(currentProduct.reservedStock || 0)
      const requestedStock = Math.max(
        reservedStock,
        hasVariants ? sumBy(variants, 'stock') : Number(productFields.stock) || 0,
      )
      const nextProduct = {
        ...productFields,
        variants,
        ...mediaFields,
        videos: [],
        stock: currentProduct.stock,
        reservedStock,
      }

      let savedProduct
      if (hasVariants || requestedStock === Number(currentProduct.stock)) {
        savedProduct = await saveProduct({
          ...nextProduct,
          ...(hasVariants ? { stock: requestedStock, reservedStock } : {}),
        })
      } else {
        await saveProduct(nextProduct)
        const inventoryResult = await adjustAdminInventory(productFields.id, {
          type: 'adjust',
          quantity: requestedStock,
          note: 'Stock updated from product editor',
        })
        savedProduct = inventoryResult.product
      }
      setProductsList((current) =>
        current.map((product) =>
          product.id === savedProduct.id ? savedProduct : product,
        ),
      )
      try {
        await removeProductImages([...removedImagePaths, ...removedThumbnailPaths])
        await removeProductImages(preparedVariants.replacedPaths)
      } catch (cleanupError) {
        failWith('The product was saved, but an old image could not be removed.')(
          cleanupError,
        )
      }
      return savedProduct
    } catch (error) {
      await discardUploads([
        ...uploadedImages.paths,
        ...uploadedImages.thumbnailPaths,
      ])
      await discardUploads(preparedVariants.uploadedPaths)
      throw error
    }
  }

  const handleDeleteProduct = async (productId) => {
    const product = productsList.find((item) => item.id === productId)
    await removeProduct(productId)
    setProductsList((prev) => prev.filter((p) => p.id !== productId))
    try {
      await removeProductImages([
        ...(product?.imageStoragePaths || []),
        ...(product?.thumbnailStoragePaths || []),
      ])
      await removeProductImages(
        (product?.variants || []).flatMap((variant) => [
          ...(variant.imageStoragePaths || []),
          ...(variant.thumbnailStoragePaths || []),
        ]),
      )
    } catch (cleanupError) {
      failWith('The product was deleted, but an image could not be removed.')(
        cleanupError,
      )
    }
  }

  const handleAdjustStock = async (productId, adjustment) => {
    try {
      const result = await adjustAdminInventory(productId, adjustment)
      if (result?.product) {
        setProductsList((current) =>
          current.map((product) =>
            product.id === productId ? result.product : product,
          ),
        )
      }
      return ''
    } catch (error) {
      return error.message || 'Unable to save the stock adjustment.'
    }
  }

  const handleAuditRefundInventory = () => auditAdminRefundInventory(100)

  // ─── Order, refund and return handlers ────────────────────────────────────

  const handleRequestCashfreeRefund = async (orderId, paymentId = '') => {
    try {
      await requestCashfreeRefund(orderId, paymentId)
      setProductsError(CASHFREE_REFUND_NOTICE)
    } catch (error) {
      failWith('Unable to request the Cashfree refund.')(error)
    }
  }

  const handleUpdateOrderStatus = async (orderId, newStatus, options = {}) => {
    const order = ordersList.find((item) => item.id === orderId)
    if (!order) return
    if (newStatus === 'Refunded' && order.paymentMethod === 'Cashfree') {
      await handleRequestCashfreeRefund(orderId)
      return
    }
    try {
      const result = await updateAdminOrderStatus(orderId, newStatus, options)
      if (result?.order) {
        setOrdersList((current) =>
          current.map((item) => (item.id === orderId ? result.order : item)),
        )
      }
      if (result?.products?.length) {
        const changedProducts = new Map(
          result.products.map((product) => [String(product.id), product]),
        )
        setProductsList((current) =>
          current.map(
            (product) => changedProducts.get(String(product.id)) || product,
          ),
        )
      }
      setProductsError('')
      return result?.order
    } catch (error) {
      failWith('Unable to update the order securely.')(error)
      return null
    }
  }

  const handleUpdateReturn = async (requestId, action, options = {}) => {
    const currentRequest = returnsList.find((item) => item.id === requestId)
    if (!currentRequest) return
    try {
      if (action === 'approve_refund') {
        const order = ordersList.find((item) => item.id === currentRequest.orderId)
        if (order?.paymentMethod !== 'Cashfree') {
          throw new Error('Only verified Cashfree payments can be refunded here.')
        }
        await requestCashfreeRefund(order.id, '', requestId)
        setProductsError(CASHFREE_REFUND_NOTICE)
        return
      }
      const result = await updateAdminReturnRequest(requestId, action, options)
      if (result?.returnRequest) {
        setReturnsList((current) => current.map((item) =>
          item.id === requestId ? result.returnRequest : item,
        ))
      }
      if (result?.products?.length) {
        const changedProducts = new Map(
          result.products.map((product) => [String(product.id), product]),
        )
        setProductsList((current) => current.map((product) =>
          changedProducts.get(String(product.id)) || product,
        ))
      }
      setProductsError('')
      return result
    } catch (error) {
      failWith('Unable to update the return request.')(error)
      throw error
    }
  }

  // ─── Coupon handlers ──────────────────────────────────────────────────────

  const handleAddCoupon = (coupon) => {
    setCouponsList((current) => [coupon, ...current])
    void saveRecord('coupons', coupon).catch(failWith('Unable to add the coupon.'))
  }
  const handleUpdateCoupon = (coupon) => {
    setCouponsList((current) =>
      current.map((item) => (item.id === coupon.id ? coupon : item)),
    )
    void saveRecord('coupons', coupon).catch(failWith('Unable to update the coupon.'))
  }
  const handleDeleteCoupon = (couponId) => {
    setCouponsList((current) => current.filter((coupon) => coupon.id !== couponId))
    void removeRecord('coupons', couponId).catch(
      failWith('Unable to delete the coupon.'),
    )
  }

  // ─── Category handlers ────────────────────────────────────────────────────

  const handleAddCategory = (category) => {
    setCategoriesList((current) => [...current, category])
    void saveRecord('categories', category).catch(
      failWith('Unable to add the category.'),
    )
  }

  const handleUpdateCategory = (category, previousName) => {
    setCategoriesList((current) =>
      current.map((item) => (item.id === category.id ? category : item)),
    )
    void saveRecord('categories', category, { merge: true }).catch(
      failWith('Unable to update the category.'),
    )
    if (!previousName || previousName === category.name) return

    const previousCategory = { ...category, name: previousName }
    const renamedProducts = productsList.map((product) =>
      productBelongsToCategory(product, previousCategory)
        ? { ...product, categoryId: category.id, category: category.name }
        : product,
    )
    setProductsList(renamedProducts)
    void saveProducts(getChangedProducts(productsList, renamedProducts)).catch(
      failWith('Unable to update product categories.'),
    )

    const belongsToCategory = (subcategory) =>
      String(subcategory.categoryId) === String(category.id)
    const renamedSubcategories = subcategoriesList.map((subcategory) =>
      belongsToCategory(subcategory)
        ? { ...subcategory, categoryName: category.name }
        : subcategory,
    )
    setSubcategoriesList(renamedSubcategories)
    void saveRecords(
      'subcategories',
      renamedSubcategories.filter(belongsToCategory),
    ).catch(failWith('Unable to update subcategories.'))
  }

  const handleDeleteCategory = (categoryId) => {
    const category = categoriesList.find((item) => item.id === categoryId)
    if (!category) return 'Category not found.'
    if (productsList.some((product) => productBelongsToCategory(product, category))) {
      return 'Move or delete products in this category before deleting it.'
    }
    if (
      subcategoriesList.some(
        (subcategory) => String(subcategory.categoryId) === String(category.id),
      )
    ) {
      return "Delete or move this category's subcategories before deleting it."
    }
    setCategoriesList((current) => current.filter((item) => item.id !== categoryId))
    void removeRecord('categories', categoryId).catch(
      failWith('Unable to delete the category.'),
    )
    return ''
  }

  // ─── Subcategory handlers ─────────────────────────────────────────────────

  const handleAddSubcategory = (subcategory) => {
    setSubcategoriesList((current) => [...current, subcategory])
    void saveRecord('subcategories', subcategory).catch(
      failWith('Unable to add the subcategory.'),
    )
  }

  const handleUpdateSubcategory = (subcategory, previousSubcategory) => {
    setSubcategoriesList((current) =>
      current.map((item) => (item.id === subcategory.id ? subcategory : item)),
    )
    void saveRecord('subcategories', subcategory, { merge: true }).catch(
      failWith('Unable to update the subcategory.'),
    )

    if (!previousSubcategory) return
    const category = categoriesList.find(
      (item) => String(item.id) === String(subcategory.categoryId),
    )
    if (!category) return
    const updatedProducts = productsList.map((product) =>
      productBelongsToSubcategory(product, previousSubcategory)
        ? {
            ...product,
            categoryId: category.id,
            category: category.name,
            subcategoryId: subcategory.id,
            subcategory: subcategory.name,
          }
        : product,
    )
    const changedProducts = getChangedProducts(productsList, updatedProducts)
    if (!changedProducts.length) return
    setProductsList(updatedProducts)
    void saveProducts(changedProducts).catch(
      failWith('Unable to update product subcategories.'),
    )
  }

  const handleDeleteSubcategory = (subcategoryId) => {
    const subcategory = subcategoriesList.find(
      (item) => String(item.id) === String(subcategoryId),
    )
    if (!subcategory) return 'Subcategory not found.'
    if (
      productsList.some((product) =>
        productBelongsToSubcategory(product, subcategory),
      )
    ) {
      return 'Move or delete products in this subcategory before deleting it.'
    }
    setSubcategoriesList((current) =>
      current.filter((item) => String(item.id) !== String(subcategoryId)),
    )
    void removeRecord('subcategories', subcategoryId).catch(
      failWith('Unable to delete the subcategory.'),
    )
    return ''
  }

  // ─── Review and customer handlers ─────────────────────────────────────────

  const refreshRatingStats = (productId, reviews) => {
    if (productId) void updateProductRatingStats(productId, reviews).catch(noop)
  }

  const handleUpdateReview = (review) => {
    const updatedReviews = adminReviews.map((item) =>
      item.id === review.id ? review : item,
    )
    setAdminReviews(updatedReviews)
    void saveRecord('reviews', review, { merge: true })
      .then(() => refreshRatingStats(review.productId, updatedReviews))
      .catch(failWith('Unable to update the review.'))
  }

  const handleDeleteReview = (reviewId) => {
    const targetReview = adminReviews.find((review) => review.id === reviewId)
    const updatedReviews = adminReviews.filter((review) => review.id !== reviewId)
    setAdminReviews(updatedReviews)
    void removeRecord('reviews', reviewId)
      .then(() => refreshRatingStats(targetReview?.productId, updatedReviews))
      .catch(failWith('Unable to delete the review.'))
  }

  const handleUpdateCustomer = async (customerId, status) => {
    await updateCustomerAccountStatus(customerId, status)
    setCustomersList((current) =>
      current.map((customer) =>
        customer.id === customerId ? { ...customer, status } : customer,
      ),
    )
  }

  // ─── Derived catalog data ─────────────────────────────────────────────────

  const featuredProductIds = marketingSettings.featuredProductIds

  const managedCategories = useMemo(
    () =>
      categoriesList.length
        ? categoriesList
        : [...new Set(productsList.map((product) => product.category).filter(Boolean))].map(
            (name) => ({
              id: `category-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
              name,
              description: '',
              enabled: true,
            }),
          ),
    [categoriesList, productsList],
  )

  const publishedReviews = useMemo(
    () => (reviewsList || []).filter((review) => review.status === 'Published'),
    [reviewsList],
  )

  const catalogProducts = useMemo(() => {
    const ratings = new Map()
    publishedReviews.forEach((review) => {
      if (!review.productId) return
      const key = String(review.productId)
      const entry = ratings.get(key) || { count: 0, sum: 0 }
      entry.count += 1
      entry.sum += Number(review.rating || 0)
      ratings.set(key, entry)
    })

    return productsList.map((product) => {
      const stats = ratings.get(String(product.id))
      const count = stats ? stats.count : 0
      return {
        ...normalizeProductTaxonomy(product, managedCategories, subcategoriesList),
        returnPolicy: applyReturnPolicyDefaults(
          product.returnPolicy,
          adminSettings.returnPolicyDefaults,
        ),
        rating: count > 0 ? Math.round((stats.sum / count) * 10) / 10 : 0,
        reviewsCount: count,
      }
    })
  }, [
    productsList,
    managedCategories,
    subcategoriesList,
    publishedReviews,
    adminSettings.returnPolicyDefaults,
  ])

  const storefrontProducts = useMemo(() => {
    const productIds = new Set(productsList.map((product) => String(product.id)))
    const configuredFeaturedIds = new Set(
      (featuredProductIds || [])
        .map(String)
        .filter((productId) => productIds.has(productId)),
    )

    return catalogProducts
      .filter((product) => {
        const category = categoryForProduct(product, managedCategories)
        const subcategory = subcategoryForProduct(
          product,
          subcategoriesList,
          category,
        )
        return (
          product.enabled !== false &&
          category?.enabled !== false &&
          subcategory?.enabled !== false
        )
      })
      .map((product) => ({
        ...productForStorefront(product),
        featured: configuredFeaturedIds.size
          ? configuredFeaturedIds.has(String(product.id))
          : product.featured,
      }))
  }, [
    catalogProducts,
    productsList,
    featuredProductIds,
    managedCategories,
    subcategoriesList,
  ])

  const handleRetryProducts = () => {
    setProductsLoading(true)
    setProductsError('')
    setProductsLoadAttempt((attempt) => attempt + 1)
  }

  return (
    <div className="min-h-screen bg-[#f7f8f5] font-sans text-slate-950 antialiased">
      {activePortal === 'user' ? (
        maintenanceEnabled ? (
          <MaintenancePage />
        ) : (
          <UserApp
            products={storefrontProducts}
            productsLoading={productsLoading}
            categoriesLoading={invoiceSettingsLoading}
            productsError={productsError}
            onRetryProducts={handleRetryProducts}
            coupons={couponsList}
            marketingSettings={marketingSettings}
            shippingSettings={shippingSettings}
            invoiceSettings={invoiceSettings}
            adminSettings={adminSettings}
            categories={managedCategories}
            subcategories={subcategoriesList}
            reviews={publishedReviews}
            onNewOrder={placeCustomerOrder}
            onCreateReturnRequest={createCustomerReturn}
            onCancelOrder={cancelCustomerOrder}
            onSubmitOrderFeedback={submitCustomerOrderFeedback}
            onCustomerAuthenticated={noop}
            onBeSellerClick={() => switchPortal('admin')}
          />
        )
      ) : (
        <Suspense
          fallback={
            <div className="grid min-h-screen place-items-center bg-[#f7f8f5] text-sm font-semibold text-slate-500">
              Loading admin portal…
            </div>
          }
        >
          <AdminApp
            products={catalogProducts}
            orders={ordersList}
            refunds={refundsList}
            returns={returnsList}
            coupons={couponsList}
            customers={customersList}
            productsLoading={productsLoading}
            productsError={productsError}
            categories={managedCategories}
            subcategories={subcategoriesList}
            reviews={reviewsList}
            marketingSettings={marketingSettings}
            shippingSettings={shippingSettings}
            invoiceSettings={invoiceSettings}
            invoiceSettingsLoading={invoiceSettingsLoading}
            invoiceSettingsError={invoiceSettingsError}
            adminSettings={adminSettings}
            maintenanceEnabled={maintenanceEnabled}
            maintenanceLoading={maintenanceLoading}
            maintenanceError={maintenanceError}
            minimumOrderEnabled={adminSettings.minimumOrderEnabled !== false}
            onAddProduct={handleAddProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onAdjustStock={handleAdjustStock}
            onAuditRefundInventory={handleAuditRefundInventory}
            onUpdateOrderStatus={handleUpdateOrderStatus}
            onRequestCashfreeRefund={handleRequestCashfreeRefund}
            onUpdateReturn={handleUpdateReturn}
            onAddCoupon={handleAddCoupon}
            onUpdateCoupon={handleUpdateCoupon}
            onDeleteCoupon={handleDeleteCoupon}
            onAddCategory={handleAddCategory}
            onUpdateCategory={handleUpdateCategory}
            onDeleteCategory={handleDeleteCategory}
            onAddSubcategory={handleAddSubcategory}
            onUpdateSubcategory={handleUpdateSubcategory}
            onDeleteSubcategory={handleDeleteSubcategory}
            onUpdateReview={handleUpdateReview}
            onDeleteReview={handleDeleteReview}
            onUpdateCustomer={handleUpdateCustomer}
            onUpdateMarketingSettings={updateMarketingSettings}
            onUpdateInvoiceSettings={updateInvoiceSettings}
            onUpdateMaintenance={handleUpdateMaintenance}
            onUpdateMinimumOrderEnabled={updateMinimumOrderEnabled}
            onUpdateReturnPolicyDefaults={updateReturnPolicyDefaults}
          />
        </Suspense>
      )}
    </div>
  )
}

export default App
