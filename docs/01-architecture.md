# MotoRide — System Architecture

> Status: **Proposal for review** · 2026-11-22
> Companion docs: [02-database.md](02-database.md) · [03-navigation-engine.md](03-navigation-engine.md) · [04-implementation-plan.md](04-implementation-plan.md)

## 1. Guiding decisions

| # | Decision | Why |
|---|----------|-----|
| D1 | **One Next.js app** (App Router, TS) serving UI + REST API route handlers. No separate backend service in v1. | One deployable, shared types. The API is plain HTTP + JSON, so it can be split out later without changing clients. |
| D2 | **Navigation engine is a pure TypeScript module** (`src/lib/nav-engine`) with no React, DOM, network or timers. `(state, event) → { state, effects }`. | Deterministic, unit-testable with simulated GPS tracks, replayable from logs, and safe to run anywhere (main thread, worker, tests). |
| D3 | **GPS tracking, route progression and rerouting are three separate layers.** | GPS keeps running while paused; progression only advances when NAVIGATING; rerouting is an effect the engine *requests*, never something it does itself. |
| D4 | **Routing behind a `RoutingProvider` interface.** Default implementation: **Valhalla** (self-hosted in Docker). | Valhalla has a native `motorcycle` costing model (with `use_highways`, `use_trails` for twisty roads) and, crucially, distinguishes location types: `break` (a real stop) vs `break_through` (pass-through: no stop, no U-turn, but still a leg boundary). That maps 1:1 to our STOP/VIA model, so the router never generates "you have arrived" at a via point. OSRM / GraphHopper / Stadia (hosted Valhalla) can be added as other implementations. |
| D5 | **Plain SQL, no ORM.** `postgres` (porsager) driver with tagged-template parameterized queries; hand-written `.sql` migrations run by a ~60-line runner. Repository modules per aggregate. | Requested; also PostGIS functions are first-class in raw SQL. |
| D6 | **Custom session auth**: Argon2id password hashes, opaque 256-bit session tokens in an `HttpOnly; Secure; SameSite=Lax` cookie, only the SHA-256 of the token stored in DB. | Full control, no adapter layer, easy revocation ("log out everywhere"). |
| D7 | **Local-first navigation.** The active route snapshot and engine state live in IndexedDB; the server is a sync target, not a dependency. | Scenario 5 (connectivity loss) must work with zero network. |
| D8 | **Self-hosted vector tiles** (Protomaps PMTiles, served as `z/x/y` by a tile server) for production. | Third-party tile providers (incl. tile.openstreetmap.org) forbid bulk/offline prefetching. Owning the tiles is the only clean way to precache a route corridor. Dev can use OpenFreeMap with prefetching disabled. |
| D9 | **Serwist** (`@serwist/turbopack`) for the service worker. | Maintained successor of next-pwa; the Turbopack variant bundles the worker via a route handler. |

## 2. High-level diagram

