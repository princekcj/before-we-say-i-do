import os
import json
import uuid
import re
import logging
import smtplib
import time
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from datetime import datetime, timezone

import psycopg2
import psycopg2.extras
from flask import Flask, request, jsonify, send_from_directory, send_file
from flask_cors import CORS
import anthropic

from cj_dropshipping import get_gift_products, create_cj_order, _fetch_product, _normalize_product
import stripe_checkout

logging.basicConfig(level=logging.INFO)

STATIC_DIR = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "before-we-say-i-do", "dist", "public")
)
# Only enable Flask's static-file serving when the built frontend is co-located
# (single-process mode). In Replit artifact mode the static files are served by
# a separate handler and STATIC_DIR won't exist inside the API container.
_static_folder = STATIC_DIR if os.path.isdir(STATIC_DIR) else None

app = Flask(__name__, static_folder=_static_folder, static_url_path="")
CORS(app)

DB_WRITE_ATTEMPTS = 3

DATABASE_URL = os.environ.get("DATABASE_URL")
PG_ENV_VARS = ("PGDATABASE", "PGHOST", "PGPORT", "PGUSER", "PGPASSWORD")


def has_pg_env_config():
    return all(os.environ.get(name) for name in PG_ENV_VARS)


def describe_db_config():
    if DATABASE_URL:
        return "DATABASE_URL"
    if has_pg_env_config():
        return "PGDATABASE/PGHOST/PGPORT/PGUSER/PGPASSWORD"
    return None


def missing_db_config_message():
    return (
        "Database connection is not configured. Set DATABASE_URL or all of "
        "PGDATABASE, PGHOST, PGPORT, PGUSER, and PGPASSWORD."
    )


if not describe_db_config():
    logging.warning(
        "%s Database-backed API routes will return errors until it is configured.",
        missing_db_config_message(),
    )

# Support both Replit AI Integrations and a standard ANTHROPIC_API_KEY for non-Replit deployments
AI_BASE_URL = os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL")
AI_API_KEY = (
    os.environ.get("AI_INTEGRATIONS_ANTHROPIC_API_KEY")
    or os.environ.get("ANTHROPIC_API_KEY")
)
if not AI_API_KEY:
    logging.warning(
        "No Anthropic API key found. Set ANTHROPIC_API_KEY (or AI_INTEGRATIONS_ANTHROPIC_API_KEY "
        "on Replit) to enable AI analysis."
    )
    AI_API_KEY = "missing"

# base_url is only set when using the Replit AI proxy; standard deployments leave it as None
anthropic_client = anthropic.Anthropic(
    api_key=AI_API_KEY,
    **({"base_url": AI_BASE_URL} if AI_BASE_URL else {}),
)


def get_db():
    if DATABASE_URL:
        return psycopg2.connect(
            DATABASE_URL,
            cursor_factory=psycopg2.extras.RealDictCursor,
            connect_timeout=5,
        )

    if has_pg_env_config():
        return psycopg2.connect(
            dbname=os.environ["PGDATABASE"],
            host=os.environ["PGHOST"],
            port=os.environ["PGPORT"],
            user=os.environ["PGUSER"],
            password=os.environ["PGPASSWORD"],
            cursor_factory=psycopg2.extras.RealDictCursor,
            connect_timeout=5,
        )

    raise RuntimeError(missing_db_config_message())


