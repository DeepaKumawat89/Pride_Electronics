const RETURN_POLICY_TYPES = new Set(['return', 'replacement', 'non-returnable'])
const ELIGIBLE_POLICY_TYPES = new Set(['return', 'replacement'])
const CUSTOMER_RIGHTS_NOTICE =
  'Defective, damaged, or incorrect products remain covered by applicable customer rights.'

const asDate = (value) => {
  if (!value) return null
  const candidate = typeof value?.toDate === 'function' ? value.toDate() : new Date(value)
  return Number.isNaN(candidate.getTime()) ? null : candidate
}

const returnPolicySnapshotFor = (product = {}, returnPolicyDefaults = null) => {
  const source = product.returnPolicy
  const type = typeof source === 'string' && RETURN_POLICY_TYPES.has(source)
    ? source
    : RETURN_POLICY_TYPES.has(source?.type)
      ? source.type
      : 'unspecified'
  const usesCentralPolicy = returnPolicyDefaults !== null
  const configured = returnPolicyDefaults?.[type]
  const configuredDays = configured && typeof configured === 'object'
    ? configured.days
    : undefined
  const configuredConditions = configured && typeof configured === 'object'
    ? configured.conditions
    : configured
  const customConditions = source && typeof source === 'object'
    ? String(source.conditions || '').trim().slice(0, 2000)
    : ''
  const useCustomConditions = source?.useCustomConditions === true
  const days = type === 'non-returnable' || type === 'unspecified'
    ? 0
    : Math.max(1, Math.min(365, Math.floor(Number(
        usesCentralPolicy ? configuredDays ?? 7 : source?.days ?? 7,
      ) || 0)))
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
      (usesCentralPolicy
        ? (useCustomConditions && customConditions) || configuredConditions
        : typeof source === 'string' && !RETURN_POLICY_TYPES.has(source)
          ? source
          : source?.conditions) ||
        'Contact Pride Circuit support for eligibility details.',
    ).trim().slice(0, 2000),
    customerRights: String(
      usesCentralPolicy ? CUSTOMER_RIGHTS_NOTICE : source?.customerRights || CUSTOMER_RIGHTS_NOTICE,
    )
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

const returnItemKey = (item = {}) =>
  `${String(item.productId || '')}::${String(item.variantId || '')}`

const refundableItemAmountPaise = (item = {}, quantity, previouslyRequestedQuantity = 0) => {
  const orderedQuantity = Number(item.qty || item.quantity || 0)
  if (!Number.isInteger(orderedQuantity) || orderedQuantity < 1) return 0
  const savedLineTotalPaise = Number(item.lineTotalPaise)
  const lineTotalPaise = Number.isSafeInteger(savedLineTotalPaise) && savedLineTotalPaise >= 0
    ? savedLineTotalPaise
    : Number.isFinite(Number(item.lineTotal))
      ? Math.round(Number(item.lineTotal) * 100)
      : Number.isFinite(Number(item.taxableValue)) && Number.isFinite(Number(item.lineTax))
        ? Math.round((Number(item.taxableValue) + Number(item.lineTax)) * 100)
        : Math.round(
            (Number(item.price || item.unitPrice || 0) + Number(item.unitGst || 0)) *
              orderedQuantity * 100,
          )
  const quantityBefore = Number(previouslyRequestedQuantity)
  return Math.round(lineTotalPaise * (quantityBefore + quantity) / orderedQuantity) -
    Math.round(lineTotalPaise * quantityBefore / orderedQuantity)
}

const validateReturnSelection = ({
  order,
  requestedItems,
  requestType,
  existingRequests = [],
  now = new Date(),
}) => {
  const normalizedType = String(requestType || '').toLowerCase()
  if (!['return', 'replacement'].includes(normalizedType)) {
    throw new Error('Select return or replacement.')
  }
  if (!Array.isArray(requestedItems) || !requestedItems.length || requestedItems.length > 50) {
    throw new Error('Select at least one product.')
  }
  const eligibleItems = eligibleReturnItemsForOrder(order, now)
  const eligibleByKey = new Map(eligibleItems.map((item) => [returnItemKey(item), item]))
  const previouslyRequested = new Map()
  existingRequests
    .filter((request) => request.status !== 'Rejected')
    .flatMap((request) => request.items || [])
    .forEach((item) => {
      const key = returnItemKey(item)
      previouslyRequested.set(
        key,
        (previouslyRequested.get(key) || 0) + Number(item.requestedQuantity || item.qty || 0),
      )
    })

  const selectedKeys = new Set()
  const items = requestedItems.map((requested) => {
    const key = returnItemKey(requested)
    if (selectedKeys.has(key)) throw new Error('A product was selected more than once.')
    selectedKeys.add(key)
    const orderedItem = eligibleByKey.get(key)
    if (!orderedItem) throw new Error('A selected product is outside its policy period.')
    const policy = returnPolicySnapshotFor({ returnPolicy: orderedItem.returnPolicy })
    if (policy.type !== normalizedType) {
      throw new Error(`This product is eligible for ${policy.type} only.`)
    }
    const orderedQuantity = Number(orderedItem.qty || orderedItem.quantity || 0)
    const requestedQuantity = Number(requested.quantity || requested.qty || 0)
    const remainingQuantity = orderedQuantity - Number(previouslyRequested.get(key) || 0)
    if (!Number.isInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > remainingQuantity) {
      throw new Error('A selected return quantity is no longer available.')
    }
    const refundableAmountPaise = refundableItemAmountPaise(
      orderedItem,
      requestedQuantity,
      Number(previouslyRequested.get(key) || 0),
    )
    if (!Number.isSafeInteger(refundableAmountPaise) || refundableAmountPaise <= 0) {
      throw new Error('The refundable product amount is invalid.')
    }
    return {
      ...orderedItem,
      orderedQuantity,
      requestedQuantity,
      refundableAmountPaise,
    }
  })
  const refundAmountPaise = items.reduce(
    (total, item) => total + item.refundableAmountPaise,
    0,
  )
  if (!Number.isSafeInteger(refundAmountPaise) || refundAmountPaise <= 0 ||
      refundAmountPaise > Number(order.paymentAmountPaise || order.totalPaise || 0)) {
    throw new Error('The requested refund exceeds the verified payment amount.')
  }
  return { requestType: normalizedType, items, refundAmountPaise }
}

module.exports = {
  eligibleReturnItemsForOrder,
  returnItemKey,
  returnPolicySnapshotFor,
  validateReturnSelection,
}
