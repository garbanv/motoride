-- MotoRide initial schema. See docs/02-database.md for rationale.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TYPE visibility         AS ENUM ('private', 'unlisted', 'public');
CREATE TYPE waypoint_type      AS ENUM ('START', 'VIA', 'STOP', 'DESTINATION');
CREATE TYPE stop_category      AS ENUM ('fuel','food','lodging','viewpoint','rest','attraction','repair','other');
CREATE TYPE nav_session_status AS ENUM ('active','paused','completed','abandoned');
CREATE TYPE nav_wp_status      AS ENUM ('pending','active','reached','completed','skipped');
CREATE TYPE nav_completion     AS ENUM ('passed','proximity','rejoined_ahead','catch_up','manual_confirm','manual_skip');
CREATE TYPE media_kind         AS ENUM ('cover','photo','gpx_original');

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- ───────────────────────────── Users & auth ─────────────────────────────
CREATE TABLE users (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username           citext NOT NULL UNIQUE CHECK (username ~ '^[a-zA-Z0-9_]{3,30}$'),
  email              citext NOT NULL UNIQUE CHECK (char_length(email) <= 254),
  email_verified_at  timestamptz,
  password_hash      text   NOT NULL,
  display_name       text   NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
  bio                text   CHECK (char_length(bio) <= 500),
  avatar_key         text,
  profile_visibility visibility NOT NULL DEFAULT 'public',
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_preferences (
  user_id                uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  units                  text NOT NULL DEFAULT 'metric' CHECK (units IN ('metric','imperial')),
  theme                  text NOT NULL DEFAULT 'dark'   CHECK (theme IN ('dark','light','system')),
  voice_enabled          boolean NOT NULL DEFAULT true,
  voice_language         text NOT NULL DEFAULT 'en',
  off_route_strategy     text NOT NULL DEFAULT 'next_waypoint'
                         CHECK (off_route_strategy IN ('next_waypoint','rejoin_route','manual')),
  auto_reroute           boolean NOT NULL DEFAULT true,
  stop_approach_notice_m integer NOT NULL DEFAULT 1000 CHECK (stop_approach_notice_m BETWEEN 100 AND 5000),
  auto_depart_stops      boolean NOT NULL DEFAULT false,
  routing_defaults       jsonb NOT NULL DEFAULT '{"avoidHighways":0.5,"curvy":0.5,"avoidTolls":false,"avoidFerries":false}',
  extra                  jsonb NOT NULL DEFAULT '{}',
  updated_at             timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash   bytea PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  user_agent   text,
  ip           inet
);
CREATE INDEX sessions_user_idx   ON sessions(user_id);
CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE password_reset_tokens (
  token_hash bytea PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX password_reset_user_idx ON password_reset_tokens(user_id);

CREATE TABLE auth_rate_limits (
  bucket      text PRIMARY KEY,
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
  cover_media_id       uuid,
  geometry             geometry(LineString, 4326),
  bbox                 geometry(Polygon, 4326) GENERATED ALWAYS AS (ST_Envelope(geometry)) STORED,
  start_point          geometry(Point, 4326)   GENERATED ALWAYS AS (ST_StartPoint(geometry)) STORED,
  distance_meters      integer CHECK (distance_meters >= 0),
  estimated_duration_seconds integer CHECK (estimated_duration_seconds >= 0),
  total_stop_seconds   integer NOT NULL DEFAULT 0,
  elevation_gain_m     integer,
  elevation_loss_m     integer,
  elevation_profile    jsonb,
  routing_provider     text,
  routing_options      jsonb NOT NULL DEFAULT '{}',
  computed_at          timestamptz,
  source_route_id      uuid REFERENCES routes(id) ON DELETE SET NULL,
  version              integer NOT NULL DEFAULT 1,
  archived_at          timestamptz,
  search               tsvector GENERATED ALWAYS AS (
                         setweight(to_tsvector('simple', coalesce(name, '')), 'A') ||
                         setweight(to_tsvector('simple', coalesce(description, '')), 'B')) STORED,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX routes_owner_idx     ON routes(owner_id, updated_at DESC);
CREATE INDEX routes_public_idx    ON routes(updated_at DESC) WHERE visibility = 'public' AND archived_at IS NULL;
CREATE INDEX routes_geom_gix      ON routes USING gist(geometry);
CREATE INDEX routes_start_gix     ON routes USING gist(start_point);
CREATE INDEX routes_search_idx    ON routes USING gin(search);
CREATE INDEX routes_name_trgm_idx ON routes USING gin(name gin_trgm_ops);

CREATE TABLE waypoints (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id         uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  sequence         integer NOT NULL CHECK (sequence >= 0),
  type             waypoint_type NOT NULL,
  name             text CHECK (char_length(name) <= 120),
  description      text CHECK (char_length(description) <= 2000),
  category         stop_category,
  location         geometry(Point, 4326) NOT NULL,
  latitude         double precision GENERATED ALWAYS AS (ST_Y(location)) STORED,
  longitude        double precision GENERATED ALWAYS AS (ST_X(location)) STORED,
  snapped_location geometry(Point, 4326),
  route_offset_m   integer,
  estimated_stop_duration_seconds integer CHECK (estimated_stop_duration_seconds >= 0),
  notes            text CHECK (char_length(notes) <= 2000),
  metadata         jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT waypoints_seq_uniq UNIQUE (route_id, sequence) DEFERRABLE INITIALLY DEFERRED,
  CONSTRAINT stop_fields_only_on_stops CHECK (
    type = 'STOP' OR (category IS NULL AND estimated_stop_duration_seconds IS NULL))
);
CREATE UNIQUE INDEX waypoints_one_start ON waypoints(route_id) WHERE type = 'START';
CREATE UNIQUE INDEX waypoints_one_dest  ON waypoints(route_id) WHERE type = 'DESTINATION';
CREATE INDEX waypoints_location_gix     ON waypoints USING gist(location);

CREATE TABLE route_legs (
  route_id         uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  leg_index        integer NOT NULL,
  from_waypoint_id uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  to_waypoint_id   uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  distance_meters  integer NOT NULL,
  duration_seconds integer NOT NULL,
  geometry         geometry(LineString, 4326) NOT NULL,
  maneuvers        jsonb NOT NULL DEFAULT '[]',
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
  width        integer,
  height       integer,
  caption      text,
  location     geometry(Point, 4326),
  position     integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX route_media_route_idx ON route_media(route_id, position);
ALTER TABLE routes ADD CONSTRAINT routes_cover_fk
  FOREIGN KEY (cover_media_id) REFERENCES route_media(id) ON DELETE SET NULL;

-- ───────────────────────────── Sharing & community ─────────────────────────────
CREATE TABLE route_shares (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id    uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  shared_by   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  share_token text NOT NULL UNIQUE,
  allow_copy  boolean NOT NULL DEFAULT true,
  expires_at  timestamptz,
  revoked_at  timestamptz,
  view_count  integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX route_shares_route_idx ON route_shares(route_id);

CREATE TABLE route_user_shares (
  route_id   uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  shared_by  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (route_id, user_id)
);
CREATE INDEX route_user_shares_user_idx ON route_user_shares(user_id);

CREATE TABLE collections (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name        text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  description text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE collection_routes (
  collection_id uuid NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  route_id      uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  position      integer NOT NULL DEFAULT 0,
  added_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, route_id)
);
CREATE INDEX collection_routes_route_idx ON collection_routes(route_id);

CREATE TABLE route_reviews (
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
  id                       uuid PRIMARY KEY,
  user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  route_id                 uuid REFERENCES routes(id) ON DELETE SET NULL,
  route_version            integer NOT NULL,
  status                   nav_session_status NOT NULL DEFAULT 'active',
  engine_state             text NOT NULL,
  current_waypoint_id      uuid REFERENCES waypoints(id) ON DELETE SET NULL,
  progress_m               integer NOT NULL DEFAULT 0,
  last_position            geometry(Point, 4326),
  last_position_accuracy_m real,
  last_position_at         timestamptz,
  snapshot                 jsonb NOT NULL,
  client_seq               bigint NOT NULL DEFAULT 0,
  device_id                text,
  started_at               timestamptz NOT NULL,
  paused_at                timestamptz,
  completed_at             timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX nav_sessions_user_idx ON navigation_sessions(user_id, updated_at DESC);
CREATE UNIQUE INDEX nav_one_active_per_device
  ON navigation_sessions(user_id, device_id) WHERE status IN ('active','paused');

CREATE TABLE navigation_progress (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id   uuid NOT NULL REFERENCES navigation_sessions(id) ON DELETE CASCADE,
  waypoint_id  uuid NOT NULL REFERENCES waypoints(id) ON DELETE CASCADE,
  status       nav_wp_status NOT NULL,
  completion   nav_completion,
  reached_at   timestamptz,
  completed_at timestamptz,
  UNIQUE (session_id, waypoint_id)
);

CREATE TABLE navigation_track_chunks (
  session_id uuid NOT NULL REFERENCES navigation_sessions(id) ON DELETE CASCADE,
  chunk_seq  integer NOT NULL,
  track      geometry(LineStringZM, 4326) NOT NULL,
  PRIMARY KEY (session_id, chunk_seq)
);

-- ───────────────────────────── updated_at triggers ─────────────────────────────
CREATE TRIGGER users_touch            BEFORE UPDATE ON users               FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER user_preferences_touch BEFORE UPDATE ON user_preferences    FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER routes_touch           BEFORE UPDATE ON routes              FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER waypoints_touch        BEFORE UPDATE ON waypoints           FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER collections_touch      BEFORE UPDATE ON collections         FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER route_reviews_touch    BEFORE UPDATE ON route_reviews       FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
CREATE TRIGGER nav_sessions_touch     BEFORE UPDATE ON navigation_sessions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
