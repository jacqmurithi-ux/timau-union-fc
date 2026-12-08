# Shop variant inventory design (pre-migration review)

Status: design proposal only. This file is not a migration and makes no database changes.

## Findings from production schema inspection

- `shop_products` has aggregate `stock_quantity`, `size_options`, and `color_options`.
- `shop_order_items` stores `selected_size` and `selected_color`, but no inventory-row identity.
- `shop_stock_movements` is an append-only product-level ledger.
- `shop_products_stock_movement_log` records product stock changes.
- The current order-creation and payment-finalisation functions reserve and deduct by `product_id`, not by size/colour.
- The public catalogue displays `stock_quantity` as shared stock, and the basket cap is shared across every selection.
- The variant-options migration is already present in production migration history and the matching columns/constraints exist. Do not reapply it.

## Proposed data model

Create `public.shop_product_variants` with:
- `id uuid primary key`
- `product_id uuid not null references shop_products(id) on delete restrict`
- `size text null`, `color text null`
- `sku text null` (unique when supplied)
- `stock_quantity integer not null check (stock_quantity >= 0)`
- `is_sellable boolean not null default true`
- `created_at`, `updated_at`
- unique normalized combination per product (use a unique expression/index with explicit sentinels for null size and colour).

Every product must have inventory identity:
- Products with no size/colour options get one default variant (size/color null).
- Products with selectable options get one sellable row for each configured size/colour combination.
- Do not infer how legacy aggregate stock is split across sizes/colours. Create a non-sellable `Legacy unallocated stock` row holding the entire existing quantity, and create the configured sellable combinations at zero. This preserves the exact aggregate and prevents selling an invented allocation.
- Managers must explicitly transfer quantities from the unallocated row into sellable combinations using an audited allocation RPC. A product remains purchasable only for combinations with positive variant stock.

Keep `shop_products.stock_quantity` as a compatibility total, always equal to the sum of its variant quantities. Treat variant rows as the physical inventory source of truth.

## One movement = one ledger row

Extend `shop_stock_movements` with nullable `variant_id` referencing `shop_product_variants(id)`. Keep the existing product-level ledger for history and legacy/default product movements.

All variant changes go through one database routine:
1. Lock the affected variant row.
2. Validate the resulting quantity and active reservations.
3. Update the variant balance.
4. Insert exactly one immutable movement with variant id, before/after, reason, actor, and optional order id.
5. Synchronize the parent aggregate using a transaction-local suppression flag so the old product aggregate trigger does not create a second movement.
6. Clear the suppression flag before returning.

The existing product stock trigger remains responsible for legacy/default product adjustments only. It must explicitly skip aggregate updates caused by the variant synchronization routine. No second independent trigger should also log the same variant change.

## Safe option editing

- Never delete a variant row with order or movement history.
- Removing a size/colour from product options marks its zero-stock variant unavailable/non-sellable; it does not delete historical records.
- A variant with positive stock cannot be retired until a manager allocates/transfers that balance elsewhere with a reason.
- Adding a new combination creates it with zero stock.
- Changing an existing combination's label is a controlled identity-preserving operation only if there is no historical order ambiguity; otherwise retire old row and create a new row.
- Keep order-line size/colour text snapshots immutable so historical receipts remain readable.

## Checkout and concurrency

- Resolve each basket line to a variant id server-side using product id + selected size + selected colour. Never trust a client-supplied price or variant stock.
- Lock product/variant rows in deterministic order to avoid deadlocks.
- Validate each requested variant quantity against physical stock minus unexpired pending reservations for that same variant.
- Store `variant_id`, `selected_size`, and `selected_color` on order lines.
- Reserve by variant; do not decrement physical stock during initialization.
- Payment finalisation locks payment, order, and variant rows. Deduct each variant once and append one sale movement per variant/order line aggregate.
- A repeated webhook returns the already-finalized order state without any further deduction. A late verified payment that cannot be fulfilled remains `payment_review` and does not overdraw inventory.
- Keep Paystack signature verification and server-side transaction verification unchanged.

## Public catalogue

Return product details plus variant availability. Each size/colour selector combination must show its own available count (physical quantity minus active reservations). Disable unavailable combinations and prevent adding them to the basket. Basket quantity limits must be based on the selected variant, not the product total. Products without options use their default variant.

## Required automated tests before approval

