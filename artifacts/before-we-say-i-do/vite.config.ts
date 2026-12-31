import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";
import type { IncomingMessage, ServerResponse } from "http";
import type { Plugin } from "vite";

const isDev = process.env.NODE_ENV !== "production";
const isReplit = process.env.REPL_ID !== undefined;
const basePath = process.env.BASE_PATH || "/";
const apiProxyTarget =
  process.env.VITE_API_PROXY_TARGET ||
  process.env.API_PROXY_TARGET ||
  "http://localhost:8000";

function apiPreviewProxyPlugin(target: string): Plugin {
  return {
    name: "bwsid-api-preview-proxy",
    configurePreviewServer(server) {
      server.middlewares.use(
        async (req: IncomingMessage, res: ServerResponse, next) => {
          if (!req.url?.startsWith("/api")) {
            next();
            return;
          }

          const targetUrl = new URL(req.url, target);
          const headers = new Headers();
          for (const [key, value] of Object.entries(req.headers)) {
            if (key === "host" || key === "connection" || value === undefined) {
              continue;
            }
            if (Array.isArray(value)) {
              for (const item of value) {
                headers.append(key, item);
              }
            } else {
              headers.set(key, value);
            }
          }

          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

          try {
            const upstream = await fetch(targetUrl, {
              method: req.method,
              headers,
              body,
            });

            res.statusCode = upstream.status;
            res.statusMessage = upstream.statusText;
            upstream.headers.forEach((value, key) => {
              res.setHeader(key, value);
            });
            const responseBody = Buffer.from(await upstream.arrayBuffer());
            res.end(responseBody);
          } catch (error) {
            console.error(
              `Failed to proxy ${req.method} ${req.url} to ${targetUrl}`,
              error,
            );
            res.statusCode = 502;
            res.setHeader("content-type", "application/json; charset=utf-8");
            res.end(
              JSON.stringify({
                error: "API server is unavailable. Please try again.",
              }),
            );
          }
        },
      );
    },
  };
}

// Absolute addresses for social previews and structured data. Vercel provides
// the production domain at build time; SITE_URL overrides it.
function siteUrlPlugin(): Plugin {
  const domain = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const siteUrl = (
    process.env.SITE_URL || (domain ? `https://${domain}` : "")
  ).replace(/\/$/, "");
  return {
    name: "bwsid-site-url",
    transformIndexHtml: (html) => html.replaceAll("%SITE_URL%", siteUrl),
  };
}

const apiProxy = {
  "/api": {
    target: apiProxyTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  base: basePath,
  plugins: [
    react(),
    tailwindcss(),
    siteUrlPlugin(),
    apiPreviewProxyPlugin(apiProxyTarget),
    ...(isDev
      ? [(await import("@replit/vite-plugin-runtime-error-modal")).default()]
      : []),
    ...(isDev && isReplit
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer({
              root: path.resolve(import.meta.dirname, ".."),
            }),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "@assets": path.resolve(
        import.meta.dirname,
        "..",
        "..",
        "attached_assets",
      ),
    },
    dedupe: ["react", "react-dom"],
  },
  root: path.resolve(import.meta.dirname),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    port: Number(process.env.FRONTEND_PORT || 5000),
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: apiProxy,
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
  preview: {
    port: Number(process.env.FRONTEND_PORT || 5000),
    strictPort: true,
    host: "0.0.0.0",
    allowedHosts: true,
    proxy: apiProxy,
  },
});
