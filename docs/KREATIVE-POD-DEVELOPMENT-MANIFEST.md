# KREATIVE POD development manifest

- Repository: `jacqmurithi-ux/timau-union-fc`
- Branch: `feat/kreative-pod-marketplace`
- Draft pull request: #161
- Production target: `owvvimydkjsjlrmnzvdi`

## Exact development migration checksums

Calculated by `sha256sum` in GitHub Actions PostgreSQL integration run #311 against the exact checked-out UTF-8 migration files. All contents are ASCII, so byte lengths equal file character lengths.

| Migration | SHA-256 | Bytes |
|---|---|---:|
| `20261215090000_kreative_pod_marketplace_foundation.sql` | `d7c0131c3459f46d75de19abb4ce47730b7e5c17a3cd352b157cfc681dd73b55` | 13127 |
| `20261215110000_kreative_pod_creator_sales_ledger.sql` | `d62415ca75912b1286e378930315a811b3ba46be88ddaf3be68a799ef9c43e62` | 7991 |
| `20261215130000_kreative_pod_payout_reconciliation.sql` | `9669a6b078b63a46f8d400a38cfcc7b30398e208e125f9d8b476fa9a0e38b57d` | 9916 |
| `20261215140000_kreative_pod_creator_media_access.sql` | `2411622dec37d5131505ce0298b547e778357f47049f98d381d6ae1cc9744361` | 1312 |
| `20261215150000_kreative_pod_creator_product_guard.sql` | `c289d9acfe9f1a4c4d1cdd931e8ca6489ffcf2f4b4e86e197d9ae88bc41109af` | 1615 |
| `20261215170000_shop_variant_inventory_checkout.sql` | `046cad5fabcad6b6a3c2b784253ef6051a961111347e9806349cd68741eccee8` | 18044 |
| `20261215180000_kreative_pod_payout_paid_allocation_fix.sql` | `8c51a1e0e58a82f02345bcc7d78d51d13558196750b4d76e2d74eed4b16c53be` | 2277 |
| `20261215190000_kreative_pod_creator_admin_approval_policy.sql` | `546f88df20897b48550d02c0aa9899fb90d6e0f6caef24a3ac8f8fa879c95394` | 701 |

## Release evidence

- Creator directory, storefront, Creator Studio, product/media workflows and payout admin UI: committed to development branch.
- Static safety test and GitHub Actions workflow: committed; latest branch-head run not verified.
- PostgreSQL integration for variant inventory, reservation-aware checkout, verified-payment deductions and existing aggregate-stock concurrency: PASSED in GitHub Actions run #293.
- Latest CI update adds all five creator migrations plus the payout-settlement correction to the PostgreSQL migration sequence; expanded run #295 is pending at time of this manifest update.
- Creator SQL migrations have not yet completed an end-to-end RLS/earnings/payout integration test.
- Supabase disposable-branch SQL/advisor validation: NOT RUN; only the production main branch currently exists.
- RLS role matrix for creator and payout workflows: NOT RUN.
- Manager variant allocation UI is committed; full browser workflow verification remains outstanding.
- Paystack test-mode success/failure/expiry/late-payment/replay: NOT RUN.
- Payout concurrency and partial-settlement reconciliation integration tests: NOT RUN.
- A payout ledger correction now prevents earnings being labelled paid based on approved-but-unsettled payout allocations.
- Browser E2E and rollback rehearsal: NOT RUN.
- Production migrations: NOT RUN.
- Production deployment: NOT RUN.

## Status

DEVELOPMENT ONLY — NOT A PRODUCTION RELEASE MANIFEST. PR #161 remains draft. Do not execute these migrations in production or retire the existing shop until Paystack end-to-end, browser, disposable-Supabase and rollback evidence is complete, and the founding Auth account plus creator share rate are confirmed.
