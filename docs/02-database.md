# MotoRide — Database Schema (PostgreSQL 16 + PostGIS 3.4)

> Status: **Proposal for review**. This is the intended `0001_init.sql`, lightly abridged.

## Conventions

- `uuid` primary keys (`gen_random_uuid()`), `timestamptz` everywhere, `created_at`/`updated_at` with a shared trigger.
- Coordinates stored as PostGIS `geometry(…, 4326)` (lng/lat). Distances in **meters**, durations in **seconds**, integers.
- Use `::geography` casts for metric distance/`ST_DWithin`; GIST indexes on geometry columns.
- Enums as Postgres `ENUM` types for closed sets; `jsonb metadata` columns for extension points.
- Soft-delete only where users expect "undo" (routes → `archived_at`); everything else hard-deletes with `ON DELETE CASCADE`.

## Entity overview

```
users ─┬─ user_preferences (1:1)
       ├─ sessions, password_reset_tokens
       ├─ routes ─┬─ waypoints (ordered)
       │          ├─ route_legs (one per consecutive waypoint pair)
       │          ├─ route_media (photos, GPX originals)
       │          ├─ route_shares (link tokens)  ·  route_user_shares (named users)
       │          ├─ route_reviews (future-ready)
       │          └─ source_route_id → routes (duplication lineage)
       ├─ collections ── collection_routes ── routes
       └─ navigation_sessions ── navigation_progress (per waypoint)
```

## DDL

