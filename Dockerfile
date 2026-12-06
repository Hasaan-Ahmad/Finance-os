# Finance OS image (web + worker + migrate share this image).
# NOTE: not yet verified by the maintainers — see README "Docker Compose (unverified)".

FROM node:24-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

# ── dependencies ─────────────────────────────────────────────────────────
FROM base AS deps
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# Placeholder URL so `prisma generate` can read prisma.config.ts at build time.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm ci --include=dev

# ── build ────────────────────────────────────────────────────────────────
FROM deps AS build
COPY . .
RUN npx prisma generate && npm run build

# ── runtime ──────────────────────────────────────────────────────────────
FROM base AS runtime
ENV NODE_ENV=production
RUN groupadd --system app && useradd --system --gid app --home /app app \
  && mkdir -p /data/files && chown -R app:app /data
COPY --from=build --chown=app:app /app ./
USER app
EXPOSE 3000
VOLUME ["/data"]
CMD ["npx", "next", "start", "-p", "3000", "-H", "0.0.0.0"]
