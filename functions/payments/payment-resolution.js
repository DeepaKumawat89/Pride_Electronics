const terminalUnpaidPaymentStatuses = new Set(['FAILED', 'USER_DROPPED', 'CANCELLED'])

function cashfreePaymentResolution(payments) {
  if (!Array.isArray(payments)) return 'unresolved'
  if (payments.some((payment) => String(payment.payment_status || '').toUpperCase() === 'SUCCESS')) {
    return 'paid'
  }
  if (!payments.length || payments.every((payment) =>
    terminalUnpaidPaymentStatuses.has(String(payment.payment_status || '').toUpperCase()),
  )) return 'unpaid'
  return 'unresolved'
}

function cashfreePaymentsForReconciliation(payments) {
  if (!Array.isArray(payments)) return []
  const supported = payments.filter((payment) =>
    ['SUCCESS', 'FAILED', 'PENDING', 'USER_DROPPED', 'CANCELLED'].includes(
      String(payment.payment_status || '').toUpperCase(),
    ),
  )
  const successful = supported.filter((payment) =>
    String(payment.payment_status || '').toUpperCase() === 'SUCCESS',
  )
  if (successful.length) return successful
  const unresolved = supported.filter((payment) =>
    !terminalUnpaidPaymentStatuses.has(String(payment.payment_status || '').toUpperCase()),
  )
  const candidates = unresolved.length ? unresolved : supported
  return candidates.length ? [candidates.reduce((latest, payment) => {
    const latestTime = Date.parse(latest.payment_time || latest.payment_completion_time || '')
    const paymentTime = Date.parse(payment.payment_time || payment.payment_completion_time || '')
    return Number.isFinite(paymentTime) && (!Number.isFinite(latestTime) || paymentTime > latestTime)
      ? payment
      : latest
  })] : []
}

module.exports = { cashfreePaymentResolution, cashfreePaymentsForReconciliation }
