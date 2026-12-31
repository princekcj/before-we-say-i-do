# Before We Say I Do

A React + Vite frontend with a Python Flask backend. By default the app starts two local services:

- Vite frontend preview on port `5000`
- Flask/Gunicorn JSON API on port `8000`

The Vite server proxies `/api/*` to Flask, so the browser still talks to one frontend origin. A backward-compatible single-process mode is also available when you want Flask to serve the built frontend and API from the same port.

## Deploy to Vercel

`vercel.json` defines two [Vercel Services](https://vercel.com/docs/services): `web` (the React app, served as static files) and `api` (Flask, via `api/index.py`).

1. Import the repository in Vercel and leave the Root Directory as the repository root and use the **Services** preset. The build settings come from `vercel.json`.
2. Add a Postgres database and set its **pooled** connection string as `DATABASE_URL`. Tables are created automatically.
3. Add the environment variables below, then deploy. Redeploy after changing any of them.

| Variable | Needed for |
| --- | --- |
| `DATABASE_URL` | Sessions, answers, waitlist, orders (`POSTGRES_URL` or a prefixed name also works) |
| `SITE_URL` | Your public address, for the sitemap and search tags (optional on Vercel) |
| `ANTHROPIC_API_KEY` | AI reflections |
| `CJ_DROPSHIPPING_API_KEY`, `CJ_GIFT_PRODUCT_IDS` | Gift shop products and ordering |
| `CJ_AUTO_PAY` | Optional. `true` pays each CJ order from your CJ balance. Otherwise orders are created unpaid for you to pay in CJ |
| `CJ_SANDBOX` | Optional. `true` creates CJ sandbox (test) orders |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Gift checkout |
| `SMTP_USER`, `SMTP_PASSWORD` | Waitlist notification email |

For checkout, add a Stripe webhook for `checkout.session.completed` pointing at `https://YOUR-DOMAIN/api/stripe/webhook`, and use its signing secret as `STRIPE_WEBHOOK_SECRET`.

## Runtime requirements

Install these on your server or choose a cloud image that already includes them:

- Python 3.11+
- Node.js 24+
- pnpm
- PostgreSQL database reachable through `DATABASE_URL`

## Required environment variables

| Variable                             | Required                     | Description                                                                                                                                   |
| ------------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                       | Yes                          | PostgreSQL connection string used by the Flask backend.                                                                                       |
| `API_PORT`                           | No                           | Flask/Gunicorn API port in split mode. Defaults to `8000`.                                                                                    |
| `FRONTEND_PORT`                      | No                           | Vite frontend port in split mode. Defaults to `5000`.                                                                                         |
| `VITE_API_PROXY_TARGET`              | No                           | Frontend proxy target for `/api/*`. Defaults to `http://127.0.0.1:${API_PORT}` from the start script, or `http://localhost:8000` in raw Vite. |
| `START_MODE`                         | No                           | `split` starts frontend and API on separate ports. `single` serves everything from Flask. Defaults to `split`.                                |
| `PORT`                               | Single mode / cloud fallback | Port for the single Flask web server when `START_MODE=single`. Defaults to `8000` if not set.                                                 |
| `HOST`                               | No                           | Bind host. Defaults to `0.0.0.0`.                                                                                                             |
| `WEB_CONCURRENCY`                    | No                           | Gunicorn worker count. Defaults to `2`.                                                                                                       |
| `ANTHROPIC_API_KEY`                  | For AI analysis              | Standard Anthropic key for non-Replit deployments.                                                                                            |
| `AI_INTEGRATIONS_ANTHROPIC_API_KEY`  | Replit only                  | Replit AI integration key alternative.                                                                                                        |
| `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` | Replit only                  | Replit AI proxy base URL.                                                                                                                     |
| `SMTP_USER` / `SMTP_PASSWORD`        | Optional                     | Enables waitlist notification email.                                                                                                          |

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

Use this as the cloud server start command when you want separate frontend and backend ports:

```bash
pnpm run start
```

`pnpm run start` runs `scripts/start-app.sh` with `START_MODE=split` by default. The script checks that the Vite production bundle exists, builds it if needed, then starts both services:

```bash
python -m gunicorn --bind "${HOST:-0.0.0.0}:${API_PORT:-8000}" --workers "${WEB_CONCURRENCY:-2}" main:app
pnpm --filter @workspace/before-we-say-i-do exec vite preview --host "${HOST:-0.0.0.0}" --port "${FRONTEND_PORT:-5000}" --strictPort
```

Open the frontend on port `5000`; Vite proxies API requests like `POST /api/sessions` to Flask on port `8000`. This keeps the API private to the workspace while the frontend is the browser-facing service.

If a host only supports one public port, use the backward-compatible single-port mode:

```bash
START_MODE=single pnpm run start
```

In single mode, Flask serves both `/api/*` and the built frontend from `artifacts/before-we-say-i-do/dist/public`.

## Local production-style run

```bash
export DATABASE_URL="postgresql://USER:PASSWORD@HOST:5432/DB_NAME"
pip install -r requirements.txt
pnpm install --frozen-lockfile
pnpm run build:frontend
pnpm run start
```

Open `http://localhost:5000` for the frontend. The API listens at `http://localhost:8000` and is proxied by Vite for `/api/*` requests.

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
