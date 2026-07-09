---
name: CJdropshipping gift integration
description: How the "gift ideas" feature on the results page pulls product data from CJdropshipping.
---

The results page shows gift suggestions after waitlist signup, sourced from CJdropshipping.

- Product references are listed via the `CJ_GIFT_PRODUCT_IDS` env var: comma-separated SKUs, each optionally suffixed with `|blurb`. No code change needed to update the list — just edit the env var and restart the API server.
- CJ's `/product/query` endpoint does NOT accept a `productSku` param and returns "Product not found" for SKUs — must use `/product/list` with `productSku`+`pageNum`+`pageSize` params and read `data.list[0]` instead. pid-based `/product/query` still works if you have an actual CJ pid, but SKUs (the human-readable codes like `CJLX177810013MN`) require the list endpoint.
- Auth uses `CJ_DROPSHIPPING_EMAIL` + `CJ_DROPSHIPPING_API_KEY` secrets exchanged for an access token (cached ~14 days in memory).
- Product data fetched per-SKU and cached in-memory for 1 hour to avoid rate limits.
- `GET /api/gifts` returns `{gifts: []}` gracefully (never errors) if credentials are missing or a SKU fetch fails — the frontend section just hides itself when there are no gifts.
- CJ price fields often return a range string like `"6.43 -- 7.35"` (min/max variant pricing), not a single number — display as-is, don't assume a float.

**Why:** SKUs are what's printed on CJ's product pages/catalog and easy for a non-technical user to copy; CJ's internal `pid` is not user-facing, so the list-search-by-sku endpoint is the practical lookup path.

**How to apply:** To update gifts, edit `CJ_GIFT_PRODUCT_IDS` (env var) and restart the `artifacts/api-server` workflow/deployment.
