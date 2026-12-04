import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  deleteField,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'

const projectId = 'demo-pride-circuit'
let testEnvironment

before(async () => {
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  })
})

beforeEach(async () => {
  await testEnvironment.clearFirestore()
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const database = context.firestore()
    await setDoc(doc(database, 'users', 'UID_A'), {
      uid: 'UID_A',
      name: 'User A',
      email: 'a@example.com',
      role: 'customer',
      wishlistIds: [],
      addresses: [],
      paymentMethods: [],
      cartItems: [],
      savedCartItems: [],
    })
    await setDoc(doc(database, 'users', 'UID_B'), {
      uid: 'UID_B',
      name: 'User B',
      email: 'b@example.com',
      role: 'customer',
      wishlistIds: [],
      addresses: [],
      paymentMethods: [],
      cartItems: [],
      savedCartItems: [],
    })
    await setDoc(doc(database, 'orders', 'ORDER_A'), {
      userId: 'UID_A',
      status: 'Pending',
    })
    await setDoc(doc(database, 'orders', 'ORDER_B'), {
      userId: 'UID_B',
      status: 'Pending',
    })
    await setDoc(doc(database, 'admins', 'UID_ADMIN'), {
      uid: 'UID_ADMIN',
      name: 'Store Administrator',
      role: 'Store Administrator',
    })
    await setDoc(doc(database, 'products', 'PRODUCT_1'), {
      name: 'Test product',
      stock: 5,
    })
    await setDoc(doc(database, 'subcategories', 'SUBCATEGORY_1'), {
      name: 'Test subcategory',
      categoryId: 'CATEGORY_1',
      enabled: true,
    })
    await setDoc(doc(database, 'inventoryHistory', 'ENTRY_1'), {
      productId: 'PRODUCT_1',
      adjustment: 5,
    })
  })
})

after(async () => {
  await testEnvironment?.cleanup()
})

test('the product SKU counter is admin-only, monotonic, and transaction-safe', async () => {
  const adminDatabase = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const regularDatabase = testEnvironment.authenticatedContext('UID_A').firestore()
  const counterReference = doc(adminDatabase, 'skuCounters', 'products')

  const allocateSequence = () => runTransaction(adminDatabase, async (transaction) => {
    const snapshot = await transaction.get(counterReference)
    const nextSequence = Math.max(
      36,
      snapshot.exists() ? Number(snapshot.data().lastSequence) || 0 : 0,
    ) + 1
    transaction.set(counterReference, { lastSequence: nextSequence })
    return nextSequence
  })

  const allocated = await Promise.all([allocateSequence(), allocateSequence()])
  assert.deepEqual(allocated.sort((first, second) => first - second), [37, 38])
  assert.equal((await getDoc(counterReference)).data().lastSequence, 38)

  await assertFails(getDoc(doc(regularDatabase, 'skuCounters', 'products')))
  await assertFails(
    setDoc(doc(regularDatabase, 'skuCounters', 'products'), { lastSequence: 39 }),
  )
  await assertFails(setDoc(counterReference, { lastSequence: 37 }))
  await assertFails(deleteDoc(counterReference))
})

test('User A can read their profile but direct account writes require the backend', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()
  const ownProfile = doc(database, 'users', 'UID_A')

  await assertSucceeds(getDoc(ownProfile))
  await assertFails(
    updateDoc(ownProfile, {
      wishlistIds: ['product-1'],
      cartItems: [{ productId: 'product-1', quantity: 1 }],
      addresses: [{ id: 'address-1', city: 'Jaipur' }],
      paymentMethods: [{ id: 'payment-1', type: 'UPI' }],
      updatedAt: new Date(),
    }),
  )
  await assertFails(updateDoc(ownProfile, { role: 'admin' }))
  await assertFails(deleteDoc(ownProfile))
})

test('User A cannot read, update, or delete users/UID_B', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()
  const otherProfile = doc(database, 'users', 'UID_B')

  await assertFails(getDoc(otherProfile))
  await assertFails(getDocs(collection(database, 'users')))
  await assertFails(updateDoc(otherProfile, { wishlistIds: ['product-1'] }))
  await assertFails(deleteDoc(otherProfile))
})

