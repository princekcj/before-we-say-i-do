"""Root entrypoint for the Flask API artifact.

Some deployment runners start the API artifact with `python app.py` from the
workspace root. The actual Flask application lives in `artifacts/api-server`, so
this module forwards that root-level command to the artifact app.
"""

import importlib.util
import os
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
API_SERVER_DIR = ROOT_DIR / "artifacts" / "api-server"
API_SERVER_APP = API_SERVER_DIR / "app.py"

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
    init_db()
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
