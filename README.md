# Before We Say I Do

A React + Vite frontend served by a Python Flask backend. In production, the Flask app serves both:

- the JSON API under `/api/*`
- the built Vite frontend from `artifacts/before-we-say-i-do/dist/public`

That means the full app can run on any cloud server with **one start command**.

## Runtime requirements

Install these on your server or choose a cloud image that already includes them:

- Python 3.11+
- Node.js 24+
- pnpm
- PostgreSQL database reachable through `DATABASE_URL`

## Required environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string used by the Flask backend. |
| `PORT` | Usually set by cloud | Port for the web server. Defaults to `5000` if not set. |
| `HOST` | No | Bind host. Defaults to `0.0.0.0`. |
| `WEB_CONCURRENCY` | No | Gunicorn worker count. Defaults to `2`. |
| `ANTHROPIC_API_KEY` | For AI analysis | Standard Anthropic key for non-Replit deployments. |
| `AI_INTEGRATIONS_ANTHROPIC_API_KEY` | Replit only | Replit AI integration key alternative. |
| `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` | Replit only | Replit AI proxy base URL. |
| `SMTP_USER` / `SMTP_PASSWORD` | Optional | Enables waitlist notification email. |

Creating sessions only requires `DATABASE_URL`; AI analysis additionally requires an Anthropic key.

## Build command

Use this in your cloud provider's build step:

```bash
pip install -r requirements.txt && pnpm install --frozen-lockfile && pnpm run build:frontend
```

If your provider separates Python and Node installs, the important frontend build command is:

```bash
pnpm run build:frontend
```

## One command to start the full app

Use this as the cloud server start command:

```bash
pnpm run start
```

`pnpm run start` runs `scripts/start-app.sh`. The script checks that the Vite production bundle exists, builds it if needed, then starts Flask through Gunicorn:

```bash
python -m gunicorn --bind "${HOST:-0.0.0.0}:${PORT:-5000}" --workers "${WEB_CONCURRENCY:-2}" main:app
```

So backend and frontend are served by the same process and same public origin. API requests like `POST /api/sessions` go to Flask, while page routes like `/setup` or `/session/:id` fall back to the Vite `index.html`.

## Local production-style run

```bash
export DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DB_NAME"
pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm run build:frontend
pnpm run start
```

Open `http://localhost:5000` unless you set a different `PORT`.

## Smoke test session creation

After the app is running locally or deployed, verify the create-session API with:

```bash
pnpm run smoke:create-session -- http://localhost:5000
```

For a deployed server:

```bash
pnpm run smoke:create-session -- https://your-domain.example.com
```

You can also provide the URL through an environment variable:

```bash
LIVE_BASE_URL=https://your-domain.example.com pnpm run smoke:create-session
```

The smoke test fails if `/api/sessions` does not return 2xx JSON with a UUID `id`.

## Example cloud configuration

Most cloud hosts need only these values:

- **Build command:** `pip install -r requirements.txt && pnpm install --frozen-lockfile && pnpm run build:frontend`
- **Start command:** `pnpm run start`
- **Environment:** set `DATABASE_URL`, `ANTHROPIC_API_KEY` if AI analysis is needed, and any provider-specific `PORT` is usually supplied automatically.

This setup is not Replit-specific; Replit, Render, Railway, Fly.io, a VM, or a Docker host can all run the same start command as long as Python, Node, pnpm, and the environment variables above are available.
