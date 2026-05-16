"""Gunicorn entrypoint for the full Flask + Vite application."""

from app import app, init_db

# Ensure persisted-session routes have their tables before the first request.
init_db()

if __name__ == "__main__":
    import os

    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
