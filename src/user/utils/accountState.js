import { normalizeAddress } from './address.js'
import { variantCartKey } from '../../utils/productVariants.js'

export const ACCOUNT_LIMITS = {
  wishlist: 200,
  addresses: 20,
  paymentMethods: 10,
  cart: 100,
  savedCart: 100,
}

const MAX_CART_QUANTITY = 100
const ADDRESS_TYPES = ['Shipping', 'Billing']
const PAYMENT_TYPES = ['UPI', 'Debit Card', 'Credit Card']

/* -------------------------------------------------------------------------- */
/* Generic helpers                                                            */
/* -------------------------------------------------------------------------- */

const list = (value) => (Array.isArray(value) ? value : [])
const text = (value, max) => String(value || '').trim().slice(0, max)
const digits = (value) => String(value || '').replace(/\D/g, '')
const isObject = (value) => Boolean(value) && typeof value === 'object'
const sameId = (a, b) => String(a) === String(b)

/**
 * De-duplicates by key, then applies the limit. For duplicate keys the last value
 * wins while the first occurrence keeps its position (Map semantics).
 */
const uniqueBy = (values, keyFor, limit) =>
  [...new Map(values.map((value) => [keyFor(value), value])).values()].slice(0, limit)

const cartKeyOf = (item) => variantCartKey(item.productId, item.variantId)

/* -------------------------------------------------------------------------- */
/* Entry normalizers                                                          */
/* -------------------------------------------------------------------------- */

const normalizeSavedAddress = (value) => {
  const address = normalizeAddress(value)
  const houseFlat = text(address.houseFlat, 150)
  const street = text(address.street, 200)
  const area = text(address.area, 150)
  return {
    id: text(address.id, 100),
    type: ADDRESS_TYPES.includes(address.type) ? address.type : 'Shipping',
    label: text(address.label || 'Home', 30),
    fullName: text(address.fullName, 100),
    phone: digits(address.phone).slice(-10),
    houseFlat,
    street,
    area,
    line1: text([houseFlat, street, area].filter(Boolean).join(', ') || address.line1, 500),
    landmark: text(address.landmark, 150),
    city: text(address.city, 100),
    state: text(address.state, 100),
    pincode: text(address.pincode, 6),
    isDefault: address.isDefault === true,
  }
}

const normalizeSavedPayment = (payment) => {
  const type = PAYMENT_TYPES.includes(payment.type) ? payment.type : 'UPI'
  const isUpi = type === 'UPI'
  return {
    id: text(payment.id, 100),
    type,
    holder: text(payment.holder, 100),
    last4: isUpi ? '' : digits(payment.last4).slice(-4),
    expiry: isUpi ? '' : text(payment.expiry, 7),
    upiId: isUpi ? text(payment.upiId, 100) : '',
    isDefault: payment.isDefault === true,
  }
}

const normalizeAddresses = (values) =>
  uniqueBy(
    list(values).filter(isObject).map(normalizeSavedAddress).filter((address) => address.id),
    (address) => String(address.id),
    ACCOUNT_LIMITS.addresses,
  )

const normalizeCartItem = (item) => ({
  productId: text(item.productId, 100),
  ...(item.variantId ? { variantId: text(item.variantId, 100) } : {}),
  quantity: Math.max(1, Math.min(MAX_CART_QUANTITY, Number(item.quantity) || 1)),
})

/** Saved items may be stored as `{ productId, variantId }` or, in legacy data, a bare id. */
const normalizeSavedCartItem = (item) => ({
  productId: text(isObject(item) ? item.productId : item, 100),
  ...(item?.variantId ? { variantId: text(item.variantId, 100) } : {}),
})

/* -------------------------------------------------------------------------- */
/* Account state                                                              */
/* -------------------------------------------------------------------------- */

