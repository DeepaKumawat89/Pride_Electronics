const terminalUnpaidPaymentStatuses = new Set(['FAILED', 'USER_DROPPED'])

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

module.exports = { cashfreePaymentResolution }