test('User B cannot read or update users/UID_A', async () => {
  const database = testEnvironment.authenticatedContext('UID_B').firestore()
  const otherProfile = doc(database, 'users', 'UID_A')

  await assertFails(getDoc(otherProfile))
  await assertFails(updateDoc(otherProfile, { addresses: [] }))
})

test('unauthenticated clients cannot read user profiles', async () => {
  const database = testEnvironment.unauthenticatedContext().firestore()
  await assertFails(getDoc(doc(database, 'users', 'UID_A')))
})

test('a signed-in user can create only their validated customer profile', async () => {
  const database = testEnvironment.authenticatedContext('UID_NEW', {
    email: 'new@example.com',
    email_verified: true,
  }).firestore()
  const ownProfile = doc(database, 'users', 'UID_NEW')

  await assertSucceeds(setDoc(ownProfile, {
    uid: 'UID_NEW',
    name: 'New Customer',
    phone: '9876543210',
    phoneNormalized: '9876543210',
    email: 'new@example.com',
    emailVerified: true,
    role: 'customer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }))
  await assertFails(updateDoc(ownProfile, { role: 'admin' }))
})

test('profile creation rejects forged identity and privileged fields', async () => {
  const database = testEnvironment.authenticatedContext('UID_FORGED', {
    email: 'owner@example.com',
    email_verified: false,
  }).firestore()

  await assertFails(setDoc(doc(database, 'users', 'UID_OTHER'), {
    uid: 'UID_OTHER',
    name: 'Wrong Owner',
    email: 'owner@example.com',
    emailVerified: false,
    role: 'customer',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }))
  await assertFails(setDoc(doc(database, 'users', 'UID_FORGED'), {
    uid: 'UID_FORGED',
    name: 'Forged Admin',
    email: 'different@example.com',
    emailVerified: true,
    role: 'admin',
    status: 'Active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }))
})

test('subcategory catalog documents remain publicly readable', async () => {
  const database = testEnvironment.unauthenticatedContext().firestore()
  await assertSucceeds(
    getDoc(doc(database, 'subcategories', 'SUBCATEGORY_1')),
  )
})

test('product catalog documents remain publicly listable without authentication', async () => {
  const database = testEnvironment.unauthenticatedContext().firestore()
  const snapshot = await assertSucceeds(getDocs(collection(database, 'products')))
  assert.equal(snapshot.docs.some((item) => item.id === 'PRODUCT_1'), true)
})

test('orders are readable only by their owner and require an ownership query', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()

  await assertSucceeds(getDoc(doc(database, 'orders', 'ORDER_A')))
  await assertFails(getDoc(doc(database, 'orders', 'ORDER_B')))
  await assertSucceeds(
    getDocs(query(
      // Queries must carry the same userId constraint enforced by the rules.
      // This prevents listing orders that belong to another Firebase uid.
      collection(database, 'orders'),
      where('userId', '==', 'UID_A'),
    )),
  )
  await assertFails(getDocs(collection(database, 'orders')))
})

test('customers cannot directly create, update, or delete order documents', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()

  await assertFails(
    setDoc(doc(database, 'orders', 'ORDER_NEW'), {
      userId: 'UID_A',
      status: 'Pending',
    }),
  )
  await assertFails(updateDoc(doc(database, 'orders', 'ORDER_A'), { status: 'Delivered' }))
  await assertFails(deleteDoc(doc(database, 'orders', 'ORDER_A')))
})

test('unused top-level cart, wishlist, and address paths stay default-denied', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()

  for (const collectionName of ['carts', 'wishlists', 'addresses']) {
    await assertFails(getDoc(doc(database, collectionName, 'UID_A')))
    await assertFails(setDoc(doc(database, collectionName, 'UID_A'), { userId: 'UID_A' }))
  }
})

test('a normal user cannot read admin data or perform direct admin writes', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()

  await assertFails(getDoc(doc(database, 'admins', 'UID_ADMIN')))
  await assertFails(getDoc(doc(database, 'inventoryHistory', 'ENTRY_1')))
  await assertFails(updateDoc(doc(database, 'products', 'PRODUCT_1'), { stock: 999 }))
  await assertFails(
    updateDoc(doc(database, 'subcategories', 'SUBCATEGORY_1'), { enabled: false }),
  )
  await assertFails(
    setDoc(doc(database, 'admins', 'UID_A'), {
      uid: 'UID_A',
      role: 'Store Administrator',
    }),
  )
})

test('an admin custom claim authorizes privileged Firestore operations', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()

  await assertSucceeds(getDoc(doc(database, 'users', 'UID_B')))
  await assertSucceeds(getDoc(doc(database, 'inventoryHistory', 'ENTRY_1')))
  await assertSucceeds(
    updateDoc(doc(database, 'products', 'PRODUCT_1'), { stock: 4 }),
  )
  await assertSucceeds(
    updateDoc(doc(database, 'subcategories', 'SUBCATEGORY_1'), { enabled: false }),
  )
  await assertSucceeds(
    updateDoc(doc(database, 'users', 'UID_B'), { status: 'Suspended' }),
  )
  await assertFails(
    updateDoc(doc(database, 'orders', 'ORDER_A'), { status: 'Shipped' }),
  )
  await assertFails(
    setDoc(doc(database, 'refunds', 'REFUND_DIRECT'), {
      orderId: 'ORDER_A',
      provider: 'manual',
      status: 'Refunded',
    }),
  )
})

test('role and permission claims without admin true grant no admin access', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_UNTRUSTED_ROLE', {
      role: 'Store Administrator',
      permissions: ['*'],
    })
    .firestore()

  await assertFails(getDoc(doc(database, 'users', 'UID_B')))
  await assertFails(
    updateDoc(doc(database, 'products', 'PRODUCT_1'), { stock: 3 }),
  )
})

