"""Thin client for the CJdropshipping API used to pull gift product data.

Reads product references from the CJ_GIFT_PRODUCT_IDS env var (a comma-
separated list of CJ product SKUs you can edit yourself, optionally with a
"|blurb" suffix per item) and fetches live product name/image/price from
CJdropshipping so they can be displayed as gift suggestions on the results
page.

Example env var value:
  CJ_GIFT_PRODUCT_IDS=CJLX177810013MN,CJAB123456|A cozy gift for movie nights
"""

import logging
import os
import re
import time

import requests

CJ_EMAIL = os.environ.get("CJ_DROPSHIPPING_EMAIL")
CJ_API_KEY = os.environ.get("CJ_DROPSHIPPING_API_KEY")

# Minimum markup applied on top of CJ's cost price. 300% markup means the
# sale price is at least 4x CJ's cost (cost + 300% of cost). Kept here so
# both the displayed price and the Stripe checkout charge stay in sync.
MARKUP_MULTIPLIER = 4.0


def apply_markup(price):
    """Take CJ's raw price (often a range like '6.43 -- 7.35') and return the
    marked-up sale price as a plain string, e.g. "29.40".

    Uses the higher end of any range as CJ's cost so we never sell below cost,
    then multiplies by MARKUP_MULTIPLIER.
    """
    if price is None:
        return None
    numbers = re.findall(r"\d+\.?\d*", str(price))
    if not numbers:
        return None
    cost = max(float(n) for n in numbers)
    return f"{cost * MARKUP_MULTIPLIER:.2f}"


CJ_BASE_URL = "https://developers.cjdropshipping.com/api2.0/v1"

# Cache the access token in memory; CJ tokens are valid for ~15 days.
_token_cache = {"token": None, "expires_at": 0}

# Cache fetched product data for an hour to avoid hammering the CJ API.
_product_cache: dict = {}
PRODUCT_CACHE_TTL = 60 * 60


def _has_credentials():
    return bool(CJ_EMAIL and CJ_API_KEY)


