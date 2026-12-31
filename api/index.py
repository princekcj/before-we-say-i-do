"""Vercel entrypoint: exposes the Flask app in artifacts/api-server as one function."""

import logging
import sys
from pathlib import Path

API_SERVER_DIR = Path(__file__).resolve().parent.parent / "artifacts" / "api-server"
sys.path.insert(0, str(API_SERVER_DIR))

from app import app, init_db  # noqa: E402  (artifacts/api-server/app.py)

# Create or migrate tables on cold start. A database problem must not stop the
# function from loading, so that routes which don't need it keep working.
try:
    init_db()
except Exception:
    logging.exception("Database initialization failed; continuing without it.")
