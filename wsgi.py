"""Workspace-root WSGI entrypoint for Replit/Gunicorn.

Some Replit artifact processes execute from the workspace root even when the
artifact config belongs to ``artifacts/api-server``.  The API artifact also has
its own ``wsgi.py`` for artifact-local execution, but this root entrypoint keeps
``gunicorn wsgi:app`` working from the workspace root as well.
"""

import logging

from app import app, init_db

try:
    init_db()
except Exception:
    logging.exception("Database initialization failed; starting web server anyway.")