def init_db():
    db_config = describe_db_config()
    if not db_config:
        logging.warning("Skipping database initialization. %s", missing_db_config_message())
        return False

    logging.info("Initializing database using %s configuration.", db_config)
    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("""
                CREATE TABLE IF NOT EXISTS sessions (
                    id TEXT PRIMARY KEY,
                    partner1_name TEXT NOT NULL,
                    partner2_name TEXT NOT NULL,
                    current_question_index INTEGER NOT NULL DEFAULT 0,
                    completed BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS answers (
                    id SERIAL PRIMARY KEY,
                    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    question_index INTEGER NOT NULL,
                    partner TEXT NOT NULL CHECK (partner IN ('partner1', 'partner2')),
                    answer_text TEXT NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS analysis (
                    id SERIAL PRIMARY KEY,
                    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                    partner1_sentiment TEXT,
                    partner2_sentiment TEXT,
                    couple_sentiment TEXT,
                    pop_culture_couple TEXT,
                    pop_culture_justification TEXT,
                    connection_suggestions TEXT[],
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE TABLE IF NOT EXISTS typing_presence (
                    session_id TEXT NOT NULL,
                    partner TEXT NOT NULL,
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    PRIMARY KEY (session_id, partner)
                );
                CREATE TABLE IF NOT EXISTS waitlist (
                    id SERIAL PRIMARY KEY,
                    name TEXT NOT NULL,
                    email TEXT NOT NULL UNIQUE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                -- Replit deployments often keep the same Postgres database across
                -- code iterations. CREATE TABLE IF NOT EXISTS does not add columns
                -- to tables created by older app versions, so apply idempotent
                -- migrations before any create-session request can hit a missing
                -- column such as sessions.updated_at.
                ALTER TABLE sessions
                    ADD COLUMN IF NOT EXISTS partner1_name TEXT,
                    ADD COLUMN IF NOT EXISTS partner2_name TEXT,
                    ADD COLUMN IF NOT EXISTS current_question_index INTEGER NOT NULL DEFAULT 0,
                    ADD COLUMN IF NOT EXISTS completed BOOLEAN NOT NULL DEFAULT FALSE,
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

                ALTER TABLE answers
                    ADD COLUMN IF NOT EXISTS session_id TEXT,
                    ADD COLUMN IF NOT EXISTS question_index INTEGER,
                    ADD COLUMN IF NOT EXISTS partner TEXT,
                    ADD COLUMN IF NOT EXISTS answer_text TEXT,
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

                ALTER TABLE analysis
                    ADD COLUMN IF NOT EXISTS session_id TEXT,
                    ADD COLUMN IF NOT EXISTS partner1_sentiment TEXT,
                    ADD COLUMN IF NOT EXISTS partner2_sentiment TEXT,
                    ADD COLUMN IF NOT EXISTS couple_sentiment TEXT,
                    ADD COLUMN IF NOT EXISTS pop_culture_couple TEXT,
                    ADD COLUMN IF NOT EXISTS pop_culture_justification TEXT,
                    ADD COLUMN IF NOT EXISTS connection_suggestions TEXT[],
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

                ALTER TABLE waitlist
                    ADD COLUMN IF NOT EXISTS name TEXT,
                    ADD COLUMN IF NOT EXISTS email TEXT,
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

                CREATE TABLE IF NOT EXISTS orders (
                    id SERIAL PRIMARY KEY,
                    session_id TEXT,
                    partner TEXT,
                    sku TEXT NOT NULL,
                    product_name TEXT,
                    quantity INTEGER NOT NULL DEFAULT 1,
                    unit_amount_cents INTEGER,
                    currency TEXT NOT NULL DEFAULT 'usd',
                    stripe_checkout_session_id TEXT NOT NULL,
                    stripe_payment_intent_id TEXT,
                    status TEXT NOT NULL DEFAULT 'pending',
                    shipping_name TEXT,
                    shipping_address JSONB,
                    customer_email TEXT,
                    cj_order_id TEXT,
                    cj_error TEXT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                -- Older tables had a unique id here, which rejected multi-item carts.
                ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_stripe_checkout_session_id_key;
                ALTER TABLE orders
                    ADD COLUMN IF NOT EXISTS session_id TEXT,
                    ADD COLUMN IF NOT EXISTS partner TEXT,
                    ADD COLUMN IF NOT EXISTS sku TEXT,
                    ADD COLUMN IF NOT EXISTS product_name TEXT,
                    ADD COLUMN IF NOT EXISTS quantity INTEGER NOT NULL DEFAULT 1,
                    ADD COLUMN IF NOT EXISTS unit_amount_cents INTEGER,
                    ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'usd',
                    ADD COLUMN IF NOT EXISTS stripe_checkout_session_id TEXT,
                    ADD COLUMN IF NOT EXISTS stripe_payment_intent_id TEXT,
                    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
                    ADD COLUMN IF NOT EXISTS shipping_name TEXT,
                    ADD COLUMN IF NOT EXISTS shipping_address JSONB,
                    ADD COLUMN IF NOT EXISTS customer_email TEXT,
                    ADD COLUMN IF NOT EXISTS cj_order_id TEXT,
                    ADD COLUMN IF NOT EXISTS cj_error TEXT,
                    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

                CREATE INDEX IF NOT EXISTS orders_checkout_session_idx
                    ON orders (stripe_checkout_session_id);
            """)
    finally:
        conn.close()

    return True


def serialize(row):
    if row is None:
        return None
    d = dict(row)
    for k, v in d.items():
        if isinstance(v, datetime):
            d[k] = v.isoformat()
    return d


def get_json_body():
    return request.get_json(silent=True) or {}


def normalize_session_id(candidate=None):
    if candidate:
        try:
            return str(uuid.UUID(str(candidate).strip()))
        except (TypeError, ValueError):
            logging.warning("Ignoring invalid client session id: %s", candidate)

    return str(uuid.uuid4())


def persist_session_row(session_id: str, partner1: str, partner2: str):
    last_error = None

    for attempt in range(1, DB_WRITE_ATTEMPTS + 1):
        conn = None
        try:
            conn = get_db()
            with conn, conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO sessions (id, partner1_name, partner2_name,
                        current_question_index, completed, created_at, updated_at)
                    VALUES (%s, %s, %s, 0, FALSE, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET
                        partner1_name = EXCLUDED.partner1_name,
                        partner2_name = EXCLUDED.partner2_name,
                        updated_at = NOW()
                    RETURNING *
                    """,
                    (session_id, partner1, partner2),
                )
                row = cur.fetchone()

            if row:
                return row

            raise RuntimeError("Session write returned no row")
        except Exception as exc:
            last_error = exc
            logging.exception(
                "Session persistence attempt %s/%s failed for %s",
                attempt,
                DB_WRITE_ATTEMPTS,
                session_id,
            )

            if isinstance(exc, psycopg2.Error):
                try:
                    init_db()
                except Exception:
                    logging.exception("Schema repair failed while retrying session persistence")

            if attempt < DB_WRITE_ATTEMPTS:
                time.sleep(0.25 * attempt)
        finally:
            if conn is not None:
                conn.close()

    raise RuntimeError(f"Could not persist session {session_id}") from last_error


def persist_session_response(session_id: str, partner1: str, partner2: str, status_code: int):
    try:
        row = persist_session_row(session_id, partner1, partner2)
    except Exception:
        logging.exception("Create-session failed after all database persistence attempts")
        return jsonify({"error": "Could not persist session to the database. Please try again."}), 503

    return jsonify(format_session(row)), status_code


# ── Email helper ──────────────────────────────────────────────────────────────

def send_waitlist_email(name: str, email: str):
    smtp_user = os.environ.get("SMTP_USER")
    smtp_password = os.environ.get("SMTP_PASSWORD")
    if not smtp_user or not smtp_password:
        logging.warning("SMTP_USER / SMTP_PASSWORD not set — skipping email")
        return

    msg = MIMEMultipart("alternative")
    msg["Subject"] = f"New Waitlist Signup — Before We Say I Do"
    msg["From"] = smtp_user
    msg["To"] = "cjbizent@gmail.com"

    body = (
        f"New waitlist signup for the full card game:\n\n"
        f"Name:  {name}\n"
        f"Email: {email}\n"
    )
    msg.attach(MIMEText(body, "plain"))

    with smtplib.SMTP_SSL("smtp.gmail.com", 465) as smtp:
        smtp.login(smtp_user, smtp_password)
        smtp.send_message(msg)
    logging.info(f"Waitlist email sent for {email}")


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/api/healthz")
def health_check():
    return jsonify({"status": "ok"})


# ── Individual product API ────────────────────────────────────────────────────

@app.get("/api/products/<sku>")
def get_product(sku):
    """Return normalised product data for a single SKU."""
    try:
        raw = _fetch_product(sku)
    except Exception as exc:
        logging.error(f"Product fetch failed for {sku}: {exc}")
        return jsonify({"error": "Product not found"}), 404

    gift = _normalize_product(sku, raw)
    return jsonify(gift)


# ── Product page SSR (OG / JSON-LD meta injection) ───────────────────────────

_BOT_AGENTS = (
    "facebookexternalhit", "twitterbot", "linkedinbot", "slackbot",
    "discordbot", "telegrambot", "whatsapp", "googlebot", "bingbot",
    "applebot", "rogerbot", "embedly", "quora link preview", "showyoubot",
    "outbrain", "pinterest", "vkshare", "w3c_validator", "redditbot",
)

def _is_bot(user_agent: str) -> bool:
    ua = (user_agent or "").lower()
    return any(bot in ua for bot in _BOT_AGENTS)


def _build_product_html(sku: str, gift: dict | None, is_bot: bool) -> str:
    """Return a complete HTML page for a product.

    For bots: pure static HTML + meta tags, no JS bundle needed.
    For browsers: the built SPA index.html with OG meta injected (if built),
                  otherwise a minimal redirect page.
    """
    canonical = f"/store/products/{sku}"

    if gift:
        name      = gift.get("name", "Gift")
        desc      = gift.get("blurb") or f"{name} — a thoughtful gift for the journey ahead."
        image     = gift.get("image", "")
        price_raw = gift.get("price")
        try:
            price_num = float(str(price_raw).replace(",", "").replace("$", ""))
            price_fmt = f"${price_num:.2f}"
        except (TypeError, ValueError):
            price_num = None
            price_fmt = ""
    else:
        name = "Gift Shop — Before We Say I Do"
        desc = "Thoughtful gifts for the journey ahead."
        image = ""
        price_num = None
        price_fmt = ""

    def esc(s):
        return str(s).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")

    offers_ld = ""
    if price_num:
        offers_ld = f"""
        "offers": {{
          "@type": "Offer",
          "priceCurrency": "USD",
          "price": "{price_num:.2f}",
          "availability": "https://schema.org/InStock",
          "seller": {{ "@type": "Organization", "name": "Before We Say I Do" }}
        }},"""

    json_ld = f"""{{
      "@context": "https://schema.org",
      "@type": "Product",
      "name": "{esc(name)}",
      "image": ["{esc(image)}"],
      "description": "{esc(desc)}",
      "url": "https://beforewesayido.app{canonical}",{offers_ld}
      "brand": {{ "@type": "Brand", "name": "Before We Say I Do" }}
    }}"""

    meta_block = f"""
    <!-- Primary Meta -->
    <title>{esc(name)} — Before We Say I Do</title>
    <meta name="description" content="{esc(desc)}" />
    <link rel="canonical" href="{canonical}" />

    <!-- Open Graph / Facebook -->
    <meta property="og:type" content="product" />
    <meta property="og:title" content="{esc(name)}" />
    <meta property="og:description" content="{esc(desc)}" />
    <meta property="og:image" content="{esc(image)}" />
    <meta property="og:url" content="{canonical}" />
    <meta property="og:site_name" content="Before We Say I Do" />
    {f'<meta property="product:price:amount" content="{price_num:.2f}" />' if price_num else ""}
    {f'<meta property="product:price:currency" content="USD" />' if price_num else ""}

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="{esc(name)}" />
    <meta name="twitter:description" content="{esc(desc)}" />
    <meta name="twitter:image" content="{esc(image)}" />

    <!-- JSON-LD structured data -->
    <script type="application/ld+json">{json_ld}</script>
"""

    # ── Option 1: inject into the built SPA index.html (best) ──────────────
    static_dir = app.static_folder
    if static_dir and os.path.isdir(static_dir):
        index_path = os.path.join(static_dir, "index.html")
        if os.path.isfile(index_path):
            with open(index_path, "r", encoding="utf-8") as fh:
                html = fh.read()
            # Replace the generic <title> with our product title so meta is set
            # before React boots, then inject all other tags right before </head>.
            import re as _re
            html = _re.sub(r"<title>[^<]*</title>", "", html, count=1)
            html = html.replace("</head>", meta_block + "\n  </head>", 1)
            return html

    # ── Option 2: standalone SSR page (development / crawler-only fallback) ─
    product_body = ""
    if gift and not is_bot:
        # Redirect browsers to the SPA if no built bundle is present
        product_body = f"""
        <p style="font-family:sans-serif;color:#666;margin-top:2rem;">
          Loading&hellip;
          <script>window.location.href='{canonical}';</script>
        </p>"""
    elif gift:
        # Pure static content for bots
        product_body = f"""
        <div style="max-width:700px;margin:2rem auto;font-family:Georgia,serif;padding:1rem;">
          {"<img src='" + esc(image) + "' alt='" + esc(name) + "' style='max-width:100%;border-radius:12px;'/>" if image else ""}
          <h1 style="margin-top:1.5rem;">{esc(name)}</h1>
          {"<p style='font-size:1.4rem;color:#b5973c;font-weight:bold;'>" + esc(price_fmt) + "</p>" if price_fmt else ""}
          {"<p style='color:#555;line-height:1.6;'>" + esc(desc) + "</p>" if desc else ""}
          <a href="{canonical}" style="display:inline-block;margin-top:1rem;padding:.75rem 1.5rem;
             background:#b5973c;color:#fff;border-radius:8px;text-decoration:none;font-weight:bold;">
            View Product
          </a>
        </div>"""

    return f"""<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  {meta_block}
</head>
<body>
  {product_body}
</body>
</html>"""


@app.get("/store/products/<sku>")
def product_page_ssr(sku):
    """SSR entry-point for product pages.

    - Crawlers/bots receive a fully static HTML page with OG + JSON-LD tags.
    - Browsers receive the built SPA index.html with the same meta tags injected,
      so React boots and takes over for the interactive experience.
    - In development (no built bundle) browsers get a lightweight redirect page.
    """
    ua = request.headers.get("User-Agent", "")
    bot = _is_bot(ua)

    try:
        raw = _fetch_product(sku)
        gift = _normalize_product(sku, raw)
    except Exception as exc:
        logging.warning(f"Product SSR fetch failed for {sku}: {exc}")
        gift = None

    html = _build_product_html(sku, gift, is_bot=bot)
    return html, 200, {"Content-Type": "text/html; charset=utf-8"}


# ── Sessions ──────────────────────────────────────────────────────────────────

@app.post("/api/sessions")
def create_session():
    body = get_json_body()
    partner1 = body.get("partner1Name", "").strip()
    partner2 = body.get("partner2Name", "").strip()
    if not partner1 or not partner2:
        return jsonify({"error": "partner1Name and partner2Name are required"}), 400

    session_id = normalize_session_id(body.get("id"))
    return persist_session_response(session_id, partner1, partner2, 201)


@app.put("/api/sessions/<session_id>")
@app.post("/api/sessions/<session_id>")
def ensure_session(session_id):
    body = get_json_body()
    partner1 = body.get("partner1Name", "").strip()
    partner2 = body.get("partner2Name", "").strip()
    if not partner1 or not partner2:
        return jsonify({"error": "partner1Name and partner2Name are required"}), 400

    return persist_session_response(normalize_session_id(session_id), partner1, partner2, 200)


@app.get("/api/sessions/<session_id>")
def get_session(session_id):
    conn = get_db()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM sessions WHERE id = %s", (session_id,))
            session = cur.fetchone()
            if not session:
                return jsonify({"error": "Session not found"}), 404

            cur.execute(
                "SELECT * FROM answers WHERE session_id = %s ORDER BY question_index, partner",
                (session_id,),
            )
            answers = cur.fetchall()

            cur.execute("SELECT * FROM analysis WHERE session_id = %s", (session_id,))
            analysis = cur.fetchone()
    finally:
        conn.close()

    result = format_session(session)
    result["answers"] = [format_answer(a) for a in answers]
    result["analysis"] = format_analysis(analysis) if analysis else None
    return jsonify(result)


@app.patch("/api/sessions/<session_id>")
def update_session(session_id):
    body = request.get_json(silent=True) or {}
    updates = {}
    if "currentQuestionIndex" in body:
        updates["current_question_index"] = int(body["currentQuestionIndex"])
    if "completed" in body:
        updates["completed"] = bool(body["completed"])

    if not updates:
        return jsonify({"error": "Nothing to update"}), 400

    set_clause = ", ".join(f"{k} = %s" for k in updates)
    values = list(updates.values()) + [session_id]

    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                f"UPDATE sessions SET {set_clause}, updated_at = NOW() WHERE id = %s RETURNING *",
                values,
            )
            row = cur.fetchone()
            if not row:
                return jsonify({"error": "Session not found"}), 404
    finally:
        conn.close()

    return jsonify(format_session(row))


# ── Answers ───────────────────────────────────────────────────────────────────

@app.post("/api/sessions/<session_id>/answers")
def save_answer(session_id):
    body = request.get_json(silent=True) or {}
    question_index = body.get("questionIndex")
    partner = body.get("partner")
    answer_text = body.get("answerText", "").strip()

    if question_index is None or partner not in ("partner1", "partner2") or not answer_text:
        return jsonify({"error": "questionIndex, partner, and answerText are required"}), 400

    conn = get_db()
    try:
        # Check session exists
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM sessions WHERE id = %s", (session_id,))
            if not cur.fetchone():
                return jsonify({"error": "Session not found"}), 404

        with conn, conn.cursor() as cur:
            cur.execute(
                """
                SELECT id FROM answers
                WHERE session_id = %s AND question_index = %s AND partner = %s
                """,
                (session_id, question_index, partner),
            )
            existing = cur.fetchone()

            if existing:
                cur.execute(
                    "UPDATE answers SET answer_text = %s WHERE id = %s RETURNING *",
                    (answer_text, existing["id"]),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO answers (session_id, question_index, partner, answer_text, created_at)
                    VALUES (%s, %s, %s, %s, NOW())
                    RETURNING *
                    """,
                    (session_id, question_index, partner, answer_text),
                )
            row = cur.fetchone()
    finally:
        conn.close()

    return jsonify(format_answer(row))