export const normalizeAccountState = (account = {}) => ({
  wishlistIds: uniqueBy(
    list(account.wishlistIds)
      .filter((id) => id !== null && id !== undefined)
      .map((id) => text(id, 100))
      .filter(Boolean),
    String,
    ACCOUNT_LIMITS.wishlist,
  ),
  addresses: normalizeAddresses(account.addresses),
  paymentMethods: uniqueBy(
    list(account.paymentMethods)
      .filter(isObject)
      .map(normalizeSavedPayment)
      .filter((payment) => payment.id),
    (payment) => String(payment.id),
    ACCOUNT_LIMITS.paymentMethods,
  ),
  cartItems: uniqueBy(
    list(account.cartItems)
      .filter((item) => item?.productId !== null && item?.productId !== undefined)
      .map(normalizeCartItem)
      .filter((item) => item.productId),
    cartKeyOf,
    ACCOUNT_LIMITS.cart,
  ),
  savedCartItems: uniqueBy(
    list(account.savedCartItems)
      .map(normalizeSavedCartItem)
      .filter((item) => item.productId),
    cartKeyOf,
    ACCOUNT_LIMITS.savedCart,
  ),
})

export const emptyAccountState = () => normalizeAccountState()

/** Merges a guest session into the signed-in account; guest cart values win on conflicts. */
export const mergeInitialGuestAccount = (remoteAccount, guestAccount) => {
  const remote = normalizeAccountState(remoteAccount)
  const guest = normalizeAccountState(guestAccount)
  const cartItems = uniqueBy(
    [...remote.cartItems, ...guest.cartItems],
    cartKeyOf,
    ACCOUNT_LIMITS.cart,
  )
  const cartKeys = new Set(cartItems.map(cartKeyOf))
  return normalizeAccountState({
    ...remote,
    wishlistIds: [...remote.wishlistIds, ...guest.wishlistIds],
    cartItems,
    savedCartItems: [...remote.savedCartItems, ...guest.savedCartItems].filter(
      (item) => !cartKeys.has(cartKeyOf(item)),
    ),
  })
}

/* -------------------------------------------------------------------------- */
/* Address list operations                                                    */
/* -------------------------------------------------------------------------- */

/** Normalizes the list and guarantees exactly one default (the first if none is set). */
export const ensureSingleDefaultAddress = (addresses = []) => {
  const normalized = normalizeAddresses(addresses)
  const defaultIndex = normalized.findIndex((address) => address.isDefault)
  const activeIndex = defaultIndex >= 0 ? defaultIndex : 0
  return normalized.map((address, index) => ({ ...address, isDefault: index === activeIndex }))
}

const withOnlyDefault = (addresses, addressId) =>
  addresses.map((item) => ({ ...item, isDefault: sameId(item.id, addressId) }))

export const upsertSavedAddress = (addresses, address, newId) => {
  const savedAddress = normalizeAddress({ ...address, id: address.id || newId })
  const exists = addresses.some((item) => sameId(item.id, savedAddress.id))

  let nextAddresses = exists
    ? addresses.map((item) => (sameId(item.id, savedAddress.id) ? savedAddress : item))
    : [...addresses, savedAddress]
  if (savedAddress.isDefault) {
    nextAddresses = withOnlyDefault(nextAddresses, savedAddress.id)
  }
  nextAddresses = ensureSingleDefaultAddress(nextAddresses)

  return {
    addresses: nextAddresses,
    savedAddress: nextAddresses.find((item) => sameId(item.id, savedAddress.id)),
    existed: exists,
  }
}

export const removeSavedAddress = (addresses, addressId) =>
  ensureSingleDefaultAddress(addresses.filter((item) => !sameId(item.id, addressId)))

export const setDefaultSavedAddress = (addresses, addressId) => {
  if (!addresses.some((item) => sameId(item.id, addressId))) {
    return ensureSingleDefaultAddress(addresses)
  }
  return ensureSingleDefaultAddress(withOnlyDefault(addresses, addressId))
}