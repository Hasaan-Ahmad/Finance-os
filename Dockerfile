# Finance OS image. One image serves three roles (see docker-compose.yml):
#   app     -> web server (default command)
#   worker  -> background jobs   (node_modules/.bin/tsx src/worker/main.ts)
#   migrate -> schema migrations (node_modules/.bin/prisma migrate deploy)

FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# OpenSSL is required by Prisma's migration engine.
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# ── dependencies ─────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Placeholder so `prisma generate` (postinstall) can read prisma.config.ts.
# Not used at runtime; the real DATABASE_URL comes from docker-compose.yml.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm ci

# ── build ────────────────────────────────────────────────────────────────
FROM deps AS build
COPY . .
RUN node_modules/.bin/prisma generate && npm run build

# ── runtime ──────────────────────────────────────────────────────────────
FROM base AS runtime
ENV NODE_ENV=production \
    STORAGE_LOCAL_PATH=/data/files
RUN groupadd --system app \
  && useradd --system --gid app --home-dir /app app \
  && mkdir -p /data/files \
  && chown -R app:app /data /app
COPY --from=build --chown=app:app /app ./
USER app
EXPOSE 3000
VOLUME ["/data"]
CMD ["node_modules/.bin/next", "start", "-p", "3000", "-H", "0.0.0.0"]