# ── Waitlist ──────────────────────────────────────────────────────────────────

@app.post("/api/waitlist")
def join_waitlist():
    body = request.get_json(silent=True) or {}
    name = (body.get("name") or "").strip()
    email = (body.get("email") or "").strip()

    if not name or not email:
        return jsonify({"error": "name and email are required"}), 400

    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute("SELECT id FROM waitlist WHERE email = %s", (email,))
            existing = cur.fetchone()

            if existing:
                cur.execute(
                    "UPDATE waitlist SET name = %s WHERE id = %s RETURNING id",
                    (name, existing["id"]),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO waitlist (name, email, created_at)
                    VALUES (%s, %s, NOW())
                    RETURNING id
                    """,
                    (name, email),
                )
    finally:
        conn.close()

    try:
        send_waitlist_email(name, email)
    except Exception as exc:
        logging.error(f"Waitlist email failed: {exc}")

    return jsonify({"success": True}), 201


# ── Gift Suggestions (CJdropshipping) ───────────────────────────────────────

@app.get("/api/gifts")
def list_gifts():
    try:
        gifts = get_gift_products()
    except Exception as exc:
        logging.error(f"Failed to load gift products: {exc}")
        return jsonify({"gifts": []})

    return jsonify({"gifts": gifts})


# ── Gift Checkout (Stripe + CJdropshipping fulfillment) ─────────────────────

def _get_frontend_origin():
    origin = request.headers.get("Origin") or request.headers.get("Referer")
    if origin:
        return origin.rstrip("/").split("/session/")[0]
    return request.host_url.rstrip("/")


@app.post("/api/checkout")
def create_checkout():
    if not stripe_checkout.has_credentials():
        return jsonify({"error": "Checkout is not configured yet."}), 503

    body = get_json_body()
    session_id = body.get("sessionId") or None
    sku = body.get("sku")
    quantity = int(body.get("quantity") or 1)

    if not sku:
        return jsonify({"error": "sku is required"}), 400

    try:
        raw = _fetch_product(sku)
    except Exception as exc:
        logging.error(f"Checkout aborted, could not fetch product {sku}: {exc}")
        return jsonify({"error": "Could not load that gift right now. Please try again."}), 502

    gift = _normalize_product(sku, raw)
    unit_amount = stripe_checkout.parse_price_to_cents(gift.get("price"))
    if not unit_amount:
        return jsonify({"error": "This gift doesn't have a valid price right now."}), 502

    origin = _get_frontend_origin()
    if session_id:
        success_url = f"{origin}/session/{session_id}/results?checkout=success&checkout_session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url = f"{origin}/session/{session_id}/results?checkout=cancelled"
    else:
        success_url = f"{origin}/store?checkout=success&checkout_session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url = f"{origin}/store?checkout=cancelled"

    try:
        checkout_session = stripe_checkout.create_checkout_session(
            gift=gift,
            quantity=quantity,
            session_id=session_id,
            success_url=success_url,
            cancel_url=cancel_url,
        )
    except Exception as exc:
        logging.exception("Failed to create Stripe checkout session")
        return jsonify({"error": "Could not start checkout. Please try again."}), 502

    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO orders (session_id, sku, product_name, quantity, unit_amount_cents,
                    currency, stripe_checkout_session_id, status, created_at, updated_at)
                VALUES (%s, %s, %s, %s, %s, 'usd', %s, 'pending', NOW(), NOW())
                """,
                (session_id, sku, gift.get("name"), quantity, unit_amount, checkout_session.id),
            )
    finally:
        conn.close()

    return jsonify({"url": checkout_session.url})