```
┌─────────────────────────────── Browser / installed PWA ───────────────────────────────┐
│                                                                                        │
│  UI (React, shadcn/ui, Tailwind)        Map (MapLibre GL JS)                            │
│        │                                     ▲                                          │
│        ▼                                     │ route, markers, rider position           │
│  Zustand stores ── navStore ─────────────────┤                                          │
│        │              │  dispatch(event)                                                │
│        │              ▼                                                                 │
│        │     ┌──────────────────┐  effects   ┌────────────────────────┐                 │
│        │     │  nav-engine      │──────────▶ │ Effect runner          │                 │
│        │     │  (pure reducer)  │            │  • persist snapshot    │──▶ IndexedDB    │
│        │     └──────────────────┘            │  • request reroute     │──▶ /api/routing │
│        │              ▲                      │  • announce (voice)    │──▶ SpeechSynth  │
│        │              │ GPS_FIX events       │  • notify / vibrate    │                 │
│        │     ┌──────────────────┐            │  • sync session        │──▶ Outbox       │
│        │     │ GeoSource        │            └────────────────────────┘                 │
│        │     │  browser | sim   │  (watchPosition, Wake Lock, visibility handling)      │
│        │     └──────────────────┘                                                       │
│        ▼                                                                                │
│  Data layer: fetch + IndexedDB cache (routes) + Outbox (pending writes)                 │
│                                                                                        │
│  Service worker (Serwist): app shell precache · route API stale-while-revalidate ·     │
│  tile/glyph/sprite cache-first · Background Sync where supported                       │
└───────────────────────────────────────┬────────────────────────────────────────────────┘
                                        │ HTTPS (JSON)
┌───────────────────────────────────────▼────────────────────────────────────────────────┐
│ Next.js server                                                                          │
│  Route handlers /api/*  →  services (auth, routes, sharing, navigation-sync, media)     │
│                         →  repositories (raw SQL)                                       │
│  Provider adapters:  RoutingProvider · GeocodingProvider · ElevationProvider ·          │
│                      ObjectStorage · Mailer                                             │
└──────┬──────────────┬───────────────┬───────────────┬────────────────┬─────────────────┘
       ▼              ▼               ▼               ▼                ▼
  PostgreSQL 16   Valhalla        Photon/Nominatim  S3-compatible    SMTP
  + PostGIS 3.4   (route, height) (geocoding)       (MinIO in dev)   (Mailpit in dev)
                                                                  Tile server (PMTiles)
```

## 3. Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, **Cache Components + Partial Prerendering**), React 19, TypeScript strict |
| Styling / UI | Tailwind CSS v4, shadcn/ui (Radix), lucide icons, dark-first theme tokens |
| Map | MapLibre GL JS 5, own style JSON (dark + light "sunlight" high-contrast) |
| Client state | Zustand (navigation, builder); TanStack Query for server data |
| Validation | Zod (shared between client and route handlers) |
| DB | PostgreSQL 16 + PostGIS 3.4, `postgres` driver, SQL migrations |
| Auth | Custom sessions, `@node-rs/argon2`, rate limiting on auth endpoints |
| Storage | S3 API (`@aws-sdk/client-s3`); SeaweedFS locally (MinIO stopped publishing images). Avatars upload through the server (sharp re-encode, metadata stripped); presigned PUTs reserved for large route media |
| Routing | Valhalla (`motorcycle` costing) via `RoutingProvider` |
| Geocoding | Photon (OSM-based, autocomplete-friendly) via `GeocodingProvider`; Nominatim adapter as fallback |
| Elevation | Valhalla `/height` (SRTM tiles) via `ElevationProvider` |
| PWA | Serwist (`@serwist/turbopack`, worker in `src/sw/sw.ts`, served at `/serwist/sw.js`), Web App Manifest, `idb` for IndexedDB (Phase 5) |
| Voice | Web Speech API (`speechSynthesis`) — works offline with on-device voices |
| Tests | Vitest (engine + services), Playwright (e2e with mocked geolocation & offline mode) |
| Infra | Docker Compose: `db`, `s3`, `mailpit` (+ `app` profile); `valhalla`, `tiles`, optional `photon` added in Phases 2/5 |

## 4. Source layout

