# MotoRide — Implementation Plan

> Status: **Proposal for review**. Each phase ends in a runnable, demoable state with its own exit criteria.

## Phase 1 — Foundation ✅ (2026-11-22)

- Next.js 15 + TS strict + Tailwind v4 + shadcn/ui, ESLint/Prettier, Vitest, Playwright.
- `docker-compose.yml`: `db` (postgis/postgis:16-3.4), `s3` (SeaweedFS), `mailpit`, `app` profile (dev runs the app on the host for fast reload).
- SQL migration runner + `0001_init.sql` (full schema from 02-database.md) + dev seed (2 users, sample routes).
- Auth: register, login, logout, forgot/reset password (Mailpit), session middleware, rate limiting.
- Profile & preferences pages, avatar upload (server re-encode → S3).
- App shell: dark-first theme tokens, bottom nav (mobile) / side nav (desktop), dashboard with empty states.
- PWA basics: manifest, icons, Serwist SW with app-shell precache, install prompt.

**Exit**: register → log in → edit profile → install the PWA on a phone.

*Delivered:* everything above, plus a read-only route overview (`/routes/[id]`) with the VIA/STOP timeline over seeded data.
Verified by 32 Vitest unit/integration tests (auth service against Postgres) and 6 Playwright e2e tests on the
production build (auth flows incl. emailed password reset, preferences, manifest, SW registration, offline fallback,
cache wipe on sign-out). Not yet verified: install on a physical phone.

## Phase 2 — Route Builder ✅ (2026-11-22)

- Valhalla in Docker with one regional OSM extract + elevation tiles (build script, cached volume).
- `RoutingProvider` (Valhalla), `GeocodingProvider` (Photon), `ElevationProvider`.
- MapLibre `MapView`, map style (dark + high-contrast light).
- Builder store (Zustand): add by search / tap on map / long-press, drag markers, reorder in timeline (dnd-kit), delete, VIA⇄STOP toggle, stop category/duration/notes.
- Debounced route computation (only when the waypoint list changes), alternatives display, distance/duration per leg, elevation profile chart with map hover sync.
- Persist routes (create/update with `version`), dashboard list, route details page, duplicate, archive, delete, search, collections.
- GPX import (rte/trk/wpt → waypoints; long tracks simplified into vias, user confirms) and export (rte with VIA/STOP in `<extensions>`, plus `trk` for devices that need geometry).

**Exit**: build a 5-waypoint route with VIAs and STOPs, save, reopen, export GPX and re-import identically.

*Delivered and verified* (Alps extract, self-hosted Valhalla 3.9.1): map builder (tap menu, search, drag, reorder, VIA⇄STOP,
stop details), live routing with alternatives for A→B, elevation profile, save/edit with optimistic versioning, details
page with map, duplicate/archive/delete/collections, dashboard search and filters, GPX import/export (Garmin-compatible).
Tests: 52 unit/integration, 9 Playwright e2e (phone viewport) incl. the exit criterion.
*Notes for Phase 3:* Valhalla still emits "You have arrived" maneuvers at the end of VIA (`break_through`) legs; the voice/
instruction layer must suppress them for VIA targets.

## Phase 3 — Navigation Engine ✅ (2026-11-22)

1. `lib/geo` + `lib/nav-engine` pure modules with unit tests, **before any UI**.
2. Simulated GPX fixtures and the scenario test suite (03-navigation-engine.md §10). Scenarios 1–4 green.
3. `GeoSource`: browser + simulator; FixFilter.
4. `navStore` + effect runner (IndexedDB persist, Wake Lock, speech, vibration, reroute via `/api/routing/reroute`).
5. Navigation UI: full-screen map, heading-up camera, maneuver banner, next waypoint/stop card, distance/ETA/speed strip, big PLAY/PAUSE/STOP controls, arrival/departure prompts, off-route banner.
6. Session sync to server via outbox.

**Exit**: all engine scenario tests pass; a simulated ride in the browser (`?sim=`) passes vias silently, stops at a STOP, recovers from a detour, survives pause/resume and a page reload.

*Delivered and verified:* pure reducer engine (`src/lib/nav-engine`), 17 simulated-ride scenario tests (acceptance
scenarios 1–4 incl. noisy GPS, off-road vias, out-and-back roads, poor accuracy, overshoot, offline reroute fallback,
randomised invariant checks), device + simulated GPS sources, IndexedDB persistence, server session sync, reroute
endpoint, full-screen navigation UI, voice prompts, wake lock. E2E (production build, real Valhalla): full simulated ride,
detour with live reroute, pause + reload + resume.
*Known issue for Phase 5:* the PWA test's offline revisit of a cached page is flaky (~1 in 4–8 runs); Phase 5 replaces
generic page caching with explicit offline data.

## Phase 4 — Sharing & Community ✅ (2026-11-22)

- Visibility (private/unlisted/public), share links (create/revoke/expire), share with named users.
- `/s/[token]` read-only view with full waypoint/geometry inspection; "Copy to my routes".
- Public explorer: text search, near-me, bbox ("search this area"), distance filters, sort; route cards with static preview.
- Public profiles. Reviews table stays dormant (future-ready).

**Exit**: Scenario 6 e2e test passes.

*Delivered and verified:* share dialog (visibility, links with copy permission + expiry + revoke + view counts, share
with named riders), `/s/[token]` page (viewable signed out, copy after sign-in, not indexed), Explore (text incl.
waypoint names, near me, "search this area", length chips, sort, map pins), public profiles `/u/[username]`, "Shared
with you" on the dashboard. Tests: 6 DB integration tests (links, expiry, permissions, copies, named shares, explore
filters, profile privacy) and 2 e2e (Scenario 6; private link → copy → revoke).
*Fixed on the way:* routes that run perfectly straight east–west/north–south couldn't be saved (bounding-box column was
Polygon-only; migration 0002).

