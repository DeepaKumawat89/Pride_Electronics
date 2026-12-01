const INDIAN_PIN_CODE = /^[1-9]\d{5}$/
const INDIAN_MOBILE_NUMBER = /^[6-9]\d{9}$/
const REQUIRED_FIELDS = ['fullName', 'phone', 'line1', 'city', 'state', 'pincode']

const clean = (value) => String(value || '').trim()

/**
 * Normalizes an address: maps the legacy "Work" label to "Office" and keeps
 * `line1` in sync with the structured fields. A legacy single-line address
 * is treated as `houseFlat` when no structured fields are present.
 */
export function normalizeAddress(address) {
  const source = address || {}
  const hasStructuredAddress = Boolean(source.houseFlat || source.street || source.area)
  const houseFlat = source.houseFlat || (hasStructuredAddress ? '' : source.line1 || '')
  const street = source.street || ''
  const area = source.area || ''
  const line1 = [houseFlat, street, area].filter(Boolean).join(', ') || source.line1 || ''

  return {
    ...source,
    label: source.label === 'Work' ? 'Office' : source.label || 'Home',
    houseFlat,
    street,
    area,
    line1,
    landmark: clean(source.landmark),
  }
}

/** Returns a user-facing error message, or an empty string when the address is valid. */
export function getAddressValidationError(address, { addressType = 'delivery' } = {}) {
  const normalized = normalizeAddress(address)

  if (REQUIRED_FIELDS.some((field) => !clean(normalized[field]))) {
    return `Please fill in all mandatory ${addressType} address fields.`
  }
  if (!INDIAN_MOBILE_NUMBER.test(clean(normalized.phone))) {
    return 'Enter a valid 10-digit Indian mobile number.'
  }
  if (!INDIAN_PIN_CODE.test(clean(normalized.pincode))) {
    return 'Enter a valid 6-digit Indian PIN code.'
  }
  return ''
}