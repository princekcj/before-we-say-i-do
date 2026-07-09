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
import time

import requests

CJ_EMAIL = os.environ.get("CJ_DROPSHIPPING_EMAIL")
CJ_API_KEY = os.environ.get("CJ_DROPSHIPPING_API_KEY")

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

    price = raw.get("sellPrice") or raw.get("productSellPrice") or raw.get("price")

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
            product = _normalize_product(pid, raw, blurb)
            _product_cache[pid] = {"product": product, "expires_at": time.time() + PRODUCT_CACHE_TTL}
            gifts.append(product)
        except Exception as exc:
            logging.error(f"Failed to fetch CJ product {pid}: {exc}")

    return gifts
