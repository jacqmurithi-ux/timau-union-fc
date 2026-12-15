# KREATIVE POD development manifest

- Repository: `jacqmurithi-ux/timau-union-fc`
- Branch: `feat/kreative-pod-marketplace`
- Draft pull request: #161
- Production target: `owvvimydkjsjlrmnzvdi`

## Exact development migration checksums

- The new variant migration is committed, but its SHA-256 entry is pending independent checksum calculation; do not treat this manifest as a release checksum set.

SHA-256 is calculated over exact retrieved UTF-8 file contents. All current SQL migration contents are ASCII; byte lengths below match their file lengths. Recompute after every edit.

| Migration | SHA-256 | Bytes |
|---|---|---:|
| `20261215090000_kreative_pod_marketplace_foundation.sql` | `9b1f3b1ad6b60377a0db2ba5be38ec0457ecc4b33886e690606db7701374e433` | 13127 |
| `20261215110000_kreative_pod_creator_sales_ledger.sql` | `e78a2c0d1fa6eb04d67b381a77da4e4ed4ffca942baabe49865241d0cb2c6ec8` | 7985 |
| `20261215130000_kreative_pod_payout_reconciliation.sql` | `24ce2b4f8814b271907337c5e2f1c0d75c4ed9928ca80e87c81be85334346a7c` | 9916 |
| `20261215140000_kreative_pod_creator_media_access.sql` | `19fffc3979b73bf8205fd6d22e362b3b9780370d720de482c8f303a23689849f` | 1312 |
| `20261215150000_kreative_pod_creator_product_guard.sql` | `43b79c133a530793ea93c2a07e4f41c782838a3c737d3f444cd6da1ba461d818` | 1615 |

## Release evidence

- Creator directory, storefront, Creator Studio, product/media workflows and payout admin UI: committed to development branch.
- Static safety test and GitHub Actions workflow: committed; latest branch-head run not verified.
- Disposable PostgreSQL integration: NOT RUN.
- SQL execution and Supabase advisors for these migrations: NOT RUN.
- RLS role matrix: NOT RUN.
- Variant-level inventory schema, reservation-aware checkout, verified-payment deductions and storefront selection: implemented on the development branch; manager allocation UI and PostgreSQL integration remain outstanding.
- Paystack test-mode success/failure/expiry/late-payment/replay: NOT RUN.
- Payout concurrency and reconciliation integration tests: NOT RUN.
- Browser E2E and rollback rehearsal: NOT RUN.
- Production migrations: NOT RUN.
- Production deployment: NOT RUN.

## Status

DEVELOPMENT ONLY — NOT A PRODUCTION RELEASE MANIFEST. PR #161 remains draft. Do not execute these migrations in production or retire the existing shop until variant inventory and all integration/rollback evidence are complete.