```
motoride/
├─ docker-compose.yml
├─ db/
│  ├─ migrations/0001_init.sql …
│  └─ seed/dev.sql
├─ scripts/migrate.ts
├─ src/
│  ├─ app/
│  │  ├─ (marketing)/page.tsx                 Landing
│  │  ├─ (auth)/login|register|forgot-password|reset-password
│  │  ├─ (app)/dashboard
│  │  ├─ (app)/routes/new                     Route builder
│  │  ├─ (app)/routes/[id]                    Route details
│  │  ├─ (app)/routes/[id]/edit               Route builder (edit)
│  │  ├─ (app)/navigate/[id]                  Navigation mode (full-screen, client-only)
│  │  ├─ (app)/explore                        Public route explorer
│  │  ├─ (app)/u/[username]                   Profile
│  │  ├─ (app)/settings
│  │  ├─ s/[token]                            Shared-link entry
│  │  ├─ api/…                                Route handlers (see §6)
│  │  ├─ manifest.ts · sw.ts
│  ├─ server/                                 Server-only (import 'server-only')
│  │  ├─ db/ (client, tx helper, migrate)
│  │  ├─ repositories/ users, sessions, routes, waypoints, shares, collections, navigation
│  │  ├─ services/ auth, routes, sharing, media, navigation-sync
│  │  └─ providers/ routing/{types,valhalla}.ts, geocoding/, elevation/, storage/, mailer/
│  ├─ lib/
│  │  ├─ nav-engine/      ★ pure: types, geo, matcher, detectors, reducer, config
│  │  ├─ gps/             GeoSource: browser, simulated (GPX replay, speed multiplier)
│  │  ├─ gpx/             parse / serialize (GPX 1.1: rte, trk, wpt + extensions for VIA/STOP)
│  │  ├─ geo/             polyline decode, haversine, bearings (shared client/server)
│  │  └─ offline/         idb schema, outbox, sync, tile prefetch
│  ├─ features/
│  │  ├─ builder/         store, timeline, waypoint editor, map interactions
│  │  ├─ navigation/      navStore (wraps engine), effect runner, HUD, controls
│  │  └─ …
│  └─ components/ui/      shadcn
└─ tests/
   ├─ fixtures/tracks/*.gpx        simulated rides per acceptance scenario
   ├─ unit/nav-engine/*.test.ts
   └─ e2e/*.spec.ts
```

## 5. Provider abstraction

```ts
// src/server/providers/routing/types.ts
export type RoutingLocation = {
  lat: number; lng: number;
  kind: 'break' | 'through';          // STOP/START/DEST → break, VIA → through
  heading?: number;                    // used for reroutes: start in direction of travel
  radiusMeters?: number;
};
export type RoutingOptions = {
  profile: 'motorcycle';
  avoidHighways?: number;   // 0..1
  avoidTolls?: boolean;
  avoidFerries?: boolean;
  curvy?: number;           // 0..1 preference for twisty / minor roads
  alternates?: number;
  language?: string;
};
export type RouteLeg = {
  fromIndex: number; toIndex: number;
  distanceM: number; durationS: number;
  geometry: [number, number][];        // [lng, lat]
  maneuvers: Maneuver[];               // turn-by-turn, stored → works offline
};
export type ComputedRoute = {
  provider: string; computedAt: string;
  distanceM: number; durationS: number;
  geometry: [number, number][];
  legs: RouteLeg[];                    // one per consecutive pair of locations (incl. VIA)
  snapped: { lat: number; lng: number }[];
};
export interface RoutingProvider {
  readonly id: string;
  route(locations: RoutingLocation[], opts: RoutingOptions): Promise<ComputedRoute[]>; // [0]=main, rest=alternatives
}
```

Notes:
- Valhalla returns legs only between `break` locations. The adapter splits legs at `through` points using the snapped positions so that every waypoint has an exact **along-route offset** (`route_offset_m`). The navigation engine relies on this.
- `GeocodingProvider` (`search`, `reverse`), `ElevationProvider` (`profile(geometry) → [distM, elevM][]`), `ObjectStorage` (`presignPut`, `publicUrl`, `delete`), `Mailer` (`send`) follow the same pattern.
- All provider calls go through our server (`/api/routing`, `/api/geocode`): keys stay server-side, we can cache, rate-limit and swap providers without client changes.

## 6. API surface (REST, JSON)

