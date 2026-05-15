import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "artifacts", "api-server"))

from app import app, init_db

init_db()

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    app.run(host="0.0.0.0", port=port, debug=False)
