# MotoRide

Motorcycle route planning & navigation PWA. Via points that complete themselves as you ride past, real stops that never get skipped.

Design docs: [architecture](docs/01-architecture.md) · [database](docs/02-database.md) · [navigation engine](docs/03-navigation-engine.md) · [implementation plan](docs/04-implementation-plan.md) · [deployment](docs/05-deployment.md)

**Status:** Phases 1–6 implemented (foundation, route builder, navigation engine, sharing & discovery, offline, polish). Home region: Spain and Portugal; routes elsewhere use a worldwide routing service. Ready to deploy on one VPS, either plain Docker Compose with Caddy or with Coolify ([guide](docs/05-deployment.md)). Next: real rides to tune the engine's thresholds.

## Quick start

Requirements: Node 22+, Docker.

```bash
cp .env.example .env.local
docker compose up -d          # Postgres+PostGIS :5441, S3 :9100, Mailpit :8026, Valhalla :8002, tiles :8090
npm install
npm run db:migrate
npm run db:seed               # demo users + sample routes
npm run storage:init          # creates the media bucket
npm run dev                   # http://localhost:3010
```

Create an account when sign-up is closed (`NEXT_PUBLIC_REGISTRATION=closed`): `npm run user:create -- --username marta --email marta@example.com --name Marta`.

### Map + routing data (home region)

The app has a **home region** (now Spain + Portugal + Andorra, incl. the islands) with its own map tiles and
routing engine, both built from OpenStreetMap by one script:

```bash
scripts/data/build-region.sh iberia     # ~3 GB map file + ~4 GB routing data into .data/, ~1 h
docker compose restart tiles valhalla
```

- **Map tiles** (`.data/tiles/iberia.pmtiles`) are cut from the newest Protomaps world build, served by the `tiles`
  container and proxied by the app at `/tiles/…`, so they can be saved for offline rides. Outside the region the map
  says there's no map data there.
- **Routing** (`.data/valhalla`) is Valhalla with motorcycle costing, built inside a Docker volume (fast even on a USB
  disk) and swapped in when done (the previous data stays in `.data/valhalla.old`).
- **Routes outside the region** go to `VALHALLA_FALLBACK_URL` automatically: the free FOSSGIS community server for
  personal use, Stadia Maps (same API, with a key) for a commercial service. Empty = refuse such routes.
- The covered area is set with `NEXT_PUBLIC_MAP_COVERAGE` / `NEXT_PUBLIC_MAP_COVERAGE_NAME`; add regions to the
  build script (a Geofabrik extract + an area file).

Fonts and icons are fetched once into `public/map-assets` by `scripts/fetch-map-assets.mjs` (before `dev`/`build`).
Set `NEXT_PUBLIC_MAP_SOURCE=openfreemap` to use public OpenFreeMap styles instead (worldwide, no offline downloads).

Dev accounts (from `scripts/seed.ts`): `rider` / `friend`, password `motoride-dev`.
Password-reset emails land in Mailpit: http://localhost:8026.

## Scripts

| Script | |
|---|---|
| `npm run dev` | Next.js dev server on :3010 (service worker disabled; set `NEXT_PUBLIC_ENABLE_SW_DEV=true` to enable) |
| `npm run build` / `npm start` | Production build / server on :3010 |
| `npm run typecheck` | App + service worker TypeScript checks |
| `npm run lint` | ESLint |
| `npm test` | Vitest: unit + DB integration tests (uses a separate `motoride_test` database, created automatically) |
| `npm run test:e2e` | Playwright against the production build on :3002 (run `npm run build` first) |
| `npm run db:migrate` · `db:reset` · `db:seed` | Plain-SQL migrations in `db/migrations` |
| `npm run user:create` | Create an account (for invite-only sign-up) |
| `scripts/data/build-region.sh` | Build map + routing data for a region |
| `scripts/deploy/push.sh` | Upload to the VPS and restart (see [deployment](docs/05-deployment.md)) |

## Layout

```
db/migrations/        SQL migrations (no ORM)
scripts/              migrate, seed, storage-init, generate-icons
src/app/              routes: (marketing) landing, (auth) screens, (app) signed-in shell, api/*
src/server/           server-only: db client, repositories (raw SQL), services, auth, providers
src/features/         feature UI (auth forms, settings)
src/components/       shared UI (shadcn/ui in components/ui)
src/lib/              shared client/server code (validation, formatting, API client)
src/sw/sw.ts          service worker (Serwist), served at /serwist/sw.js
tests/                unit, integration, e2e
```

## Notes

- **Next.js 16 with Cache Components.** Anything reading cookies or URL params must render inside `<Suspense>`; see `node_modules/next/dist/docs/` for the version-matched docs.
- **Object storage** is any S3-compatible service. Dev uses SeaweedFS because MinIO no longer publishes public images.
- **The in-app preview browser of the Claude desktop app blocks service workers**; use a regular browser or the Playwright suite to test PWA behaviour.

## Trying navigation at a desk

Open any saved route, press **Ride**, or go straight to a simulated ride:

```
http://localhost:3010/navigate/<routeId>?sim=route&speed=20     # ride the route at 20×
http://localhost:3010/navigate/<routeId>?sim=detour&speed=20    # leave the road after the 2nd via point
```

Real GPS is used when `sim` is absent. Keep the screen on: browsers cannot track location with the screen off.

## Offline

On a route page choose **Save offline**: the route, your riding settings and the map corridor (~3 km either side,
more detail near the road) are stored on the device. **Saved on this device** (`/saved`) and **Ride**
(`/ride?route=<id>`) open with no network at all. Rides and route edits made offline are kept in an outbox and synced
when the connection returns (Background Sync on Chromium; on reconnect/focus elsewhere).

## Voice, rides and accessibility

- **Voice guidance** speaks English, Deutsch, Italiano, Français or Español (Settings → Voice language, with a test
  button) and follows your units. Turn prompts come ~30 s and ~7 s before each turn, scaled by speed; two turns close
  together are spoken as one. The screens themselves are English.
- **Rides** (`/rides`): every ride records a thinned GPS track (uploaded in chunks with the session sync, kept on the
  device while offline). A ride shows what you rode over the plan, how each waypoint completed (passed on the line,
  nearby, caught up, confirmed, skipped) and the engine's event log, and exports the track as GPX. That completion
  data is what to look at when tuning `src/lib/nav-engine/config.ts` after real rides.
- **Checks:** `tests/e2e/a11y.spec.ts` runs axe (WCAG 2.1 AA) on every screen in both themes and asserts navigation
  controls are at least 56 px.