| Method & path | Purpose |
|---|---|
| `POST /api/auth/register` · `login` · `logout` · `forgot-password` · `reset-password` | Auth |
| `GET/PATCH /api/me` · `GET/PATCH /api/me/preferences` · `POST /api/me/avatar` (presign) | Profile |
| `GET /api/routes?q=&collection=&archived=` · `POST /api/routes` | List/search own routes, create |
| `GET/PUT/DELETE /api/routes/:id` | Read (visibility-checked), replace (optimistic `version`), delete |
| `POST /api/routes/:id/duplicate` · `POST /api/routes/:id/archive` | Copy into caller's account, archive/unarchive |
| `GET /api/routes/:id/gpx` · `POST /api/routes/import/gpx` | GPX export/import |
| `POST /api/routes/:id/shares` · `DELETE /api/shares/:id` · `GET /api/shared/:token` | Share links |
| `GET /api/explore?q=&bbox=&near=&minKm=&maxKm=&sort=` | Public discovery (PostGIS) |
| `GET/POST /api/collections`, `PUT/DELETE /api/collections/:id/routes/:routeId` | Collections |
| `POST /api/routing/compute` | Compute route for an ordered list of waypoints (builder) |
| `POST /api/routing/reroute` | Reroute from current position to target(s) (navigation) |
| `GET /api/geocode?q=` · `GET /api/geocode/reverse?lat=&lng=` | Search |
| `POST /api/navigation/sessions` · `PUT /api/navigation/sessions/:id` (idempotent snapshot upsert) | Navigation sync |

Writes from the client that can happen offline (navigation session sync, route edits) carry a client-generated UUID and a monotonic `client_seq`, so replays from the outbox are idempotent.

## 7. Auth & security

- Argon2id (m=19 MiB, t=2, p=1 — OWASP baseline). Login/forgot endpoints rate-limited per IP + per account (Postgres-backed counter table in v1; Redis later if needed).
- Session: 30-day sliding expiry, rotated on login and password change; `last_seen_at` updated at most every 5 min.
- Password reset: single-use random token, SHA-256 stored, 30-min TTL, all sessions revoked on reset. Responses never reveal whether an email exists.
- CSRF: `SameSite=Lax` cookie + `Origin` header check on all mutating route handlers.
- Authorization is enforced in SQL (`WHERE owner_id = $user OR visibility = 'public' …`), in one place per repository function.
- Uploads: presigned PUT with content-type + size limits; images re-encoded server-side (sharp) to strip EXIF GPS of the *home* location — important for riders.
- GPX import: XML parsed with entity expansion disabled, size cap (5 MB), point cap.

## 8. PWA, offline & device limitations

**Caching strategy (service worker)**

| Resource | Strategy |
|---|---|
| App shell, JS/CSS, fonts, icons | Precache (versioned) |
| `/api/routes/:id`, own route list | Network-first → IndexedDB fallback (the app reads IndexedDB directly too) |
| Map style, glyphs, sprites | Cache-first, long TTL |
| Vector tiles (self-hosted source only) | Cache-first, LRU-capped (~300 MB, configurable); explicit **"Download for offline"** prefetches a corridor (route buffered by ~3 km, z8–z15) |
| Routing / geocoding | Network-only (failures surface as "offline" states) |

**Local persistence (IndexedDB)**: `routes` (full snapshot incl. legs, maneuvers, elevation), `navSessions` (engine snapshot, written on every state transition + throttled every 5 s), `outbox` (pending writes), `tilesIndex`.

**Sync**: Outbox flushed on `online`, on app focus, every 30 s while online, and via Background Sync where supported (Chromium). Conflict rule: for navigation sessions the device is authoritative (last `client_seq` wins); for route edits, optimistic concurrency on `routes.version` with a "your copy vs. server copy" prompt.

**Honest platform limits (designed for, not hidden):**
- A web app cannot reliably track GPS with the screen off or the app backgrounded. iOS suspends the page; Android Chrome throttles and may stop `watchPosition`. A service worker cannot access geolocation at all.
- Mitigations: Screen Wake Lock while navigating (supported in Chrome and Safari ≥ 16.4), a clear "keep screen on" banner when Wake Lock is unavailable, `visibilitychange` handling, and a **catch-up** step in the engine when the app returns to the foreground after a gap (see navigation doc §6).
- If true background tracking becomes a hard requirement, the plan is to wrap the same app in Capacitor with a native background-location plugin; the `GeoSource` interface makes that a drop-in.

## 9. Map rendering

