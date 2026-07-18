"""Root entrypoint for the Flask API artifact.

Some deployment runners start the API artifact with `python app.py` from the
workspace root. The actual Flask application lives in `artifacts/api-server`, so
this module forwards that root-level command to the artifact app.
"""

import importlib.util
import os
import sys
from pathlib import Path


def find_api_server_app() -> tuple[Path, Path]:
    """Find the artifact Flask app from common Replit/Git checkout layouts."""

    candidates: list[Path] = []
    roots = [Path(__file__).resolve().parent, Path.cwd().resolve()]

    for root in roots:
        candidates.append(root / "artifacts" / "api-server" / "app.py")
        candidates.append(root / "before-we-say-i-do" / "artifacts" / "api-server" / "app.py")

        for parent in root.parents:
            candidates.append(parent / "artifacts" / "api-server" / "app.py")
            candidates.append(parent / "before-we-say-i-do" / "artifacts" / "api-server" / "app.py")

    for candidate in candidates:
        if candidate.is_file() and candidate.resolve() != Path(__file__).resolve():
            return candidate.parent, candidate

    searched = "\n".join(str(candidate) for candidate in candidates)
    raise RuntimeError(f"Unable to find API server app.py. Searched:\n{searched}")


API_SERVER_DIR, API_SERVER_APP = find_api_server_app()

# The artifact app imports sibling modules/dependencies relative to its folder.
if str(API_SERVER_DIR) not in sys.path:
    sys.path.insert(0, str(API_SERVER_DIR))

spec = importlib.util.spec_from_file_location("api_server_app", API_SERVER_APP)
if spec is None or spec.loader is None:
    raise RuntimeError(f"Unable to load API server app from {API_SERVER_APP}")

api_server_app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api_server_app)

app = api_server_app.app
init_db = api_server_app.init_db


if __name__ == "__main__":
    try:
        init_db()
    except Exception:
        import logging

        logging.exception("Database initialization failed; starting web server anyway.")

    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