@app.post("/api/stripe/webhook")
def stripe_webhook():
    payload = request.get_data()
    sig_header = request.headers.get("Stripe-Signature")

    try:
        event = stripe_checkout.construct_webhook_event(payload, sig_header)
    except Exception as exc:
        logging.error(f"Stripe webhook signature verification failed: {exc}")
        return jsonify({"error": "Invalid signature"}), 400

    if event["type"] == "checkout.session.completed":
        checkout_session = event["data"]["object"]
        _fulfill_order(checkout_session)

    return jsonify({"received": True})


def _fulfill_order(checkout_session):
    """Order every item of a paid checkout from CJdropshipping.

    A cart has one order row per item, all sharing the checkout session id.
    Stripe can deliver the same event more than once, so each row is claimed
    (paid -> fulfilling) before ordering and is never ordered twice. A repeat
    delivery picks up any rows an interrupted run didn't reach. A row left in
    'fulfilling' was interrupted mid-order: check it in CJ before retrying.
    """
    checkout_session_id = checkout_session.get("id")
    shipping = stripe_checkout.extract_shipping(checkout_session)
    payment_intent_id = checkout_session.get("payment_intent")

    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """
                UPDATE orders SET
                    status = 'paid',
                    stripe_payment_intent_id = %s,
                    shipping_name = %s,
                    shipping_address = %s,
                    customer_email = %s,
                    updated_at = NOW()
                WHERE stripe_checkout_session_id = %s AND status = 'pending'
                """,
                (
                    payment_intent_id,
                    shipping.get("name"),
                    json.dumps(shipping),
                    shipping.get("email"),
                    checkout_session_id,
                ),
            )
    finally:
        conn.close()

    while True:
        order = _claim_paid_order(checkout_session_id)
        if not order:
            return
        _place_cj_order(order, shipping)