def _get_access_token():
    now = time.time()
    if _token_cache["token"] and _token_cache["expires_at"] > now:
        return _token_cache["token"]

    if not _has_credentials():
        raise RuntimeError(
            "CJ_DROPSHIPPING_EMAIL and CJ_DROPSHIPPING_API_KEY must be set to fetch gift products."
        )

    resp = requests.post(
        f"{CJ_BASE_URL}/authentication/getAccessToken",
        json={"email": CJ_EMAIL, "password": CJ_API_KEY},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ authentication failed: {payload.get('message')}")

    data = payload.get("data") or {}
    token = data.get("accessToken")
    if not token:
        raise RuntimeError("CJ authentication response missing accessToken")

    # Refresh a little early; CJ tokens are typically valid ~15 days.
    _token_cache["token"] = token
    _token_cache["expires_at"] = now + (60 * 60 * 24 * 14)

    return token


def _normalize_product(sku, raw, blurb=None):
    image = raw.get("productImage") or raw.get("productImageSet") or ""
    if isinstance(image, list):
        image = image[0] if image else ""

    raw_price = raw.get("sellPrice") or raw.get("productSellPrice") or raw.get("price")
    price = apply_markup(raw_price)

    # Prefer the real pid returned by CJ for the product URL; fall back to the sku.
    pid = raw.get("pid") or sku

    return {
        "id": sku,
        "name": raw.get("productNameEn") or raw.get("productName") or "Gift Idea",
        "image": image,
        "price": price,
        "url": f"https://cjdropshipping.com/product/{pid}.html",
        "blurb": blurb,
    }


def _fetch_product(sku):
    """Return CJ's raw product record for a SKU, cached for an hour.

    Only raw records are cached: the markup is applied by _normalize_product,
    so caching its output would mark the price up again on every read.
    """
    cached = _product_cache.get(sku)
    if cached and cached["expires_at"] > time.time():
        return cached["product"]

    token = _get_access_token()
    resp = requests.get(
        f"{CJ_BASE_URL}/product/list",
        params={"productSku": sku, "pageNum": 1, "pageSize": 1},
        headers={"CJ-Access-Token": token},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ product query failed for {sku}: {payload.get('message')}")

    data = payload.get("data") or {}
    items = data.get("list") or []
    if not items:
        raise RuntimeError(f"CJ product query returned no results for {sku}")

    _product_cache[sku] = {"product": items[0], "expires_at": time.time() + PRODUCT_CACHE_TTL}
    return items[0]


def _parse_product_ids():
    """Parse CJ_GIFT_PRODUCT_IDS into a list of (pid, blurb) tuples.

    Format: comma-separated entries, each optionally suffixed with "|blurb":
      CJ_GIFT_PRODUCT_IDS=abc123,def456|A cozy gift for movie nights,ghi789
    """
    raw = os.environ.get("CJ_GIFT_PRODUCT_IDS", "")
    entries = []
    for item in raw.split(","):
        item = item.strip()
        if not item:
            continue
        if "|" in item:
            pid, blurb = item.split("|", 1)
            entries.append((pid.strip(), blurb.strip() or None))
        else:
            entries.append((item, None))
    return entries


def _fetch_variant_id(pid, sku):
    """Look up the CJ variant id (vid) for a given product id + sku.

    CJ's order-creation API needs a vid, not a sku, per line item.
    """
    token = _get_access_token()
    resp = requests.get(
        f"{CJ_BASE_URL}/product/variant/query",
        params={"pid": pid},
        headers={"CJ-Access-Token": token},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ variant query failed for {pid}: {payload.get('message')}")

    variants = payload.get("data") or []
    for variant in variants:
        if variant.get("variantSku") == sku:
            return variant.get("vid")

    # Fall back to the first variant if there's only one and the sku didn't match exactly
    if len(variants) == 1:
        return variants[0].get("vid")

    raise RuntimeError(f"No matching CJ variant found for sku {sku} under product {pid}")


def create_cj_order(order_number, sku, quantity, shipping):
    """Place a real fulfillment order with CJdropshipping for a paid gift.

    `shipping` is a dict with: name, address1, address2, city, province,
    zip, country_code, phone, email.
    """
    if not _has_credentials():
        raise RuntimeError("CJ_DROPSHIPPING_EMAIL/CJ_DROPSHIPPING_API_KEY must be set to place orders.")

    raw = _fetch_product(sku)
    pid = raw.get("pid") or sku
    vid = raw.get("vid") or _fetch_variant_id(pid, sku)

    token = _get_access_token()
    body = {
        "orderNumber": order_number,
        "shippingCustomerName": shipping.get("name"),
        "shippingCountryCode": shipping.get("country_code"),
        "shippingProvince": shipping.get("province") or shipping.get("city"),
        "shippingCity": shipping.get("city"),
        "shippingAddress": shipping.get("address1"),
        "shippingAddress2": shipping.get("address2") or "",
        "shippingZip": shipping.get("zip"),
        "shippingPhone": shipping.get("phone") or "",
        "email": shipping.get("email") or "",
        "fromCountryCode": "CN",
        "products": [{"vid": vid, "quantity": quantity}],
    }

    resp = requests.post(
        f"{CJ_BASE_URL}/shopping/order/createOrderV2",
        json=body,
        headers={"CJ-Access-Token": token, "Content-Type": "application/json"},
        timeout=20,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ order creation failed for {order_number}: {payload.get('message')}")

    data = payload.get("data") or {}
    return {
        "cjOrderId": data.get("orderId") or data.get("orderNum"),
        "raw": data,
    }


def get_gift_products():
    """Load configured product references and fetch live data for each."""
    entries = _parse_product_ids()
    if not entries:
        return []

    if not _has_credentials():
        logging.warning(
            "CJ_DROPSHIPPING_EMAIL/CJ_DROPSHIPPING_API_KEY not set; skipping gift product lookup."
        )
        return []

    gifts = []
    for pid, blurb in entries:
        try:
            raw = _fetch_product(pid)
            gifts.append(_normalize_product(pid, raw, blurb))
        except Exception as exc:
            logging.error(f"Failed to fetch CJ product {pid}: {exc}")

    return gifts
