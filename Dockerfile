# syntax=docker/dockerfile:1

# Node version must match .nvmrc
ARG NODE_VERSION=24.23.0
# Debian release: trixie (Debian 13) for every stage. It carries the security
# fixes for zlib (CVE-2026-85091) and linux-pam (CVE-2025-6020) that the
# bookworm images lack. Keep build and runtime stages on the same release so
# native modules (better-sqlite3) are compiled against the glibc they run on.

# Full (non-slim) image: includes python3, make and g++, which better-sqlite3
# needs when it compiles from source. Used for build stages only; the runtime
# stage below is slim.
FROM node:${NODE_VERSION}-trixie AS base
# Pin pnpm to the version in package.json `packageManager`
RUN npm install -g pnpm@12.21.0 && pnpm --version
WORKDIR /app

# Install dependencies (cached until a manifest or the lockfile changes)
FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml .npmrc .pnpmfile.cjs ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY modules/identity/package.json modules/identity/
COPY modules/ledger/package.json modules/ledger/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile

# Compile TypeScript and build the web app (pnpm build also copies SQL migrations into dist
# and produces apps/web/dist)
FROM deps AS build
COPY tsconfig.json ./
COPY packages ./packages
COPY modules ./modules
COPY apps ./apps
RUN pnpm build

# Production-only node_modules and the API package, laid out for runtime
FROM build AS deploy
RUN pnpm --filter @capital-care/api deploy --prod /out

# Runtime image: no compiler, no pnpm, no dev dependencies
FROM node:${NODE_VERSION}-trixie-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DB_PATH=/app/data/capital-care.db \
    BACKUP_DIR=/app/backups \
    WEB_DIST_PATH=/app/public
WORKDIR /app
COPY --from=deploy /out ./
# Only the built static files of the web app; no web node_modules in the runtime image.
COPY --from=build /app/apps/web/dist ./public
RUN mkdir -p /app/data /app/backups && chown node:node /app/data /app/backups
# The runtime only needs the node binary. Remove the npm and corepack bundled
# with the base image: they are unused here and carry their own vulnerable
# dependencies (e.g. undici), which image scanners report.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
USER node
EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Apply pending migrations explicitly, then start the server.
# `exec` makes node PID 1's child replace sh so SIGTERM reaches the server.
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/main.js"]
