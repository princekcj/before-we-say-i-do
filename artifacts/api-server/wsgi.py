"""WSGI entrypoint for the Replit API artifact.

The artifact runner watches for the configured service port to open.  Running
Flask through Gunicorn gives the runner a production WSGI server to detect,
while still keeping database initialization non-blocking so a temporary DB
problem cannot prevent the process from binding port 8000.
"""

import logging

from app import app, init_db

try:
    init_db()
except Exception:
    logging.exception("Database initialization failed; starting web server anyway.")