test('admin product creates require complete fields and valid INR pricing', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const validProduct = {
    name: 'Validated product',
    brand: 'Pride',
    description: 'A complete product description for validation.',
    categoryId: 'CATEGORY_1',
    category: 'Electronics',
    subcategoryId: 'SUBCATEGORY_1',
    subcategory: 'Accessories',
    price: 900.45,
    pricingModel: 'gst-exclusive-v1',
    priceIncludesTax: false,
    taxRate: 18,
    stock: 5,
    modelNumber: 'MODEL-1',
    hsnCode: '85371000',
    specs: ['Power: 10 W'],
    image: 'https://example.com/product.webp',
    images: ['https://example.com/product.webp'],
    imageStoragePaths: [''],
  }

  await assertSucceeds(
    setDoc(doc(database, 'products', 'VALID_PRODUCT'), validProduct),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'LEGACY_PRICE_FIELDS'), {
      ...validProduct,
      originalPrice: 1000,
      discount: 10,
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'TAX_INCLUDED_PRICE'), {
      ...validProduct,
      priceIncludesTax: true,
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'NO_IMAGES'), {
      ...validProduct,
      image: '',
      images: [],
      imageStoragePaths: [],
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'TOO_MANY_IMAGES'), {
      ...validProduct,
      images: [
        'https://example.com/1.webp',
        'https://example.com/2.webp',
        'https://example.com/3.webp',
        'https://example.com/4.webp',
      ],
      image: 'https://example.com/1.webp',
      imageStoragePaths: ['', '', '', ''],
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'MISALIGNED_IMAGES'), {
      ...validProduct,
      images: [
        'https://example.com/1.webp',
        'https://example.com/2.webp',
      ],
      image: 'https://example.com/1.webp',
      imageStoragePaths: [''],
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'WRONG_IMAGE_PATH'), {
      ...validProduct,
      imageStoragePaths: ['products/ANOTHER_PRODUCT/photo.webp'],
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'MISSING_SUBCATEGORY'), {
      ...validProduct,
      subcategoryId: '',
      subcategory: '',
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'INVALID_HSN'), {
      ...validProduct,
      hsnCode: '85371A00',
    }),
  )
  await assertSucceeds(
    setDoc(doc(database, 'products', 'MISSING_HSN'),
      Object.fromEntries(
        Object.entries(validProduct).filter(([key]) => key !== 'hsnCode'),
      ),
    ),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'INVALID_PRECISION'), {
      ...validProduct,
      price: 900.451,
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'INVALID_DISCOUNT'), {
      ...validProduct,
      discount: 100.01,
    }),
  )
  await assertFails(
    setDoc(doc(database, 'products', 'MISMATCHED_DISCOUNT_PRICE'), {
      ...validProduct,
      price: 950,
    }),
  )
})

