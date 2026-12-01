import { normalizeCheckoutSelection } from './checkoutSelection'

const CHECKOUT_DRAFT_PREFIX = 'pride_checkout_draft'
const CHECKOUT_SELECTION_PREFIX = 'pride_checkout_selection'
const LEGACY_CHECKOUT_SELECTION_KEY = 'pride_checkout_selection'

const accountKey = (prefix, uid) => {
  const accountId = String(uid || '').trim()
  return accountId ? `${prefix}:${accountId}` : ''
}

const readSessionValue = (key) => {
  if (!key) return null
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null')
  } catch {
    return null
  }
}

export const readCheckoutDraft = (uid) =>
  readSessionValue(accountKey(CHECKOUT_DRAFT_PREFIX, uid))

export const writeCheckoutDraft = (uid, draft) => {
  const key = accountKey(CHECKOUT_DRAFT_PREFIX, uid)
  if (!key || !draft || typeof draft !== 'object') return
  const current = readSessionValue(key) || {}
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...current, ...draft }))
  } catch {
    // Checkout remains usable if browser session storage is unavailable.
  }
}

export const readCheckoutSelection = (uid) => {
  sessionStorage.removeItem(LEGACY_CHECKOUT_SELECTION_KEY)
  return normalizeCheckoutSelection(
    readSessionValue(accountKey(CHECKOUT_SELECTION_PREFIX, uid)),
  )
}

export const writeCheckoutSelection = (uid, selection) => {
  const key = accountKey(CHECKOUT_SELECTION_PREFIX, uid)
  if (!key) return
  const normalized = normalizeCheckoutSelection(selection)
  try {
    if (normalized) sessionStorage.setItem(key, JSON.stringify(normalized))
    else sessionStorage.removeItem(key)
  } catch {
    // Checkout remains usable if browser session storage is unavailable.
  }
}

export const clearCheckoutSession = (uid) => {
  const draftKey = accountKey(CHECKOUT_DRAFT_PREFIX, uid)
  const selectionKey = accountKey(CHECKOUT_SELECTION_PREFIX, uid)
  if (draftKey) sessionStorage.removeItem(draftKey)
  if (selectionKey) sessionStorage.removeItem(selectionKey)
  sessionStorage.removeItem(LEGACY_CHECKOUT_SELECTION_KEY)
}
