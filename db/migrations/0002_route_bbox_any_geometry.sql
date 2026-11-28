-- ST_Envelope of a perfectly straight east–west / north–south route is a LineString (or a Point),
-- not a Polygon, so a Polygon-typed generated column rejected such routes. Accept any geometry.
ALTER TABLE routes DROP COLUMN bbox;
ALTER TABLE routes ADD COLUMN bbox geometry(Geometry, 4326) GENERATED ALWAYS AS (ST_Envelope(geometry)) STORED;