def _claim_paid_order(checkout_session_id):
    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                """
                UPDATE orders SET status = 'fulfilling', updated_at = NOW()
                WHERE id = (
                    SELECT id FROM orders
                    WHERE stripe_checkout_session_id = %s AND status = 'paid'
                    ORDER BY id
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED
                )
                RETURNING *
                """,
                (checkout_session_id,),
            )
            return cur.fetchone()
    finally:
        conn.close()


def _place_cj_order(order, shipping):
    try:
        result = create_cj_order(f"BWSID-{order['id']}", order["sku"], order["quantity"], shipping)
        status = "fulfilled" if result.get("paid") else "awaiting_cj_payment"
        cj_order_id, error = result.get("cjOrderId"), None
    except Exception as exc:
        logging.exception(f"CJ fulfillment failed for order {order['id']}")
        status, cj_order_id, error = "fulfillment_failed", None, str(exc)

    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(
                "UPDATE orders SET status = %s, cj_order_id = %s, cj_error = %s, updated_at = NOW() WHERE id = %s",
                (status, cj_order_id, error, order["id"]),
            )
    finally:
        conn.close()


def _summarize_orders(rows):
    """One status for the whole checkout, for the confirmation banner."""
    statuses = {row["status"] for row in rows}
    if "pending" in statuses:
        status = "pending"
    elif statuses & {"paid", "fulfilling"}:
        status = "paid"
    elif "fulfillment_failed" in statuses:
        status = "fulfillment_failed"
    elif "awaiting_cj_payment" in statuses:
        status = "received"
    else:
        status = "fulfilled"

    summary = format_order(rows[0])
    summary["status"] = status
    summary["productName"] = ", ".join(row["product_name"] or row["sku"] for row in rows)
    summary["items"] = [format_order(row) for row in rows]
    return summary


@app.get("/api/orders")
def get_order_by_checkout_session():
    checkout_session_id = request.args.get("checkoutSessionId")
    if not checkout_session_id:
        return jsonify({"error": "checkoutSessionId is required"}), 400

    conn = get_db()
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT * FROM orders WHERE stripe_checkout_session_id = %s ORDER BY id",
                (checkout_session_id,),
            )
            rows = cur.fetchall()
    finally:
        conn.close()

    if not rows:
        return jsonify({"error": "Order not found"}), 404

    return jsonify(_summarize_orders(rows))


# ── Cart Checkout (multi-item basket) ────────────────────────────────────────

@app.post("/api/cart/checkout")
def cart_checkout():
    """Create a Stripe Checkout session for a multi-item cart.

    Accepts:
      { sessionId?: str, partner?: str, items: [{ sku: str, quantity: int }] }

    Creates one order row per item, all linked to the same Stripe checkout session.
    On success, returns { url: <stripe_checkout_url> }.
    On return from Stripe, the webhook fulfills each item via CJdropshipping.
    """
    if not stripe_checkout.has_credentials():
        return jsonify({"error": "Checkout is not configured yet."}), 503

    body = get_json_body()
    session_id = body.get("sessionId") or None
    partner = body.get("partner") or None
    items = body.get("items") or []

    if not items or not isinstance(items, list):
        return jsonify({"error": "items array is required"}), 400

    # Fetch and normalise every product up-front — fail fast before creating anything in Stripe
    resolved = []
    for item in items:
        sku = item.get("sku")
        quantity = max(1, int(item.get("quantity") or 1))
        if not sku:
            return jsonify({"error": "Each item must have a sku"}), 400
        try:
            raw = _fetch_product(sku)
        except Exception as exc:
            logging.error(f"Cart checkout aborted, could not fetch product {sku}: {exc}")
            return jsonify({"error": f"Could not load product {sku}. Please try again."}), 502
        gift = _normalize_product(sku, raw)
        unit_amount = stripe_checkout.parse_price_to_cents(gift.get("price"))
        if not unit_amount:
            return jsonify({"error": f"No valid price for product {sku}."}), 502
        resolved.append({"sku": sku, "quantity": quantity, "gift": gift, "unit_amount": unit_amount})

    origin = _get_frontend_origin()
    if session_id:
        success_url = f"{origin}/session/{session_id}/results?checkout=success&checkout_session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url  = f"{origin}/session/{session_id}/results?checkout=cancelled"
    else:
        success_url = f"{origin}/store?checkout=success&checkout_session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url  = f"{origin}/store?checkout=cancelled"

    # Build the Stripe line items list
    import stripe as _stripe
    line_items = []
    for r in resolved:
        line_items.append({
            "price_data": {
                "currency": "usd",
                "unit_amount": r["unit_amount"],
                "product_data": {
                    "name": r["gift"].get("name") or "Gift",
                    "images": [r["gift"]["image"]] if r["gift"].get("image") else [],
                },
            },
            "quantity": r["quantity"],
        })

    try:
        checkout_session = _stripe.checkout.Session.create(
            mode="payment",
            payment_method_types=["card"],
            line_items=line_items,
            shipping_address_collection={"allowed_countries": stripe_checkout.SHIPPING_COUNTRIES},
            phone_number_collection={"enabled": True},
            success_url=success_url,
            cancel_url=cancel_url,
            metadata={
                "session_id": session_id or "",
                "partner": partner or "",
                "item_count": str(len(resolved)),
            },
        )
    except Exception as exc:
        logging.exception("Failed to create Stripe cart checkout session")
        return jsonify({"error": "Could not start checkout. Please try again."}), 502

    # Persist one order row per item — all share the same stripe_checkout_session_id
    conn = get_db()
    try:
        with conn, conn.cursor() as cur:
            for r in resolved:
                cur.execute(
                    """
                    INSERT INTO orders
                        (session_id, partner, sku, product_name, quantity, unit_amount_cents,
                         currency, stripe_checkout_session_id, status, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, 'usd', %s, 'pending', NOW(), NOW())
                    """,
                    (
                        session_id, partner, r["sku"], r["gift"].get("name"),
                        r["quantity"], r["unit_amount"], checkout_session.id,
                    ),
                )
    finally:
        conn.close()

    return jsonify({"url": checkout_session.url})


