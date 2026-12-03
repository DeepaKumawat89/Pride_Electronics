const { updateUserProfile } = require('./authentication/update-user-profile')
const {
  releaseExpiredStockReservations,
} = require('./payments/release-expired-stock-reservations')
const { saveAccountState } = require('./account/save-account-state')
const { removeCartItems } = require('./account/remove-cart-items')
const { getMyCouponUsage } = require('./account/get-my-coupon-usage')
const { getOrderInvoice } = require('./orders/get-order-invoice')
const { createReturn } = require('./orders/create-return')
const { cancelOrder } = require('./orders/cancel-order')
const { submitOrderFeedback } = require('./orders/submit-order-feedback')
const {
  updateInvoiceSettings,
} = require('./admin/update-invoice-settings')
const {
  updateCustomerStatus,
} = require('./admin/update-customer-status')
const { updateOrderStatus } = require('./admin/update-order-status')
const { adjustInventory } = require('./admin/adjust-inventory')
const { auditRefundInventory } = require('./admin/audit-refund-inventory')
const { updateReturnRequest } = require('./admin/update-return-request')
const { sitemap } = require('./sitemap')
const { publicPage } = require('./public-pages')
const { createCashfreeOrder } = require('./payments/create-cashfree-order')
const { cashfreePaymentWebhook } = require('./payments/cashfree-webhook')
const { verifyCashfreePayment } = require('./payments/verify-cashfree-payment')
const { requestCashfreeRefund } = require('./payments/request-cashfree-refund')
const { onProductCreated, onProductUpdated } = require('./product-triggers')

module.exports = {
  updateUserProfile,
  releaseExpiredStockReservations,
  saveAccountState,
  removeCartItems,
  getMyCouponUsage,
  getOrderInvoice,
  createReturn,
  cancelOrder,
  submitOrderFeedback,
  updateInvoiceSettings,
  updateCustomerStatus,
  updateOrderStatus,
  adjustInventory,
  auditRefundInventory,
  updateReturnRequest,
  sitemap,
  publicPage,
  createCashfreeOrder,
  cashfreePaymentWebhook,
  verifyCashfreePayment,
  requestCashfreeRefund,
  onProductCreated,
  onProductUpdated,
}