test('admin product pricing accepts valid cents affected by floating-point precision', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const validProduct = {
    name: 'Precision-safe product',
    brand: 'Pride',
    description: 'A complete product description for price validation.',
    categoryId: 'CATEGORY_1',
    category: 'Electronics',
    subcategoryId: 'SUBCATEGORY_1',
    subcategory: 'Accessories',
    pricingModel: 'gst-exclusive-v1',
    priceIncludesTax: false,
    taxRate: 18,
    stock: 5,
    modelNumber: 'MODEL-1',
    specs: ['Power: 10 W'],
    image: 'https://example.com/product.webp',
    images: ['https://example.com/product.webp'],
    imageStoragePaths: [''],
  }

  for (const price of [66.48, 66.49, 66.5]) {
    await assertSucceeds(
      setDoc(doc(database, 'products', `PRICE_${String(price).replace('.', '_')}`), {
        ...validProduct,
        price,
      }),
    )
  }

  await assertFails(
    setDoc(doc(database, 'products', 'PRICE_THREE_DECIMALS'), {
      ...validProduct,
      price: 66.491,
    }),
  )
})

test('an admin can create the complete product editor payload', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const product = {
    name: 'Complete product editor payload',
    sku: 'COMPLETE-1',
    brand: 'Pride',
    description: 'A complete product description created by the admin editor.',
    categoryId: 'CATEGORY_1',
    category: 'Electronics',
    subcategoryId: 'SUBCATEGORY_1',
    subcategory: 'Accessories',
    price: 900.45,
    pricingModel: 'gst-exclusive-v1',
    priceIncludesTax: false,
    pricingTiers: [],
    enableBulkPricing: false,
    taxRate: 18,
    stock: 5,
    reservedStock: 0,
    lowStockThreshold: 2,
    modelNumber: 'MODEL-1',
    hsnCode: '85371000',
    specs: ['Power: 10 W'],
    image: 'https://example.com/product.webp',
    images: ['https://example.com/product.webp'],
    imageStoragePaths: ['products/FULL_PRODUCT/photo.webp'],
    variants: [],
    videos: [],
    badge: '',
    warranty: '',
    weight: '',
    dimensions: '',
    deliveryInformation: '',
    rating: 0,
    reviewsCount: 0,
    featured: true,
    enabled: true,
    returnPolicy: {
      type: 'return',
      days: 7,
      conditions: 'Return the product in its original condition.',
      customerRights: 'Statutory consumer rights remain unaffected.',
    },
    createdAt: '2026-10-27T00:00:00.000Z',
    updatedAt: '2026-10-27T00:00:00.000Z',
  }

  await assertSucceeds(
    setDoc(doc(database, 'products', 'FULL_PRODUCT'), product),
  )
  await assertSucceeds(
    updateDoc(doc(database, 'products', 'FULL_PRODUCT'), {
      name: 'Updated complete product payload',
      updatedAt: '2026-10-27T00:01:00.000Z',
    }),
  )
  await assertFails(
    updateDoc(doc(database, 'products', 'FULL_PRODUCT'), {
      reservedStock: 1,
      updatedAt: '2026-10-27T00:01:30.000Z',
    }),
  )
  await assertSucceeds(
    updateDoc(doc(database, 'products', 'FULL_PRODUCT'), {
      minimumOrderQuantity: 5,
      updatedAt: '2026-10-27T00:02:00.000Z',
    }),
  )
  await assertFails(
    updateDoc(doc(database, 'products', 'FULL_PRODUCT'), {
      minimumOrderQuantity: 3,
      updatedAt: '2026-10-27T00:03:00.000Z',
    }),
  )
  await assertFails(
    updateDoc(doc(database, 'products', 'FULL_PRODUCT'), {
      minimumOrderQuantity: '5',
      updatedAt: '2026-10-27T00:04:00.000Z',
    }),
  )

  const regularUser = testEnvironment.authenticatedContext('UID_A').firestore()
  await assertFails(
    setDoc(doc(regularUser, 'products', 'UNAUTHORIZED_PRODUCT'), product),
  )
  await assertFails(
    updateDoc(doc(regularUser, 'products', 'FULL_PRODUCT'), {
      name: 'Unauthorized product update',
    }),
  )
})

