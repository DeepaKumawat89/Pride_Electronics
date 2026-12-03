import { publicBusinessInformation } from './business.js'
import { INITIAL_RETURN_POLICY_DEFAULTS } from '../utils/productReturnPolicy.js'

export const initialAdminSettings = {
  minimumOrderEnabled: true,
  store: {
    name: publicBusinessInformation.brandName,
    registeredTradeName: publicBusinessInformation.registeredTradeName,
    proprietor: publicBusinessInformation.proprietor,
    gstin: publicBusinessInformation.gstin,
    operationalAddress: publicBusinessInformation.operationalAddress,
    supportEmail: publicBusinessInformation.supportEmail,
    supportPhone: publicBusinessInformation.phone,
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    orderPrefix: 'ORD',
  },
  notifications: {
    newOrders: true,
    lowStock: true,
    failedPayments: true,
    returns: true,
    browserAlerts: true,
    dailySummary: false,
  },
  email: {
    enabled: true,
    provider: 'SMTP',
    fromName: 'Pride Circuit',
    fromEmail: '',
    replyTo: publicBusinessInformation.supportEmail,
    smtpHost: '',
    smtpPort: 587,
    encryption: 'TLS',
    username: '',
    password: '',
    orderConfirmation: true,
    shippingUpdates: true,
    refundUpdates: true,
  },
  security: {
    sessionTimeoutMinutes: 60,
    loginAlerts: true,
    requireStrongPasswords: true,
  },
  returnPolicyDefaults: { ...INITIAL_RETURN_POLICY_DEFAULTS },
  roles: [
    {
      id: 'role-store-admin',
      name: 'Store Administrator',
      description: 'Full access to every admin section.',
      permissions: ['*'],
      protected: true,
    },
    {
      id: 'role-order-manager',
      name: 'Order Manager',
      description: 'Manage orders, payments, returns, and customers.',
      permissions: ['dashboard', 'orders', 'payments', 'returns', 'users'],
    },
    {
      id: 'role-catalog-manager',
      name: 'Catalog Manager',
      description: 'Manage products, inventory, offers, and coupons.',
      permissions: ['dashboard', 'products', 'categories', 'inventory', 'offers', 'coupons', 'reviews'],
    },
  ],
}
