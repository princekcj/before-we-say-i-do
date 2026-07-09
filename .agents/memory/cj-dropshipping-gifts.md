---
name: CJdropshipping gift integration
description: How the "gift ideas" feature on the results page pulls product data from CJdropshipping.
---

The results page shows gift suggestions after waitlist signup, sourced from CJdropshipping.

- Product references are curated manually in `artifacts/api-server/gifts_config.json` (list of `{pid, blurb}`). This is the intended way to "add reference to items" — edit the pid list, no code change needed.
- Auth uses `CJ_DROPSHIPPING_EMAIL` + `CJ_DROPSHIPPING_API_KEY` secrets exchanged for an access token (cached ~14 days in memory).
- Product data fetched per-pid and cached in-memory for 1 hour to avoid rate limits.
- `GET /api/gifts` returns `{gifts: []}` gracefully (never errors) if credentials are missing or a pid fetch fails — the frontend section just hides itself when there are no gifts.

**Why:** Keeping the product list config-driven (a small JSON file) rather than a DB table/admin UI was the fastest way to satisfy "let me add reference to items myself" without building admin tooling.

**How to apply:** When adding real gift products, replace the placeholder `REPLACE_WITH_CJ_PRODUCT_ID` entries in `gifts_config.json` with real CJdropshipping product IDs (pids) and restart the API server.
