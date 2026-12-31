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

CJ_API_KEY = os.environ.get("CJ_DROPSHIPPING_API_KEY")
# Off by default: orders are created unpaid, to be paid in the CJ dashboard.
# "true" pays each order from the CJ balance as it is placed.
CJ_AUTO_PAY = os.environ.get("CJ_AUTO_PAY", "").strip().lower() == "true"
# "true" marks orders as CJ sandbox (test) orders.
CJ_SANDBOX = os.environ.get("CJ_SANDBOX", "").strip().lower() == "true"

# CJ allows one request per second.
MIN_REQUEST_INTERVAL = 1.1
_last_request_at = 0.0

COUNTRY_NAMES = {
    "US": "United States",
    "CA": "Canada",
    "GB": "United Kingdom",
    "AU": "Australia",
    "NZ": "New Zealand",
    "IE": "Ireland",
}
INSUFFICIENT_BALANCE = 1604000

# 100% markup: shoppers pay twice what CJ charges us, for the item and for
# delivery. Kept here so the displayed price and the Stripe charge stay in sync.
MARKUP_MULTIPLIER = 2.0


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
    return bool(CJ_API_KEY)


def _throttle():
    global _last_request_at
    wait = _last_request_at + MIN_REQUEST_INTERVAL - time.monotonic()
    if wait > 0:
        time.sleep(wait)
    _last_request_at = time.monotonic()


def _get_access_token():
    now = time.time()
    if _token_cache["token"] and _token_cache["expires_at"] > now:
        return _token_cache["token"]

    if not _has_credentials():
        raise RuntimeError(
            "CJ_DROPSHIPPING_API_KEY must be set to fetch gift products."
        )

    _throttle()
    resp = requests.post(
        f"{CJ_BASE_URL}/authentication/getAccessToken",
        json={"apiKey": CJ_API_KEY},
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

    # unitCost is the exact price of the variant we order, when CJ lists a range.
    raw_price = (
        raw.get("unitCost")
        or raw.get("sellPrice")
        or raw.get("productSellPrice")
        or raw.get("price")
    )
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
    _throttle()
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

    product = items[0]
    if len(set(re.findall(r"\d+\.?\d*", str(product.get("sellPrice") or "")))) > 1:
        try:
            variant = _fetch_variant(product.get("pid") or sku, sku)
            product["vid"] = variant.get("vid")
            product["unitCost"] = variant.get("variantSellPrice")
        except Exception as exc:
            # Falls back to the top of the range, so never priced below cost.
            logging.warning(f"No exact variant price for {sku}: {exc}")

    _product_cache[sku] = {"product": product, "expires_at": time.time() + PRODUCT_CACHE_TTL}
    return product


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


def _fetch_variant(pid, sku):
    """Look up the CJ variant for a given product id + sku."""
    token = _get_access_token()
    _throttle()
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
            return variant

    # Fall back to the first variant if there's only one and the sku didn't match exactly
    if len(variants) == 1:
        return variants[0]

    raise RuntimeError(f"No matching CJ variant found for sku {sku} under product {pid}")


def _resolve_vid(sku):
    """CJ's order and freight APIs need a variant id (vid), not a sku."""
    raw = _fetch_product(sku)
    return raw.get("vid") or _fetch_variant(raw.get("pid") or sku, sku).get("vid")


def _cheapest_logistic(vid, quantity, country_code):
    """CJ's cheapest shipping option from China to this country."""
    token = _get_access_token()
    _throttle()
    resp = requests.post(
        f"{CJ_BASE_URL}/logistic/freightCalculate",
        json={
            "startCountryCode": "CN",
            "endCountryCode": country_code,
            "products": [{"vid": vid, "quantity": quantity}],
        },
        headers={"CJ-Access-Token": token, "Content-Type": "application/json"},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()

    if not payload.get("result"):
        raise RuntimeError(f"CJ freight query failed: {payload.get('message')}")

    options = [o for o in payload.get("data") or [] if o.get("logisticPrice") is not None]
    if not options:
        raise RuntimeError(f"CJ has no shipping method to {country_code} for this item")
    return min(options, key=lambda o: float(o["logisticPrice"]))


def delivery_charge_cents(items, country_code):
    """What to charge the shopper for delivery: CJ's quote, marked up.

    `items` is a list of (sku, quantity). Each is quoted separately because
    each becomes its own CJ order.
    """
    cost = 0.0
    for sku, quantity in items:
        option = _cheapest_logistic(_resolve_vid(sku), quantity, country_code)
        with_fees = sum(
            float(option.get(key) or 0)
            for key in ("logisticPrice", "taxesFee", "clearanceOperationFee")
        )
        cost += max(with_fees, float(option.get("totalPostageFee") or 0))
    return int(round(cost * MARKUP_MULTIPLIER * 100))


def create_cj_order(order_number, sku, quantity, shipping):
    """Create a fulfillment order with CJdropshipping for a paid gift.

    Returns {"cjOrderId", "paid", "raw"}. "paid" is False when the order still
    needs paying in CJ (auto-pay off, or not enough balance).

    `shipping` is a dict with: name, address1, address2, city, province,
    zip, country_code, phone, email.
    """
    if not _has_credentials():
        raise RuntimeError("CJ_DROPSHIPPING_API_KEY must be set to place orders.")

    vid = _resolve_vid(sku)

    country_code = shipping.get("country_code")
    logistic_name = _cheapest_logistic(vid, quantity, country_code)["logisticName"]

    token = _get_access_token()
    body = {
        "orderNumber": order_number,
        "logisticName": logistic_name,
        "shippingCountry": COUNTRY_NAMES.get(country_code, country_code),
        "payType": 2 if CJ_AUTO_PAY else 3,
        "isSandbox": 1 if CJ_SANDBOX else 0,
        "shippingCustomerName": shipping.get("name"),
        "shippingCountryCode": country_code,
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

    _throttle()
    resp = requests.post(
        f"{CJ_BASE_URL}/shopping/order/createOrderV2",
        json=body,
        headers={"CJ-Access-Token": token, "Content-Type": "application/json"},
        timeout=20,
    )
    resp.raise_for_status()
    payload = resp.json()

    data = payload.get("data") or {}
    cj_order_id = data.get("orderId") or data.get("orderNum")
    short_of_balance = payload.get("code") == INSUFFICIENT_BALANCE and cj_order_id

    if not payload.get("result") and not short_of_balance:
        raise RuntimeError(f"CJ order creation failed for {order_number}: {payload.get('message')}")

    if data.get("logisticsMiss"):
        logging.warning("CJ order %s has no shipping method; set one in CJ.", order_number)

    return {
        "cjOrderId": cj_order_id,
        "paid": CJ_AUTO_PAY and not short_of_balance and not data.get("logisticsMiss"),
        "raw": data,
    }


def get_gift_products():
    """Load configured product references and fetch live data for each."""
    entries = _parse_product_ids()
    if not entries:
        return []

    if not _has_credentials():
        logging.warning(
            "CJ_DROPSHIPPING_API_KEY not set; skipping gift product lookup."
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