test('authorized admins can add and update a valid HSN code on legacy products', async () => {
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const legacyProduct = doc(database, 'products', 'PRODUCT_1')

  await assertFails(
    setDoc(legacyProduct, { hsnCode: '85371A00', updatedAt: '2026-10-15T00:00:00.000Z' }, { merge: true }),
  )
  await assertSucceeds(
    setDoc(legacyProduct, { hsnCode: '85371000', updatedAt: '2026-10-15T00:00:00.000Z' }, { merge: true }),
  )
  await assertSucceeds(
    setDoc(legacyProduct, { hsnCode: '85423900', updatedAt: '2026-10-15T00:01:00.000Z' }, { merge: true }),
  )
  await assertSucceeds(
    setDoc(legacyProduct, { hsnCode: '', updatedAt: '2026-10-15T00:02:00.000Z' }, { merge: true }),
  )
})

test('authorized admins can set valid MOQ on legacy products', async () => {
  const adminDatabase = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()
  const regularDatabase = testEnvironment.authenticatedContext('UID_A').firestore()
  const legacyProduct = doc(adminDatabase, 'products', 'PRODUCT_1')

  await assertSucceeds(
    setDoc(
      legacyProduct,
      { minimumOrderQuantity: 10, updatedAt: '2026-10-28T00:00:00.000Z' },
      { merge: true },
    ),
  )
  await assertFails(
    setDoc(
      legacyProduct,
      { minimumOrderQuantity: 3, updatedAt: '2026-10-28T00:01:00.000Z' },
      { merge: true },
    ),
  )
  await assertFails(
    setDoc(
      doc(regularDatabase, 'products', 'PRODUCT_1'),
      { minimumOrderQuantity: 20, updatedAt: '2026-10-28T00:02:00.000Z' },
      { merge: true },
    ),
  )
})

test('authorized admins can normalize legacy pricing while adding an HSN code', async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'products', 'LEGACY_PRICING_PRODUCT'), {
      name: 'Legacy pricing product',
      brand: 'Pride',
      description: 'A legacy product with string-formatted INR pricing.',
      categoryId: 'CATEGORY_1',
      category: 'Electronics',
      subcategoryId: 'SUBCATEGORY_1',
      subcategory: 'Accessories',
      originalPrice: '₹50',
      price: '₹50',
      discount: '',
      stock: 5,
      modelNumber: 'MODEL-1',
      specs: ['Power: 10 W'],
    })
  })
  const database = testEnvironment
    .authenticatedContext('UID_ADMIN', { admin: true })
    .firestore()

  await assertSucceeds(
    setDoc(
      doc(database, 'products', 'LEGACY_PRICING_PRODUCT'),
      {
        price: 50,
        pricingModel: 'gst-exclusive-v1',
        priceIncludesTax: false,
        taxRate: 18,
        originalPrice: deleteField(),
        discount: deleteField(),
        hsnCode: '85371000',
        image: 'https://example.com/product.webp',
        images: ['https://example.com/product.webp'],
        imageStoragePaths: [''],
        updatedAt: '2026-10-15T00:00:00.000Z',
      },
      { merge: true },
    ),
  )
})

test('non-admin users cannot add an HSN code to legacy products', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()

  await assertFails(
    setDoc(
      doc(database, 'products', 'PRODUCT_1'),
      { hsnCode: '85371000', updatedAt: '2026-10-15T00:00:00.000Z' },
      { merge: true },
    ),
  )
})

test('payment and backend state collections are inaccessible to customers', async () => {
  const database = testEnvironment.authenticatedContext('UID_A').firestore()
  for (const collectionName of [
    'couponReservations',
    'couponUsages',
    'cashfreeWebhookEvents',
    'cashfreeRefundWebhookEvents',
    '_internalJobs',
    '_authPhoneIndex',
    'invoices',
  ]) {
    await assertFails(getDoc(doc(database, collectionName, 'private-record')))
    await assertFails(
      setDoc(doc(database, collectionName, 'private-record'), { userId: 'UID_A' }),
    )
  }
})
