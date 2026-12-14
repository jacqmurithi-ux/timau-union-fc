# KREATIVE POD development manifest

- Repository: `jacqmurithi-ux/timau-union-fc`
- Branch: `feat/kreative-pod-marketplace`
- Draft pull request: #161
- Production target: `owvvimydkjsjlrmnzvdi`

## Exact migration checksums

| Migration | SHA-256 | Bytes |
|---|---|---:|
| `20261215090000_kreative_pod_marketplace_foundation.sql` | `9b1f3b1ad6b60377a0db2ba5be38ec0457ecc4b33886e690606db7701374e433` | 13127 |
| `20261215110000_kreative_pod_creator_sales_ledger.sql` | `0cc7c9df6f27a0ed0abd73175ac5b4a7251d220667db5ef0aee597afaf545237` | 7981 |

Checksums are SHA-256 over the exact retrieved file contents (ASCII/UTF-8). Recompute after any edit.

## Release evidence

- Development branch commits: recorded in Git history.
- Static GitHub Actions check: PASSED (run #18 on checkout/referral test commit; run #11 on creator earnings migration commit).
- Disposable PostgreSQL integration: NOT RUN.
- RLS role matrix: NOT RUN.
- Paystack test-mode checkout and webhook replay: NOT RUN.
- Variant stock regression tests: NOT RUN.
- Browser E2E and rollback rehearsal: NOT RUN.
- Production migrations: NOT RUN.
- Production deployment: NOT RUN.

## Status

DEVELOPMENT ONLY — NOT A PRODUCTION RELEASE MANIFEST. PR #161 must remain draft until all tests and outstanding creator operations are complete. Neither migration is approved for production execution.