# ── Presence / Typing ────────────────────────────────────────────────────────

@app.post("/api/sessions/<session_id>/typing")
def update_typing(session_id):
    body = request.get_json(silent=True) or {}
    partner = body.get("partner")
    if partner not in ("partner1", "partner2"):
        return jsonify({"error": "invalid partner"}), 400
    # Stored in the database because serverless instances don't share memory.
    try:
        conn = get_db()
        try:
            with conn, conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO typing_presence (session_id, partner, updated_at)
                    VALUES (%s, %s, NOW())
                    ON CONFLICT (session_id, partner) DO UPDATE SET updated_at = NOW()
                    """,
                    (session_id, partner),
                )
        finally:
            conn.close()
    except Exception:
        logging.exception("Could not record typing presence")
        return jsonify({"ok": False})
    return jsonify({"ok": True})


@app.get("/api/sessions/<session_id>/presence")
def get_presence(session_id):
    typing = set()
    try:
        conn = get_db()
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT partner FROM typing_presence
                    WHERE session_id = %s AND updated_at > NOW() - INTERVAL '3 seconds'
                    """,
                    (session_id,),
                )
                typing = {row["partner"] for row in cur.fetchall()}
        finally:
            conn.close()
    except Exception:
        logging.exception("Could not read typing presence")
    return jsonify({
        "partner1Typing": "partner1" in typing,
        "partner2Typing": "partner2" in typing,
    })


# ── Category Analysis ─────────────────────────────────────────────────────────

@app.post("/api/sessions/<session_id>/analyze-category")
def analyze_category(session_id):
    body = request.get_json(silent=True) or {}
    category = body.get("category", "")
    partner1_name = body.get("partner1Name", "Partner 1")
    partner2_name = body.get("partner2Name", "Partner 2")
    qa_pairs = body.get("qaPairs", [])

    if not qa_pairs:
        return jsonify({"error": "No Q&A pairs provided"}), 400

    def fmt_pairs(pairs):
        lines = []
        for i, pair in enumerate(pairs, 1):
            lines.append(f"Q{i}: {pair.get('question', '')}")
            lines.append(f"  {partner1_name}: {pair.get('partner1Answer', '(no answer)')}")
            lines.append(f"  {partner2_name}: {pair.get('partner2Answer', '(no answer)')}")
        return "\n".join(lines)

    prompt = f"""You are a warm, insightful premarital counselor reviewing a couple's responses to the {category} section of a premarital questionnaire.

Couple: {partner1_name} & {partner2_name}

Their answers:
{fmt_pairs(qa_pairs)}

Based on their answers, provide a brief section reflection in this exact JSON format (no markdown, raw JSON only):
{{
  "title": "A short, warm 5-8 word title summarizing this section (e.g. 'A Beautiful Foundation of Trust')",
  "insight": "2-3 sentences of genuine, personalized insight about their answers in this section — what stands out, what they share in common, or where they complement each other",
  "harmony": "one of: aligned, growing, or exploring — 'aligned' if their answers are very compatible, 'growing' if they show effort and openness, 'exploring' if they have meaningful differences to navigate",
  "tip": "One specific, actionable reflection or exercise they can do this week related to this section's theme"
}}"""

    message = anthropic_client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}],
    )

    text = message.content[0].text
    text = re.sub(r"```json\s*", "", text)
    text = re.sub(r"```\s*", "", text)
    data = json.loads(text.strip())

    return jsonify(data)


# ── Analysis ──────────────────────────────────────────────────────────────────

