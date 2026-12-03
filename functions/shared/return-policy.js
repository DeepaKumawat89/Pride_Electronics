const RETURN_POLICY_TYPES = new Set(['return', 'replacement', 'non-returnable'])
const ELIGIBLE_POLICY_TYPES = new Set(['return', 'replacement'])
const CUSTOMER_RIGHTS_NOTICE =
  'Defective, damaged, or incorrect products remain covered by applicable customer rights.'

const asDate = (value) => {
  if (!value) return null
  const candidate = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
  return Number.isNaN(candidate.getTime()) ? null : candidate
}

const returnPolicySnapshotFor = (product = {}, returnPolicyDefaults = {}) => {
  const source = product.returnPolicy
  const type = RETURN_POLICY_TYPES.has(source?.type)
    ? source.type
    : 'unspecified'
  const days = type === 'non-returnable' || type === 'unspecified'
    ? 0
    : Math.max(1, Math.min(365, Math.floor(Number(source?.days) || 0)))
  const labels = {
    return: 'Return Available',
    replacement: 'Replacement Only',
    'non-returnable': 'Non-Returnable / Non-Replaceable',
    unspecified: 'Return / replacement policy not specified',
  }
  return {
    type,
    label: labels[type],
    days,
    conditions: String(
      (typeof source === 'string'
        ? source
        : returnPolicyDefaults[type] || source?.conditions) ||
        'Contact Pride Circuit support for eligibility details.',
    ).trim().slice(0, 2000),
    customerRights: String(source?.customerRights || CUSTOMER_RIGHTS_NOTICE)
      .trim()
      .slice(0, 500),
  }
}

const deliveredAtForOrder = (order = {}) => {
  const deliveredEvent = [...(order.statusHistory || [])]
    .reverse()
    .find((event) => event.status === 'Delivered')
  const timestamp = asDate(deliveredEvent?.timestamp)
  if (timestamp) return timestamp

  const legacyDate = String(deliveredEvent?.date || '')
  return /^\d{4}-\d{2}-\d{2}$/.test(legacyDate)
    ? asDate(`${legacyDate}T23:59:59.999+05:30`)
    : null
}

const returnPolicyDeadline = (deliveredAt, policy = {}) => {
  const deliveredTime = asDate(deliveredAt)?.getTime()
  const days = Number(policy.days || 0)
  if (!Number.isFinite(deliveredTime) || !Number.isInteger(days) || days <= 0) {
    return null
  }
  return new Date(deliveredTime + days * 24 * 60 * 60 * 1000)
}

const eligibleReturnItemsForOrder = (order = {}, now = new Date()) => {
  const deliveredAt = deliveredAtForOrder(order)
  const nowTime = asDate(now)?.getTime()
  if (!deliveredAt || !Number.isFinite(nowTime) || nowTime < deliveredAt.getTime()) return []
  return (order.items || []).filter((item) => {
    const policy = returnPolicySnapshotFor({ returnPolicy: item.returnPolicy })
    const deadline = returnPolicyDeadline(deliveredAt, policy)
    return ELIGIBLE_POLICY_TYPES.has(policy.type) &&
      Boolean(deadline && nowTime <= deadline.getTime())
  })
}

module.exports = {
  eligibleReturnItemsForOrder,
  returnPolicySnapshotFor,
}