```sql
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE visibility        AS ENUM ('private', 'unlisted', 'public');
CREATE TYPE waypoint_type     AS ENUM ('START', 'VIA', 'STOP', 'DESTINATION');
CREATE TYPE stop_category     AS ENUM ('fuel','food','lodging','viewpoint','rest','attraction','repair','other');
CREATE TYPE nav_session_status AS ENUM ('active','paused','completed','abandoned');
CREATE TYPE nav_wp_status     AS ENUM ('pending','active','reached','completed','skipped');
CREATE TYPE nav_completion    AS ENUM ('passed','proximity','rejoined_ahead','catch_up','manual_confirm','manual_skip');
CREATE TYPE media_kind        AS ENUM ('cover','photo','gpx_original');

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- ───────────────────────────── Users & auth ─────────────────────────────
CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username           citext NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9_]{3,30}$'),
  email              citext NOT NULL UNIQUE,
  email_verified_at  timestamptz,
  password_hash      text   NOT NULL,
  display_name       text   NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  bio                text   CHECK (char_length(bio) <= 500),
  avatar_key         text,                         -- object-storage key, URL built at read time
  profile_visibility visibility NOT NULL DEFAULT 'public',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_preferences (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  units                 text NOT NULL DEFAULT 'metric' CHECK (units IN ('metric','imperial')),
  theme                 text NOT NULL DEFAULT 'dark'   CHECK (theme IN ('dark','light','system')),
  voice_enabled         boolean NOT NULL DEFAULT true,
  voice_language        text NOT NULL DEFAULT 'en',
  off_route_strategy    text NOT NULL DEFAULT 'next_waypoint'
                        CHECK (off_route_strategy IN ('next_waypoint','rejoin_route','manual')),
  auto_reroute          boolean NOT NULL DEFAULT true,
  stop_approach_notice_m integer NOT NULL DEFAULT 1000,
  auto_depart_stops     boolean NOT NULL DEFAULT false,   -- see navigation doc §5
  routing_defaults      jsonb  NOT NULL DEFAULT '{"avoidHighways":0.5,"curvy":0.5,"avoidTolls":false,"avoidFerries":false}',
  extra                 jsonb  NOT NULL DEFAULT '{}',
  updated_at            timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash   bytea PRIMARY KEY,                  -- sha256(token); raw token only in cookie
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  user_agent   text,
  ip           inet
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE password_reset_tokens (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_rate_limits (                    -- simple fixed-window limiter
  bucket      text PRIMARY KEY,                    -- e.g. 'login:ip:1.2.3.4'
  count       integer NOT NULL,
  window_ends timestamptz NOT NULL
);

-- ───────────────────────────── Routes ─────────────────────────────
CREATE TABLE routes (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name                 text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  description          text CHECK (char_length(description) <= 5000),
  visibility           visibility NOT NULL DEFAULT 'private',
  cover_media_id       uuid,                       -- FK added after route_media
  -- computed geometry (null while a draft has < 2 waypoints)
  geometry             geometry(LineString, 4326),
  bbox                 geometry(Polygon, 4326) GENERATED ALWAYS AS (ST_Envelope(geometry)) STORED,
  start_point          geometry(Point, 4326)   GENERATED ALWAYS AS (ST_StartPoint(geometry)) STORED,
  distance_meters      integer CHECK (distance_meters >= 0),
  estimated_duration_seconds integer CHECK (estimated_duration_seconds >= 0),  -- riding time
  total_stop_seconds   integer NOT NULL DEFAULT 0,                              -- sum of stop durations
  elevation_gain_m     integer,
  elevation_loss_m     integer,
  elevation_profile    jsonb,                      -- [[dist_m, elev_m], …] downsampled to ≤ 500 points
  routing_provider     text,                       -- 'valhalla'
  routing_options      jsonb NOT NULL DEFAULT '{}',
  computed_at          timestamptz,
  source_route_id      uuid REFERENCES routes(id) ON DELETE SET NULL,   -- duplicated from
  version              integer NOT NULL DEFAULT 1, -- optimistic concurrency + nav snapshot check
  archived_at          timestamptz,
  search               tsvector GENERATED ALWAYS AS (
                         setweight(to_tsvector('simple', coalesce(name,'')), 'A') ||
                         setweight(to_tsvector('simple', coalesce(description,'')), 'B')) STORED,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX routes_owner_idx      ON routes(owner_id, updated_at DESC);
CREATE INDEX routes_public_idx     ON routes(updated_at DESC) WHERE visibility = 'public' AND archived_at IS NULL;
CREATE INDEX routes_geom_gix       ON routes USING gist(geometry);
CREATE INDEX routes_start_gix      ON routes USING gist(start_point);
CREATE INDEX routes_search_idx     ON routes USING gin(search);
CREATE INDEX routes_name_trgm_idx  ON routes USING gin(name gin_trgm_ops);

CREATE TABLE waypoints (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id              uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  sequence              integer NOT NULL CHECK (sequence >= 0),
  type                  waypoint_type NOT NULL,
  name                  text CHECK (char_length(name) <= 120),
  description           text CHECK (char_length(description) <= 2000),
  category              stop_category,
  location              geometry(Point, 4326) NOT NULL,     -- as placed by the user
  latitude              double precision GENERATED ALWAYS AS (ST_Y(location)) STORED,
  longitude             double precision GENERATED ALWAYS AS (ST_X(location)) STORED,
  snapped_location      geometry(Point, 4326),              -- as snapped to the road by the router
  route_offset_m        integer,                            -- along-route distance from START ★ used by nav engine
  estimated_stop_duration_seconds integer CHECK (estimated_stop_duration_seconds >= 0),
  notes                 text CHECK (char_length(notes) <= 2000),
  metadata              jsonb NOT NULL DEFAULT '{}',        -- phone, url, opening hours, osm id, …
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT waypoints_seq_uniq UNIQUE (route_id, sequence) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT stop_fields_only_on_stops CHECK (
    type = 'STOP' OR (category IS NULL AND estimated_stop_duration_seconds IS NULL))
);
CREATE UNIQUE INDEX waypoints_one_start ON waypoints(route_id) WHERE type = 'START';
CREATE UNIQUE INDEX waypoints_one_dest  ON waypoints(route_id) WHERE type = 'DESTINATION';
CREATE INDEX waypoints_location_gix ON waypoints USING gist(location);

-- One leg per consecutive waypoint pair, including VIA boundaries.
CREATE TABLE route_legs (
  route_id          uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  leg_index         integer NOT NULL,
  from_waypoint_id  uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  to_waypoint_id    uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  distance_meters   integer NOT NULL,
  duration_seconds  integer NOT NULL,
  geometry          geometry(LineString, 4326) NOT NULL,
  maneuvers         jsonb NOT NULL DEFAULT '[]',   -- turn-by-turn, stored for offline guidance
  PRIMARY KEY (route_id, leg_index)
);

CREATE TABLE route_media (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id     uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  uploader_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         media_kind NOT NULL,
  storage_key  text NOT NULL,
  content_type text NOT NULL,
  byte_size    integer NOT NULL,
  width        integer, height integer,
  caption      text,
  location     geometry(Point, 4326),             -- optional, for photos placed on the map
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX route_media_route_idx ON route_media(route_id, position);
ALTER TABLE routes ADD CONSTRAINT routes_cover_fk
  FOREIGN KEY (cover_media_id) REFERENCES route_media(id) ON DELETE SET NULL;

-- ───────────────────────────── Sharing & community ─────────────────────────────
CREATE TABLE route_shares (                       -- shareable links
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id     uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  shared_by    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_token  text NOT NULL UNIQUE,               -- 22-char base64url (128 bits)
  allow_copy   boolean NOT NULL DEFAULT true,
  expires_at   timestamptz,
  revoked_at   timestamptz,
  view_count   integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX route_shares_route_idx ON route_shares(route_id);

CREATE TABLE route_user_shares (                  -- shared with specific registered users
  route_id    uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_by   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (route_id, user_id)
);

CREATE TABLE collections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);
-- A collection may hold the user's own routes AND bookmarks of other users' visible routes.
CREATE TABLE collection_routes (
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  route_id      uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  position      integer NOT NULL DEFAULT 0,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, route_id)
);

CREATE TABLE route_reviews (                      -- future-ready; not exposed in v1 UI
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id   uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating     smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body       text CHECK (char_length(body) <= 4000),
  ridden_at  date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (route_id, user_id)
);

-- ───────────────────────────── Navigation ─────────────────────────────
CREATE TABLE navigation_sessions (
  id                   uuid PRIMARY KEY,           -- generated on the client (offline-first)
  user_id              uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route_id             uuid REFERENCES routes(id) ON DELETE SET NULL,
  route_version        integer NOT NULL,           -- snapshot the rider is actually following
  status               nav_session_status NOT NULL DEFAULT 'active',
  engine_state         text NOT NULL,              -- NAVIGATING, PAUSED, … (see nav doc)
  current_waypoint_id  uuid REFERENCES waypoints(id) ON DELETE SET NULL,
  progress_m           integer NOT NULL DEFAULT 0, -- along-route distance achieved
  last_position        geometry(Point, 4326),
  last_position_accuracy_m real,
  last_position_at     timestamptz,
  snapshot             jsonb NOT NULL,             -- full serialized engine state (versioned)
  client_seq           bigint NOT NULL DEFAULT 0,  -- monotonic; server ignores stale writes
  device_id            text,
  started_at           timestamptz NOT NULL,
  paused_at            timestamptz,
  completed_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nav_sessions_user_idx ON navigation_sessions(user_id, updated_at DESC);
CREATE UNIQUE INDEX nav_one_active_per_device
  ON navigation_sessions(user_id, device_id) WHERE status IN ('active','paused');

CREATE TABLE navigation_progress (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES navigation_sessions(id) ON DELETE CASCADE,
  waypoint_id    uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  status         nav_wp_status NOT NULL,
  completion     nav_completion,                   -- how it was completed (auditing & tuning)
  reached_at     timestamptz,
  completed_at   timestamptz,
  UNIQUE (session_id, waypoint_id)
);

-- Optional ride log (recorded track), batched from the client. Phase 6+.
CREATE TABLE navigation_track_chunks (
  session_id  uuid NOT NULL REFERENCES navigation_sessions(id) ON DELETE CASCADE,
  chunk_seq   integer NOT NULL,
  track       geometry(LineStringZM, 4326) NOT NULL, -- Z = altitude, M = epoch seconds
  PRIMARY KEY (session_id, chunk_seq)
);

-- updated_at triggers on users, user_preferences, routes, waypoints, collections,
-- route_reviews, navigation_sessions (omitted for brevity)
```

