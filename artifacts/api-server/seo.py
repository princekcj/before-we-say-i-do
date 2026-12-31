"""HTML, robots.txt and sitemap for search engines and AI crawlers."""

import json
import os
import re
from html import escape
from urllib.parse import quote

SITE_NAME = "Before We Say I Do"
HEAD_BLOCK = re.compile(r"<!--seo:start-->.*?<!--seo:end-->", re.S)
ROOT_BLOCK = re.compile(r"<!--root:start-->.*?<!--root:end-->", re.S)
# Used when the frontend hasn't been built (local development).
BARE_PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<!--seo:start--><!--seo:end-->
</head>
<body><div id="root"><!--root:start--><!--root:end--></div></body>
</html>"""


def site_url(request):
    """Public address of the site. Set SITE_URL once you have your own domain."""
    url = os.environ.get("SITE_URL") or os.environ.get("VERCEL_PROJECT_PRODUCTION_URL")
    url = url or request.host_url
    if "://" not in url:
        url = f"https://{url}"
    return url.rstrip("/")


def _product_url(base, sku):
    return f"{base}/store/products/{quote(sku, safe='')}"


def _price(gift):
    try:
        return f"{float(gift.get('price')):.2f}"
    except (TypeError, ValueError):
        return None


def _json_ld(data):
    # "<" is escaped so supplier text can't close the script tag.
    body = json.dumps(data).replace("<", "\\u003c")
    return f'<script type="application/ld+json">{body}</script>'


def _product_head(base, sku, gift, description, indexable):
    name = gift["name"] if gift else "Gift not available"
    url = _product_url(base, sku)
    image = gift.get("image") or "" if gift else ""
    price = _price(gift) if gift else None
    tags = [
        f"<title>{escape(name)} | {SITE_NAME}</title>",
        f'<meta name="description" content="{escape(description)}" />',
        f'<link rel="canonical" href="{escape(url)}" />',
        '<meta property="og:type" content="product" />',
        f'<meta property="og:site_name" content="{SITE_NAME}" />',
        f'<meta property="og:title" content="{escape(name)}" />',
        f'<meta property="og:description" content="{escape(description)}" />',
        f'<meta property="og:url" content="{escape(url)}" />',
        f'<meta property="og:image" content="{escape(image)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
    ]
    if not indexable:
        tags.append('<meta name="robots" content="noindex" />')
    if price:
        tags += [
            f'<meta property="product:price:amount" content="{price}" />',
            '<meta property="product:price:currency" content="USD" />',
            _json_ld({
                "@context": "https://schema.org",
                "@type": "Product",
                "name": name,
                "sku": sku,
                "image": [image],
                "description": description,
                "url": url,
                "offers": {
                    "@type": "Offer",
                    "url": url,
                    "priceCurrency": "USD",
                    "price": price,
                    "availability": "https://schema.org/InStock",
                    "seller": {"@type": "Organization", "name": SITE_NAME},
                },
            }),
            _json_ld({
                "@context": "https://schema.org",
                "@type": "BreadcrumbList",
                "itemListElement": [
                    {"@type": "ListItem", "position": i, "name": label, "item": link}
                    for i, (label, link) in enumerate(
                        [("Home", f"{base}/"), ("Gift Shop", f"{base}/store"), (name, url)], 1
                    )
                ],
            }),
        ]
    return "\n".join(tags)


def _product_body(gift, description):
    if not gift:
        return '<main><h1>Gift not available</h1><p><a href="/store">Gift Shop</a></p></main>'
    price = _price(gift)
    parts = [
        '<main style="max-width:640px;margin:2rem auto;padding:1rem">',
        '<nav><a href="/">Home</a> / <a href="/store">Gift Shop</a></nav>',
        f"<h1>{escape(gift['name'])}</h1>",
    ]
    if gift.get("image"):
        parts.append(
            f'<img src="{escape(gift["image"])}" alt="{escape(gift["name"])}" style="max-width:100%" />'
        )
    if price:
        parts.append(f"<p><strong>${price} USD</strong>, plus delivery shown at checkout.</p>")
    parts.append(f"<p>{escape(description)}</p></main>")
    return "".join(parts)


def product_page(static_dir, base, sku, gift, *, indexable):
    """The built app page with this product's tags and content filled in."""
    page = BARE_PAGE
    index_path = os.path.join(static_dir, "index.html") if static_dir else ""
    if os.path.isfile(index_path):
        with open(index_path, encoding="utf-8") as handle:
            page = handle.read()

    description = "A thoughtful gift for the journey ahead."
    if gift:
        description = gift.get("blurb") or f"{gift['name']}: {description[0].lower()}{description[1:]}"

    head = _product_head(base, sku, gift, description, indexable)
    body = _product_body(gift, description)
    # Functions as replacements, so backslashes in supplier text stay literal.
    page = HEAD_BLOCK.sub(lambda _: head, page, count=1)
    return ROOT_BLOCK.sub(lambda _: body, page, count=1)


def robots_txt(base):
    # One group for every crawler, AI search bots included. Session pages hold
    # couples' private answers, so nothing under them or the private API.
    return "\n".join([
        "User-agent: *",
        "Allow: /",
        "Allow: /api/gifts",
        "Allow: /api/products/",
        "Disallow: /api/",
        "Disallow: /session/",
        "",
        f"Sitemap: {base}/sitemap.xml",
        "",
    ])


def sitemap_xml(base, skus):
    urls = [f"{base}/", f"{base}/store"] + [_product_url(base, sku) for sku in skus]
    entries = "".join(f"<url><loc>{escape(url)}</loc></url>" for url in urls)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>'
        f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{entries}</urlset>'
    )