- One `MapView` client component (dynamic import, `ssr: false`) owning the MapLibre instance; feature components add layers through small hooks (`useRouteLayer`, `useWaypointMarkers`, `useRiderPuck`).
- Layers: main route (casing + line), alternatives (muted, tappable), completed portion (dimmed), detour (dashed accent), elevation-hover marker.
- Markers: **VIA** = small hollow diamond on the line; **STOP** = large filled pin with category glyph; START/DEST = flag icons. Completed vias fade out. Colors are never the only signal (shape differs too).
- Navigation camera: heading-up, pitched, auto-zoom by speed; one-tap recenter after manual pan.

## 10. Observability

- Structured server logs (pino). Client: navigation **event log ring buffer** (last N engine events) stored with the session — any field bug can be replayed deterministically through the reducer in a test.

## 11. Phase 1 implementation notes (2026-11-22)

- **Cache Components is on.** Session reads (`cookies()`) and `usePathname()`/`useSearchParams()` live inside `<Suspense>` boundaries; static shells prerender. Route segment options `dynamic`/`revalidate` are not available in this mode.
- **Proxy (`src/proxy.ts`) is optimistic only:** it redirects cookie-less visitors away from app pages and keeps the cookie expiry sliding. Real authorization happens in `src/server/auth/current-user.ts` (DAL) and in every route handler. Guest-only pages (`/login`, `/register`) redirect only after a validated session, so a stale cookie can't cause a loop.
- **Sign-out wipes cached authenticated pages** from CacheStorage and hard-navigates to `/login` (also clearing Next's in-memory router cache). The SW never caches `/api/*`.
- **Service worker is disabled under `next dev`**; production builds and the Playwright suite exercise it.
- **Theme preference** is stored server-side and applied by `next-themes` when changed; cross-device sync of the theme on first load is a known gap (minor).

## 12. Phase 2 implementation notes (2026-11-22)

- **Valhalla location types:** VIA → `break_through` (not `through`). It never produces a stop or U-turn, but it still splits legs, so every waypoint gets an exact along-route offset (`route_offset_m`) straight from the router. START/STOP/DESTINATION → `break`.
- **"Twisty roads" is an approximation.** Valhalla has no curvature preference; the slider lowers `use_highways` and `use_primary`. A real curvature score (e.g. a custom provider) can replace this behind `RoutingProvider`.
- **Alternatives** are offered only for plain A→B routes (Valhalla limitation).
- **The builder never re-routes on open:** stored legs are loaded as the current result; routing runs only when waypoint positions/types or routing options change (debounced, cached by key, retry on failure). Name/notes edits never call the router.
- **Saving sends legs, not the full geometry**; the server rebuilds the route line from legs (halves the payload) and trusts the client's geometry for the owner's own route (validated for shape and size).
- **Storage layout:** routing data and uploads live in `./.data` on the project disk. Postgres stays in a Docker volume: it hung during `fsync` on the USB/HFS+ bind mount, and it is small.
- **Geocoding** uses the public Photon instance in development (fair use, cached 10 min, rate-limited per user). Self-host Photon for production.
- **Map tiles** come from OpenFreeMap in development; MapLibre's worker is served from `/public/vendor` (copied by `scripts/copy-vendor.mjs`).
- **GPX:** VIA ↔ Garmin `ShapingPoint`, STOP ↔ Garmin `ViaPoint`, plus MotoRide's own `mr:waypoint` attributes (type, category, stop duration). Tracks import as ≤ 25 via points (Douglas–Peucker); stand-alone `<wpt>`s next to a track become stops.

## 13. Phase 5 implementation notes (2026-11-27)

- **Tiles:** Protomaps basemap (`@protomaps/basemaps` 5.7.2 layers) from a PMTiles extract served by `go-pmtiles` (port 8090), proxied by a Next rewrite at `/tiles/<tileset>/{z}/{x}/{y}.mvt` so the service worker can cache them same-origin. `NEXT_PUBLIC_MAP_SOURCE=openfreemap` switches back to the hosted style.
- **Offline download corridor** (`src/lib/offline/tiles.ts`): buffer 25 km at z0–7, 10 km at z8–10, 5 km at z11–12, 2.5 km at z13–14, 1 km at z15. Tiles go into the `mr-offline-map-v1` cache (never evicted); casually viewed tiles go into the LRU `mr-map-v1` cache (4000 entries, 30 days).
- **IndexedDB** is one database (version 2): `navSessions`, `offlineRoutes` (route snapshot + tile list), `outbox`. The planned `routes`/`tilesIndex` stores were folded into `offlineRoutes`.
- **Outbox:** keyed writes (`route:<id>`, `nav:<sessionId>`) replace older pending ones; 2xx deletes, 409 marks a conflict for the rider to resolve, other errors retry later. Creating a brand-new route still needs a connection.
- **Next 16 keeps the previous page mounted but hidden** after client navigation, so e2e text lookups use `.filter({ visible: true })`.

## 14. Phase 6 implementation notes (2026-11-28)

- **Voice:** the engine emits structured `Phrase`s (`announce` effects carry `say`, not text). `src/lib/voice/phrases.ts` renders them per language (one small lexicon each) and units; turn prompts use Valhalla's English `verbalPre` in English and are composed from the maneuver type + street elsewhere. Maneuver types 0–7 (start/arrival/name change) are never spoken: waypoints are the engine's job. Prompt distances: early ≈ 30 s ahead (500–2000 m), near ≈ 7 s ahead (100–400 m); a turn within 150 m is chained ("…, then …").
- **Colour tokens:** `--primary` stays the brand fill; text and icons use `--primary-ink` (dark amber in light mode). Light-mode `--via`, `--stop`, `--success` were darkened to pass 4.5:1 on tinted badges.
- **Ride track:** `src/lib/nav-engine/track.ts` thins fixes (≤ 50 m accuracy; every 15 m, or 20 s if moved ≥ 3 m) into 300-point chunks that overlap by one point. Sealed chunks stay on the device until the server accepts them; the open chunk is re-sent under its future number and replaced. Stored as `LineStringZM` (Z altitude, M seconds since start) in `navigation_track_chunks`.
- **Map loading:** `/saved` and offline code import map constants from `components/map/sources.ts` (no MapLibre). Route overview and ride pages show an SVG sketch first; the route page mounts MapLibre on idle once visible (or on touch).
- **Dev gotcha:** Turbopack's dev cache in `.next/dev` can serve stale CSS after edits on the external disk; deleting `.next/dev` and restarting `npm run dev` fixes it.

## 15. Home region + worldwide routing, deployment (2026-11-28)

- **Home region** (Spain + Portugal + Andorra, incl. the Balearics, Canaries, Ceuta and Melilla) has its own map tiles and Valhalla data, both built by `scripts/data/build-region.sh`. Coverage is a list of boxes (`NEXT_PUBLIC_MAP_COVERAGE`, `west,south,east,north;…`).
- **Routing** goes through `RegionalRoutingProvider`: all points inside the boxes → local Valhalla; otherwise → `VALHALLA_FALLBACK_URL` (FOSSGIS community server now, Stadia Maps for a commercial service; same Valhalla API, optional `api_key`). A local "no road here" at the edge of the boxes (e.g. southern France) retries on the fallback. Without a fallback, outside routes fail with `outside_area`. Elevation follows the same choice.
- **Map:** starts at the rider's location (last known spot from `localStorage`, then a fresh fix) on new routes and Explore; a "locate me" control on every map; outside coverage the map says so instead of showing grey.
- **Sign-up** can be closed (`NEXT_PUBLIC_REGISTRATION=closed`, build-time): the API refuses, pages hide the links, and accounts are created with `create-user`.
- **Production** (`docker-compose.prod.yml`): Caddy (HTTPS, serves `/tiles` and read-only `/media` directly) → app (standalone image; entrypoint runs migrations + bucket setup, then the server) + PostGIS + SeaweedFS + Valhalla (prebuilt data) + go-pmtiles + nightly `pg_dump`. Ops scripts are bundled to `tools/*.mjs` by `scripts/build-tools.mjs` because the image has no TypeScript runner. Steps in `docs/05-deployment.md`.
- **Tests** use a Catalan fixture route and run with the worldwide fallback disabled, so they never call external routing.
