export const RETURN_POLICY_TYPES = Object.freeze({
  RETURN: 'return',
  REPLACEMENT: 'replacement',
  NON_RETURNABLE: 'non-returnable',
})

export const RETURN_POLICY_OPTIONS = Object.freeze([
  { value: RETURN_POLICY_TYPES.RETURN, label: 'Return Available' },
  { value: RETURN_POLICY_TYPES.REPLACEMENT, label: 'Replacement Only' },
  { value: RETURN_POLICY_TYPES.NON_RETURNABLE, label: 'Non-Returnable / Non-Replaceable' },
])

export const RETURN_POLICY_VALUES = Object.freeze(
  RETURN_POLICY_OPTIONS.map((option) => option.value),
)

export const INITIAL_RETURN_POLICY_DEFAULTS = Object.freeze({
  [RETURN_POLICY_TYPES.RETURN]:
    'Products must be unused, in their original packaging, and include all supplied accessories and proof of purchase.',
  [RETURN_POLICY_TYPES.REPLACEMENT]:
    'Replacement is available for eligible defective, damaged, or incorrect products after verification.',
  [RETURN_POLICY_TYPES.NON_RETURNABLE]:
    'This product is not eligible for return or replacement, except where required by applicable customer rights.',
})

export const CUSTOMER_RIGHTS_NOTICE =
  'Defective, damaged, or incorrect products remain covered by applicable customer rights.'

const optionFor = (type) => RETURN_POLICY_OPTIONS.find((option) => option.value === type)

export function normalizeReturnPolicyDefaults(value = {}) {
  return Object.fromEntries(
    RETURN_POLICY_VALUES.map((type) => {
      const conditions = String(value?.[type] || '').trim().slice(0, 2000)
      return [type, conditions || INITIAL_RETURN_POLICY_DEFAULTS[type]]
    }),
  )
}

export function getDefaultReturnPolicyConditions(defaults, type) {
  const normalizedType = RETURN_POLICY_VALUES.includes(type)
    ? type
    : RETURN_POLICY_TYPES.RETURN
  return normalizeReturnPolicyDefaults(defaults)[normalizedType]
}

export function applyReturnPolicyDefaults(value, defaults) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value
  if (!RETURN_POLICY_VALUES.includes(value.type)) return value
  return {
    ...value,
    conditions: getDefaultReturnPolicyConditions(defaults, value.type),
  }
}

export function normalizeProductReturnPolicy(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const option = optionFor(String(value.type || '').trim())
  if (!option) return null
  const days = option.value === RETURN_POLICY_TYPES.NON_RETURNABLE
    ? 0
    : Math.max(1, Math.min(365, Math.floor(Number(value.days) || 0)))
  if (option.value !== RETURN_POLICY_TYPES.NON_RETURNABLE && !days) return null
  return {
    type: option.value,
    label: option.label,
    days,
    conditions: String(value.conditions || '').trim(),
    customerRights: String(value.customerRights || CUSTOMER_RIGHTS_NOTICE).trim(),
  }
}

export function getProductReturnPolicyDisplay(value, defaults = {}) {
  if (typeof value === 'string' && value.trim()) {
    return {
      type: 'legacy',
      label: 'Return / Replacement Policy',
      days: 0,
      conditions: value.trim(),
      customerRights: CUSTOMER_RIGHTS_NOTICE,
    }
  }
  const policy = normalizeProductReturnPolicy(value)
  if (!policy) {
    return {
      type: 'unspecified',
      label: 'Return / replacement policy not specified',
      days: 0,
      conditions: 'Contact Pride Circuit support for eligibility details.',
      customerRights: CUSTOMER_RIGHTS_NOTICE,
    }
  }
  return {
    ...policy,
    conditions:
      policy.conditions || getDefaultReturnPolicyConditions(defaults, policy.type),
  }
}

export function getReturnPolicyDeadline(deliveredAt, policy) {
  const deliveredTime = deliveredAt instanceof Date
    ? deliveredAt.getTime()
    : new Date(deliveredAt || 0).getTime()
  const days = Number(policy?.days || 0)
  if (!Number.isFinite(deliveredTime) || !Number.isInteger(days) || days <= 0) {
    return null
  }
  return new Date(deliveredTime + days * 24 * 60 * 60 * 1000)
}

export function isReturnPolicyEligible(deliveredAt, policy, now = Date.now()) {
  if (![RETURN_POLICY_TYPES.RETURN, RETURN_POLICY_TYPES.REPLACEMENT].includes(policy?.type)) {
    return false
  }
  const deliveredTime = deliveredAt instanceof Date
    ? deliveredAt.getTime()
    : new Date(deliveredAt || 0).getTime()
  const deadline = getReturnPolicyDeadline(deliveredAt, policy)
  return Boolean(
    deadline && deliveredTime <= Number(now) && Number(now) <= deadline.getTime(),
  )
}