## Key queries (illustrative)

```sql
-- Explore: public routes starting within 50 km of the user, 100–400 km long
SELECT r.id, r.name, r.distance_meters, u.username,
       ST_Distance(r.start_point::geography, ST_MakePoint($lng,$lat)::geography) AS dist_m
FROM routes r JOIN users u ON u.id = r.owner_id
WHERE r.visibility = 'public' AND r.archived_at IS NULL
  AND ST_DWithin(r.start_point::geography, ST_MakePoint($lng,$lat)::geography, 50000)
  AND r.distance_meters BETWEEN 100000 AND 400000
ORDER BY dist_m LIMIT 30;

-- Explore: routes intersecting the current map viewport
SELECT … FROM routes r WHERE r.visibility='public' AND r.geometry && ST_MakeEnvelope($w,$s,$e,$n,4326);

-- Duplicate route (single transaction): copy routes row with source_route_id, owner_id = caller,
-- visibility = 'private'; INSERT … SELECT waypoints and route_legs remapping waypoint ids via a CTE.
```

## Notes & trade-offs

- **`route_offset_m` on waypoints** is the bridge between the planner and the navigation engine: it gives each waypoint a position on the 1-D route axis. Recomputed whenever the route is recomputed.
- **`route_legs` stores maneuvers** so turn-by-turn guidance works offline. It's ~20–60 KB per typical day-ride — acceptable.
- **`navigation_sessions.snapshot`** is the authoritative serialized engine state (with a `schemaVersion`); the scalar columns are denormalized for querying/dashboards. `navigation_progress` is written from the snapshot on sync, giving a queryable per-waypoint history (used later for "ride stats" and tuning detection thresholds via `completion`).
- Route **versions are not kept as separate rows** in v1. A navigation session freezes its route snapshot on the device; if the server `version` differs on resume, the rider is told the route changed and can keep the frozen copy. A `route_revisions` table can be added later without breaking anything.
- The spec's `RouteShares.visibility` is replaced by `routes.visibility` (private/unlisted/public) + link-level `allow_copy`/`expires_at`/`revoked_at`, which is less ambiguous: a share link always grants *view*; visibility controls discoverability.

## Changes after Phase 1

- **0002:** `routes.bbox` is `geometry(Geometry, 4326)` (was Polygon): `ST_Envelope` of a perfectly straight
  east–west or north–south route is a LineString/Point.
