"""Stripe Checkout helper for the paid gift-purchase flow.

Uses dynamic `price_data` (not pre-created Stripe Products) because gift
prices come live from CJdropshipping and change per-SKU/per-session, not
from a fixed catalog.
"""

import json
import logging
import os
import re

import stripe

STRIPE_SECRET_KEY = os.environ.get("STRIPE_SECRET_KEY")
STRIPE_WEBHOOK_SECRET = os.environ.get("STRIPE_WEBHOOK_SECRET")

if STRIPE_SECRET_KEY:
    stripe.api_key = STRIPE_SECRET_KEY
else:
    logging.warning("STRIPE_SECRET_KEY not set — gift checkout will be unavailable.")

# Countries CJdropshipping can reasonably ship gifts to. Adjust as needed.
SHIPPING_COUNTRIES = ["US", "CA", "GB", "AU", "NZ", "IE"]


def has_credentials():
    return bool(STRIPE_SECRET_KEY)


def parse_price_to_cents(price):
    """Convert a gift's already-marked-up display price (a plain decimal
    string like "29.40", produced by cj_dropshipping.apply_markup) to cents.

    Also tolerates a raw range string like '6.43 -- 7.35' by taking the
    higher end, in case a caller passes an unmarked-up price by mistake.
    """
    if price is None:
        return None
    numbers = re.findall(r"\d+\.?\d*", str(price))
    if not numbers:
        return None
    highest = max(float(n) for n in numbers)
    return int(round(highest * 100))


def delivery_params(country_code, delivery_cents):
    """Delivery is quoted for one country, so only that country can be entered."""
    return {
        "shipping_address_collection": {"allowed_countries": [country_code]},
        "shipping_options": [
            {
                "shipping_rate_data": {
                    "type": "fixed_amount",
                    "display_name": "Delivery",
                    "fixed_amount": {"amount": delivery_cents, "currency": "usd"},
                }
            }
        ],
    }


def create_checkout_session(
    *, gift, quantity, session_id, success_url, cancel_url, country_code, delivery_cents
):
    unit_amount = parse_price_to_cents(gift.get("price"))
    if not unit_amount or unit_amount <= 0:
        raise ValueError(f"Could not determine a valid price for gift {gift.get('id')}")

    checkout_session = stripe.checkout.Session.create(
        mode="payment",
        payment_method_types=["card"],
        line_items=[
            {
                "price_data": {
                    "currency": "usd",
                    "unit_amount": unit_amount,
                    "product_data": {
                        "name": gift.get("name") or "Gift",
                        "images": [gift["image"]] if gift.get("image") else [],
                    },
                },
                "quantity": quantity,
            }
        ],
        **delivery_params(country_code, delivery_cents),
        phone_number_collection={"enabled": True},
        success_url=success_url,
        cancel_url=cancel_url,
        metadata={
            "session_id": session_id,
            "sku": gift.get("id"),
            "quantity": str(quantity),
        },
    )
    return checkout_session


def construct_webhook_event(payload, sig_header):
    if not STRIPE_WEBHOOK_SECRET:
        raise RuntimeError("STRIPE_WEBHOOK_SECRET not set — cannot verify webhook signatures.")
    stripe.Webhook.construct_event(payload, sig_header, STRIPE_WEBHOOK_SECRET)
    # Return plain dicts: newer stripe-python objects don't support .get().
    return json.loads(payload)


def extract_shipping(checkout_session):
    """Pull shipping + contact details off a completed Checkout Session."""
    # API versions from 2025-03-31 nest this under collected_information.
    shipping_details = (
        (checkout_session.get("collected_information") or {}).get("shipping_details")
        or checkout_session.get("shipping_details")
        or checkout_session.get("customer_details")
        or {}
    )
    address = shipping_details.get("address") or {}
    customer_details = checkout_session.get("customer_details") or {}

    return {
        "name": shipping_details.get("name") or customer_details.get("name"),
        "address1": address.get("line1"),
        "address2": address.get("line2") or "",
        "city": address.get("city"),
        "province": address.get("state"),
        "zip": address.get("postal_code"),
        "country_code": address.get("country"),
        "phone": checkout_session.get("customer_details", {}).get("phone"),
        "email": customer_details.get("email"),
    }
