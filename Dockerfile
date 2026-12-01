# syntax=docker/dockerfile:1

# ─── Compilación ──────────────────────────────────────────────────────────────
FROM oven/bun:1.4 AS build
WORKDIR /app

# Primero solo los manifiestos, para aprovechar la caché de dependencias.
COPY package.json bun.lock ./
COPY apps/web/package.json apps/web/
COPY apps/server/package.json apps/server/
COPY packages/shared/package.json packages/shared/
COPY packages/crypto/package.json packages/crypto/
RUN bun install --frozen-lockfile

COPY . .
RUN bun run --filter @diet/web build \
 && bun run --filter @diet/server build

# ─── Servidor de sincronización y avisos ─────────────────────────────────────
FROM oven/bun:1.4-slim AS server
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    DB_PATH=/data/diet.sqlite
RUN mkdir -p /data && chown bun:bun /data
COPY --from=build /app/apps/server/dist/index.js ./index.js
USER bun
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD bun -e "fetch('http://localhost:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "index.js"]

# ─── Web estática + HTTPS (Caddy) ────────────────────────────────────────────
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv
