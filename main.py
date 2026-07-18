"""Gunicorn entrypoint for the full Flask + Vite application."""

import logging

from app import app, init_db

# Try to prepare persisted-session tables, but do not block the web server from
# binding its port when the database is temporarily unavailable during deploys.
try:
    init_db()
except Exception:
    logging.exception("Database initialization failed; starting web server anyway.")

if __name__ == "__main__":
    import os

    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
