"""Finds the Postgres connection string, whatever the host calls it.

Vercel's database integrations use different names (DATABASE_URL,
POSTGRES_URL) and add a prefix if one was typed when connecting, such as
STORAGE_URL.
"""

import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

# Settings added by some providers that psycopg2 refuses to connect with.
UNSUPPORTED_PARAMS = {"supa", "pgbouncer"}


def _clean(url):
    parts = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(parts.query) if k not in UNSUPPORTED_PARAMS]
    return urlunsplit(parts._replace(query=urlencode(query)))


def _rank(name):
    """Lower is better: standard names, then pooled, then direct connections."""
    if name == "DATABASE_URL":
        return (0, name)
    if name == "POSTGRES_URL":
        return (1, name)
    direct = any(tag in name for tag in ("UNPOOLED", "NON_POOLING", "NO_SSL", "PRISMA"))
    return (3 if direct else 2, name)


def find_database_url(env=os.environ):
    """Return (variable name, url), or (None, None)."""
    found = [
        name for name, value in env.items()
        if value.startswith(("postgres://", "postgresql://"))
    ]
    if env.get("DATABASE_URL") and "DATABASE_URL" not in found:
        found.append("DATABASE_URL")  # e.g. a "host=... dbname=..." string
    if not found:
        return None, None
    name = min(found, key=_rank)
    value = env[name]
    return name, _clean(value) if "://" in value else value
