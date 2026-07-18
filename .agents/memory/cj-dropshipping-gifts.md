---
name: CJdropshipping gift integration
description: How the "gift ideas" feature on the results page pulls product data from CJdropshipping, and how paid checkout + fulfillment works.
---

The results page shows gift suggestions after waitlist signup, sourced from CJdropshipping. Couples can also buy a gift directly — Stripe collects payment, then CJdropshipping fulfills the order.

## Product listing
- Product references are listed via the `CJ_GIFT_PRODUCT_IDS` env var: comma-separated SKUs, each optionally suffixed with `|blurb`. No code change needed to update the list — just edit the env var and restart the API server.
- CJ's `/product/query` endpoint does NOT accept a `productSku` param and returns "Product not found" for SKUs — must use `/product/list` with `productSku`+`pageNum`+`pageSize` params and read `data.list[0]` instead. pid-based `/product/query` still works if you have an actual CJ pid, but SKUs (the human-readable codes like `CJLX177810013MN`) require the list endpoint.
- Auth uses `CJ_DROPSHIPPING_EMAIL` + `CJ_DROPSHIPPING_API_KEY` secrets exchanged for an access token (cached ~14 days in memory).
- Product data fetched per-SKU and cached in-memory for 1 hour to avoid rate limits.
- `GET /api/gifts` returns `{gifts: []}` gracefully (never errors) if credentials are missing or a SKU fetch fails — the frontend section just hides itself when there are no gifts.
- CJ price fields often return a range string like `"6.43 -- 7.35"` (min/max variant pricing), not a single number — display as-is, don't assume a float.

## Paid checkout + fulfillment (couple pays, we fulfill via CJ)
- Stripe Checkout uses dynamic `price_data` (not pre-created Stripe Products/Prices) because the catalog is sourced live from CJ, not a fixed Stripe catalog — this is a deliberate exception to the usual "never use price_data" Stripe guidance, which applies to fixed subscription/catalog products.
- When charging, parse CJ's price-range string and charge the **higher** end of the range, so the sale price never falls below CJ's cost.
- CJ's order-creation API (`/shopping/order/createOrderV2`) needs a variant id (`vid`), not a SKU — look it up via `/product/variant/query?pid=...` matching `variantSku`, falling back to the single variant if there's only one.
- Shipping address is collected directly in Stripe Checkout (`shipping_address_collection`), not on our own form — avoids building/validating a custom address form.
- Order lifecycle lives in our own `orders` table (session_id, sku, stripe_checkout_session_id, status, shipping, cj_order_id) since this state isn't tracked by Stripe. Status flow: `pending` → `paid` (Stripe webhook `checkout.session.completed`) → `fulfilled` or `fulfillment_failed` (after calling CJ's order API).
- Frontend polls `GET /api/orders?checkoutSessionId=...` after redirect back from Stripe to show live fulfillment status, since CJ order placement happens asynchronously in the webhook handler, not the redirect itself.
- This is a Python/Flask backend, so the Node-only `stripe-replit-sync` package doesn't apply — use the official `stripe` Python SDK directly, with a hand-rolled webhook route and `orders` table instead of the sync-package's managed schema.

**Why:** SKUs are what's printed on CJ's product pages/catalog and easy for a non-technical user to copy; CJ's internal `pid` is not user-facing, so the list-search-by-sku endpoint is the practical lookup path. Dynamic pricing + Python backend rule out the standard Stripe-catalog / stripe-replit-sync patterns.

**How to apply:** To update gifts, edit `CJ_GIFT_PRODUCT_IDS` (env var) and restart the `artifacts/api-server` workflow/deployment. To debug a stuck order, check the `orders` table's `status`/`cj_error` columns.