1. Migration backfill preserves every existing `shop_products.stock_quantity` exactly, including products with options and non-zero stock.
2. Optioned products' legacy quantities land only in the non-sellable unallocated row; all configured variants start at zero.
3. Default-variant products preserve exact stock and remain purchasable.
4. Every variant adjustment, allocation, sale and reversal-free correction creates exactly one ledger row.
5. Parent aggregate equals sum of variant balances after every operation.
6. Direct writes to variant rows and ledger are denied to anon/authenticated; manager RPC checks active Admin/Chairman role.
7. Removing a zero-stock option retires it without deleting history; removing a stocked option is rejected until allocation.
8. Duplicate basket variant, invalid size/colour, missing selection and non-sellable legacy row are rejected.
9. Concurrent checkouts for the final unit yield at most one reservation.
10. Duplicate Paystack webhook and simultaneous browser verification deduct stock exactly once.
11. Late successful payment after reservation expiry enters manual review if stock is no longer available.
12. Existing orders, payment references, provider payloads and product stock totals remain unchanged by migration.
13. Public catalogue and basket render per-variant availability; browser tests cover all sizes Small, Medium, Large, 2XL, 3XL and multiple colours.

## Release gate

No production migration, stock allocation, merge or deployment until the migration is created through the Supabase CLI workflow, reviewed against a production snapshot, tested on a disposable database with the existing shop integration suite plus the tests above, and the public UI/Edge Function pass end-to-end checks.


## Implementation review — 9 December 2026

The following defects were confirmed by reading the production migration chain and current branch source. This is a code review, not a production write.

### Additional compatibility findings

- The migration `20261208230000_shop_product_personalisation.sql` replaces `shop_create_order` after the size/colour migration and writes `selected_color = null`. A colour selected by the public UI is therefore not reliably retained in the order snapshot.
- That later order function also validates and reserves by `product_id` and `shop_products.stock_quantity`; the earlier size/colour validation did not turn the inventory into per-combination stock.
- `shop_finalize_payment` deducts the product aggregate and relies on the existing aggregate stock trigger. The variant implementation must replace this finalisation path atomically, not layer a second stock deduction on top.
- `js/shop.js` currently loads products with `stock_quantity > 0`, displays “shared stock”, caps quantities against the aggregate, and submits size/colour strings without a variant inventory identifier. The catalogue must instead load sellable variant availability and calculate limits for the selected combination.
- `app/shop-manager.html` has an artwork file input, but `app/shop-manager.js` has no artwork input listener, preview lifecycle, upload, removal, or persistence. The prior artwork database column was explicitly removed by `20261209010000_remove_shop_product_artwork.sql`; artwork should be implemented with a dedicated private storage bucket and metadata table, not by resurrecting that removed column.
- The current manager product-save path directly edits `size_options` and `color_options`. Once variants are physical inventory, option changes must be handled by a server-side reconciliation RPC. A direct product update must not silently add, delete, or reassign inventory.
- The existing aggregate stock trigger and reserved-stock guard are security-definer trigger functions. Variant-to-product aggregate synchronisation needs an explicit transaction-local marker recognised by the movement logger, and the reserved-stock guard must be reconciled with variant-level reservations.

### Confirmed live baseline (read-only inspection)

- Production project: `owvvimydkjsjlrmnzvdi`.
- Two catalogue records exist; both are unpublished.
- The sum of product aggregate stock is two units. Existing test and cap records remain intact.
- No variant inventory table is present in the inspected production schema.
- The migration `20261208204158_shop_product_variants_and_png_uploads` is already recorded as applied. It must not be re-applied.
- No production data or configuration was changed during this review.

### Required implementation sequence

1. Create the inventory schema and safe backfill. For optioned products, all pre-existing units go to one non-sellable unallocated row; each configured combination starts at zero. For products with no options, create one default sellable variant with the full existing quantity.
2. Add a single private stock-mutation primitive. It locks the variant, validates reservations, changes quantity, inserts one immutable ledger row, and synchronises the aggregate with the aggregate logger suppressed for that transaction.
3. Add authenticated invoker wrappers and private definer implementations for allocation, adjustment, option reconciliation, and retirement. Every privileged implementation independently checks `private.shop_can_manage()`; direct table writes stay revoked.
4. Replace order creation and payment finalisation with variant-aware implementations that preserve personalisation fees, size and colour snapshots, server-side price authority, payment verification, late-payment review, and idempotency.
5. Expose only sellable variant availability to public catalogue readers. Update the public shop selectors, basket keys, and quantity caps to use the selected variant.
6. Implement artwork storage separately from public mockup storage: private bucket, per-product metadata, Admin/Chairman upload/list/remove RPC or policy checks, strict PNG validation, size limits, and no public URLs.
7. Add SQL integration tests and concurrent-session tests, then run the existing Paystack contract tests and browser tests. Do not use live Paystack transactions for tests.

### Release status

This branch is preparation only. The local environment does not currently have the Supabase CLI or a PostgreSQL server/client available, and outbound network access is unavailable; therefore the required CLI-generated migration and local PostgreSQL execution cannot be performed in this session. No migration has been applied to production. The implementation must not be represented as complete until the generated migration, database integration tests, Edge Function checks, browser tests, and review all pass.
