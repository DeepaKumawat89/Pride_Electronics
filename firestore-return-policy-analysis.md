# Firestore return-policy analysis

## Target database

- Project: `ecommerce-78081`
- Database: `(default)`
- Edition/mode: Standard / Firestore Native
- Region: `asia-south1`

## Data paths and access

- `products/{productId}` is publicly read for the storefront and written only by an authenticated admin custom claim.
- New and edited catalog products store `returnPolicy` as one selected type (`return`, `replacement`, or `non-returnable`) by default. A product with saved custom text stores `{ type, conditions, useCustomConditions }`; the text is active only when that explicit flag is `true`.
- Central eligibility periods and conditions are stored in `settings/storefront.returnPolicyDefaults`; the storefront subscribes to this document so policy edits update every assigned product without rewriting product records.
- Existing product policy maps remain readable and editable without migration. Because older maps have no explicit `useCustomConditions: true`, their saved text is retained but ignored by catalog display and future checkout until an administrator enables it.
- `orders/{orderId}` is owner/admin readable. Order creation is performed by trusted Cloud Functions, which copy the product policy into each authoritative quoted/order item.
- Order reservation state, coupon reservations, and invoice records remain backend-only. The policy snapshot travels inside the existing authoritative quote; it does not affect price, tax, stock, or payment validation.

## Queries

- Products use a collection snapshot listener without filters, sorting, or limits; sorting is performed client-side.
- Orders retain their existing owner/admin access paths and queries. This change adds no query or index.

## Validation and compatibility

- Allowed configured policy types: `return`, `replacement`, `non-returnable`.
- Central return/replacement periods are integer values from 1 through 365 days.
- The central non-returnable policy uses a zero-day period.
- Central and product-specific conditions are required and limited to 2,000 characters. New custom maps cannot store periods or customer-rights text; legacy maps retain those bounded fields for compatibility. Future checkout snapshots use central conditions unless the explicit custom flag is enabled, and always use the central period and fixed consumer-rights notice.
- Legacy products without a configured policy snapshot resolve as `unspecified` for new orders; historical orders are never rewritten.

## Product-document migration

- No bulk Firestore migration is required. A missing `useCustomConditions` field is intentionally interpreted as `false`, so existing policy maps immediately use the central conditions while retaining their saved text.
- Existing enum-only products continue to work unchanged.
- When an administrator next saves a product that has retained custom text, the application writes the explicit Boolean flag. Products without retained custom text continue to store only the selected policy type.
- Existing order items are not read through this catalog-defaulting path; their embedded policy snapshots remain authoritative and unchanged.

## Security review / attack checks

- Public catalog users cannot write policy fields because product writes require the admin custom claim.
- Non-admin create/update/delete attempts remain denied.
- Invalid product policy enum values are rejected. Custom maps allow the policy type, bounded conditions and an optional compatibility-safe Boolean activation flag; legacy maps continue to enforce bounded periods, required conditions, bounded customer-rights text, and exact nested keys.
- Central settings remain admin-writable and publicly readable through `settings/storefront`. Rules require all three policy definitions, bounded conditions, and valid periods while continuing to accept the prior string-only definition shape during transition.
- Update validation calls the same product validator used for creates; narrow legacy operational updates cannot add or change the policy field.
- Policy snapshots in orders cannot be written by customers because order creation remains trusted-backend-only.
- No new ownership, role, counter, timestamp, path, or query authorization surface is introduced.