@app.post("/api/sessions/<session_id>/analyze")
def analyze_session(session_id):
    conn = get_db()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM sessions WHERE id = %s", (session_id,))
            session = cur.fetchone()
            if not session:
                return jsonify({"error": "Session not found"}), 404

            cur.execute(
                "SELECT * FROM answers WHERE session_id = %s ORDER BY question_index",
                (session_id,),
            )
            answers = cur.fetchall()

        if not answers:
            return jsonify({"error": "No answers to analyze"}), 400

        partner1_name = session["partner1_name"]
        partner2_name = session["partner2_name"]

        p1_answers = [a for a in answers if a["partner"] == "partner1"]
        p2_answers = [a for a in answers if a["partner"] == "partner2"]

        def fmt(partner_answers):
            return "\n".join(f"Q{a['question_index'] + 1}: {a['answer_text']}" for a in partner_answers)

        prompt = f"""You are analyzing responses from a couple doing a premarital questionnaire called "Before We Say I Do".

{partner1_name}'s answers:
{fmt(p1_answers)}

{partner2_name}'s answers:
{fmt(p2_answers)}

Please analyze their responses and provide the following in valid JSON format (no markdown, just raw JSON):
{{
  "partner1Sentiment": "A 2-3 sentence analysis of {partner1_name}'s overall emotional tone and themes in their responses",
  "partner2Sentiment": "A 2-3 sentence analysis of {partner2_name}'s overall emotional tone and themes in their responses",
  "coupleSentiment": "A 2-3 sentence analysis of their compatibility and collective dynamic based on their responses together",
  "popCultureCouple": "Name of a specific pop culture couple they most resemble (e.g. 'Jim & Pam from The Office', 'Monica & Chandler from Friends')",
  "popCultureJustification": "A funny, warm 2-3 sentence explanation of why they're like this pop culture couple, based on their actual responses",
  "connectionSuggestions": [
    "First actionable, faith-aligned suggestion for deepening their connection based on their responses",
    "Second actionable suggestion",
    "Third actionable suggestion"
  ]
}}"""

        message = anthropic_client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=8192,
            messages=[{"role": "user", "content": prompt}],
        )

        text = message.content[0].text
        text = re.sub(r"```json\s*", "", text)
        text = re.sub(r"```\s*", "", text)
        data = json.loads(text.strip())

        with conn, conn.cursor() as cur:
            cur.execute("SELECT id FROM analysis WHERE session_id = %s", (session_id,))
            existing = cur.fetchone()

            if existing:
                cur.execute(
                    """
                    UPDATE analysis SET
                        partner1_sentiment = %s, partner2_sentiment = %s,
                        couple_sentiment = %s, pop_culture_couple = %s,
                        pop_culture_justification = %s, connection_suggestions = %s
                    WHERE id = %s RETURNING *
                    """,
                    (
                        data["partner1Sentiment"], data["partner2Sentiment"],
                        data["coupleSentiment"], data["popCultureCouple"],
                        data["popCultureJustification"],
                        data["connectionSuggestions"],
                        existing["id"],
                    ),
                )
            else:
                cur.execute(
                    """
                    INSERT INTO analysis (session_id, partner1_sentiment, partner2_sentiment,
                        couple_sentiment, pop_culture_couple, pop_culture_justification,
                        connection_suggestions, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, NOW())
                    RETURNING *
                    """,
                    (
                        session_id,
                        data["partner1Sentiment"], data["partner2Sentiment"],
                        data["coupleSentiment"], data["popCultureCouple"],
                        data["popCultureJustification"],
                        data["connectionSuggestions"],
                    ),
                )
            row = cur.fetchone()
    finally:
        conn.close()

    return jsonify(format_analysis(row))


# ── Formatters ────────────────────────────────────────────────────────────────

def format_session(row):
    d = serialize(row)
    return {
        "id": d["id"],
        "partner1Name": d["partner1_name"],
        "partner2Name": d["partner2_name"],
        "currentQuestionIndex": d["current_question_index"],
        "completed": d["completed"],
        "createdAt": d["created_at"],
        "updatedAt": d["updated_at"],
    }


def format_order(row):
    d = serialize(row)
    return {
        "id": d["id"],
        "sessionId": d["session_id"],
        "sku": d["sku"],
        "productName": d["product_name"],
        "quantity": d["quantity"],
        "unitAmountCents": d["unit_amount_cents"],
        "currency": d["currency"],
        "status": d["status"],
        "shippingName": d["shipping_name"],
        "shippingAddress": d["shipping_address"],
        "customerEmail": d["customer_email"],
        "cjOrderId": d["cj_order_id"],
        "createdAt": d["created_at"],
        "updatedAt": d["updated_at"],
    }


def format_answer(row):
    d = serialize(row)
    return {
        "id": d["id"],
        "sessionId": d["session_id"],
        "questionIndex": d["question_index"],
        "partner": d["partner"],
        "answerText": d["answer_text"],
        "createdAt": d["created_at"],
    }


def format_analysis(row):
    d = serialize(row)
    return {
        "id": d["id"],
        "sessionId": d["session_id"],
        "partner1Sentiment": d["partner1_sentiment"],
        "partner2Sentiment": d["partner2_sentiment"],
        "coupleSentiment": d["couple_sentiment"],
        "popCultureCouple": d["pop_culture_couple"],
        "popCultureJustification": d["pop_culture_justification"],
        "connectionSuggestions": d["connection_suggestions"],
        "createdAt": d["created_at"],
    }


@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_spa(path):
    # Let all /api paths fall through to proper API routes or return 404.
    # This covers both bare "api" and "api/..." prefixes.
    if path == "api" or path.startswith("api/"):
        return jsonify({"error": "Not found"}), 404

    static_dir = app.static_folder
    if not static_dir or not os.path.isdir(static_dir):
        # Artifact mode: static files served by Replit's static handler, not Flask.
        return jsonify({"error": "Not found"}), 404

    # Serve the requested static asset, or fall back to index.html for SPA routing.
    try:
        if path:
            candidate = os.path.join(static_dir, path)
            if os.path.isfile(candidate):
                return send_from_directory(static_dir, path)
        return send_from_directory(static_dir, "index.html")
    except Exception:
        logging.exception("Error serving static file: %s", path)
        return jsonify({"error": "Not found"}), 404


if __name__ == "__main__":
    try:
        init_db()
    except Exception:
        logging.exception("Database initialization failed; starting web server anyway.")

    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