## Phase 5 — PWA & Offline ✅ (2026-11-27)

- IndexedDB route cache + offline-first route reads; outbox for edits with conflict prompt.
- Self-hosted PMTiles tile server; "Download for offline" corridor prefetch with progress & storage quota display.
- Navigation recovery on cold start; catch-up logic on `visibilitychange`.
- Background Sync where available; `online`/focus fallback.

**Exit**: Scenario 5 e2e (Playwright offline mid-ride) passes; airplane-mode ride on a real phone with a downloaded route.

*Delivered and verified:* self-hosted Protomaps tiles (`go-pmtiles`, Alps extract 4.4 GB in `.data/tiles`, proxied
same-origin at `/tiles/…`; fonts and sprites self-hosted under `/map-assets`). "Save offline" on a route downloads the
route snapshot plus a corridor of tiles (wider at low zoom, ~1 km at z15) with progress, retries and a storage-quota
readout; `/saved` lists downloads and `/ride?route=…` rides them with no network, including cold start. One IndexedDB
database (`navSessions`, `offlineRoutes`, `outbox`); the outbox coalesces writes, flushes on `online`/focus and via
Background Sync, and shows a "keep mine / keep saved version" prompt on a 409. Offline route edits to an existing route
queue and sync. Tests: 82 unit/integration, 17 e2e (new: Scenario 5 mid-ride offline, cold start offline, offline edit
synced; the flaky PWA offline-revisit test is fixed).
*Still yours to do:* the airplane-mode ride on a real phone (needs the app served over HTTPS to the phone).
*Fixed on the way:* `bigint` columns failed JSON serialisation (now parsed as numbers); `/ride?route=…` missed the
precache because of its query string.

## Phase 6 — Polish ✅ (2026-11-28)

- Voice guidance tuning, language selection, units.
- Accessibility audit (contrast in sunlight mode, 56 px+ touch targets in nav mode, screen-reader labels outside nav mode).
- Performance (map layer budgets, bundle splitting, Lighthouse PWA ≥ 90).
- Real-world ride testing and threshold tuning using recorded `completion` data and event logs.
- Optional: ride recording (track chunks), ride history.

*Delivered and verified:* voice prompts in 5 languages (en/de/it/fr/es) and both unit systems, rendered on the
device from structured engine phrases; speed-scaled turn timing, chained close turns, no false "destination" prompts
at via points; voice language setting with a test button. Accessibility: axe (WCAG 2.1 AA) clean on every screen in
dark and sunlight modes (new `--primary-ink` text colour, darker light-mode waypoint colours, labels, zoom allowed in
navigation), navigation controls ≥ 56 px (map markers are labels, not buttons, while riding). Performance: MapLibre
no longer loaded on `/saved`; the route page paints a sketch and loads the map when idle (TBT 2.4 s → 0.4 s); install
banner no longer shifts the dashboard (CLS 0.2 → 0). Lighthouse (mobile, simulated): accessibility 100 and best
practices 100 on all measured pages, performance 88–95 except the route page (~75, map parse). Lighthouse 12 has no
PWA category any more; installability stays covered by the manifest e2e test. Ride recording and history (`/rides`,
track GPX, per-waypoint completion method, engine log); a finished ride opens its summary.
*Still to do with real rides:* threshold tuning needs recorded rides from the road (the tooling is in place).

## After Phase 6 — Spain, worldwide routing, deployment kit (2026-11-28)

- Home region switched from the Alps to Spain + Portugal + Andorra; routes elsewhere go to a worldwide Valhalla
  service (community server for testing, Stadia Maps for a SaaS).
- Map opens at the rider's location; clear "no map data here" outside the region.
- Invite-only sign-up + `create-user`; production compose with Caddy HTTPS, backups, migrations on start;
  `docs/05-deployment.md` with the VPS steps. Next: rent the VPS, deploy, ride, tune thresholds from recorded rides.

## Things I need from you before starting

| # | Question | My default if you don't mind |
|---|---|---|
| Q1 | **Riding region** for the local Valhalla + tile extract (it determines download/build size: a country ≈ 1–4 GB, a continent is much more). | One country/region you name, e.g. Spain or the Alps (Geofabrik extracts) |
| Q2 | **Routing hosting**: self-hosted Valhalla (free, needs ~4–8 GB RAM for a country) vs a hosted API (e.g. Stadia Maps' Valhalla — paid, no ops). | Self-hosted, adapter allows switching |
| Q3 | **Production target** (VPS + Docker Compose, Fly/Railway, AWS…). Only affects Phase 5–6 deployment docs. | VPS + Docker Compose behind Caddy |
| Q4 | **Email provider** for password recovery in production. | Any SMTP (Mailpit locally) |

## Risks

| Risk | Mitigation |
|---|---|
| iOS/Android stop GPS when the screen locks | Wake Lock + clear UX; catch-up logic; Capacitor wrapper path documented |
| Via detection thresholds wrong in the real world | All thresholds configurable; `completion` reason + event logs recorded for tuning; simulator with noise |
| Valhalla data build heavy on a laptop | Start with a small region; prebuilt tiles cached in a Docker volume |
| Map tile terms forbid offline caching | Self-host PMTiles; prefetch disabled for third-party sources |
| Scope creep | Phases are gated by exit criteria; community features stay minimal until navigation is solid |
