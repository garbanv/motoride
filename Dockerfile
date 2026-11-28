# syntax=docker/dockerfile:1
# Production image (Next.js standalone output).
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are compiled into the browser bundle, so they are build arguments.
ARG NEXT_PUBLIC_MAP_SOURCE=self
ARG NEXT_PUBLIC_MAP_TILESET=iberia
ARG NEXT_PUBLIC_MAP_COVERAGE="-9.8,35.1,4.6,44.0;-18.4,27.5,-13.2,29.6"
ARG NEXT_PUBLIC_MAP_COVERAGE_NAME="Spain and Portugal"
ARG NEXT_PUBLIC_REGISTRATION=closed
# Where the app proxies /tiles to. Compiled into the routing table at build time (Next.js rewrites),
# so it is a build argument too. "tiles" is the tile server's service name in both compose files.
ARG TILES_URL=http://tiles:8080
ENV NEXT_TELEMETRY_DISABLED=1 \
    TILES_URL=$TILES_URL \
    NEXT_PUBLIC_MAP_SOURCE=$NEXT_PUBLIC_MAP_SOURCE \
    NEXT_PUBLIC_MAP_TILESET=$NEXT_PUBLIC_MAP_TILESET \
    NEXT_PUBLIC_MAP_COVERAGE=$NEXT_PUBLIC_MAP_COVERAGE \
    NEXT_PUBLIC_MAP_COVERAGE_NAME=$NEXT_PUBLIC_MAP_COVERAGE_NAME \
    NEXT_PUBLIC_REGISTRATION=$NEXT_PUBLIC_REGISTRATION
RUN npm run build && node scripts/build-tools.mjs

FROM node:22-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
RUN useradd --system --uid 1001 nextjs
COPY --from=build /app/public ./public
COPY --from=build --chown=nextjs /app/.next/standalone ./
COPY --from=build --chown=nextjs /app/.next/static ./.next/static
# The service-worker route bundles src/sw/sw.ts at runtime with esbuild.
COPY --from=build /app/src/sw ./src/sw
COPY --from=build /app/tsconfig.json ./tsconfig.json
COPY --from=build /app/node_modules/serwist ./node_modules/serwist
COPY --from=build /app/node_modules/@serwist ./node_modules/@serwist
COPY --from=build /app/node_modules/idb ./node_modules/idb
COPY --from=build /app/node_modules/esbuild ./node_modules/esbuild
COPY --from=build /app/node_modules/@esbuild ./node_modules/@esbuild
# Ops scripts (bundled JS) + SQL migrations, run by the entrypoint on every start.
COPY --from=build /app/db ./db
COPY --from=build /app/dist-tools ./tools
COPY docker/entrypoint.sh ./entrypoint.sh
USER nextjs
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:3000/offline').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["./entrypoint.sh"]
