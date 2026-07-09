"""Thin client for the CJdropshipping API used to pull gift product data.

Reads product references from gifts_config.json (a simple list of CJ product
IDs you can edit yourself) and fetches live product name/image/price from
CJdropshipping so they can be displayed as gift suggestions on the results
page.
"""

import json
import logging
import os
import time

import requests

CJ_EMAIL = os.environ.get("CJ_DROPSHIPPING_EMAIL")
CJ_API_KEY = os.environ.get("CJ_DROPSHIPPING_API_KEY")

CJ_BASE_URL = "https://developers.cjdropshipping.com/api2.0/v1"
CONFIG_PATH = os.path.join(os.path.dirname(__file__), "gifts_config.json")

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


def _normalize_product(pid, raw, blurb=None):
    image = raw.get("productImage") or raw.get("productImageSet") or ""
    if isinstance(image, list):
        image = image[0] if image else ""

    price = raw.get("sellPrice") or raw.get("productSellPrice") or raw.get("price")

    return {
        "id": pid,
        "name": raw.get("productNameEn") or raw.get("productName") or "Gift Idea",
        "image": image,
        "price": price,
        "url": f"https://cjdropshipping.com/product/{pid}.html",
        "blurb": blurb,
    }


def _fetch_product(pid):
    cached = _product_cache.get(pid)
    if cached and cached["expires_at"] > time.time():
        return cached["product"]

    token = _get_access_token()
    resp = requests.get(
        f"{CJ_BASE_URL}/product/query",
        params={"pid": pid},
        headers={"CJ-Access-Token": token},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ product query failed for {pid}: {payload.get('message')}")

    data = payload.get("data") or {}
    return data


def get_gift_products():
    """Load configured product references and fetch live data for each."""
    if not os.path.isfile(CONFIG_PATH):
        return []

    with open(CONFIG_PATH) as f:
        entries = json.load(f)

    if not _has_credentials():
        logging.warning(
            "CJ_DROPSHIPPING_EMAIL/CJ_DROPSHIPPING_API_KEY not set; skipping gift product lookup."
        )
        return []

    gifts = []
    for entry in entries:
        pid = (entry.get("pid") or "").strip()
        if not pid or pid == "REPLACE_WITH_CJ_PRODUCT_ID":
            continue
        try:
            raw = _fetch_product(pid)
            product = _normalize_product(pid, raw, entry.get("blurb"))
            _product_cache[pid] = {"product": product, "expires_at": time.time() + PRODUCT_CACHE_TTL}
            gifts.append(product)
        except Exception as exc:
            logging.error(f"Failed to fetch CJ product {pid}: {exc}")

    return gifts
