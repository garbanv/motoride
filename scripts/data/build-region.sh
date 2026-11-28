#!/usr/bin/env bash
# Build map tiles + routing data for one region into ./.data (works on a Mac and on the VPS).
# Set DATA_DIR to build somewhere else, e.g. on a Coolify server:
#   DATA_DIR=/opt/motoride-data scripts/data/build-region.sh iberia
#
#   scripts/data/build-region.sh iberia            # both
#   scripts/data/build-region.sh iberia tiles      # map tiles only
#   scripts/data/build-region.sh iberia routing    # routing only
#
# Map tiles are cut from the newest Protomaps world build (no processing, just a download).
# Routing data is built by Valhalla inside a Docker volume (fast even when the project lives on a
# slow/USB disk) and then copied to $DATA_DIR/valhalla. Afterwards: docker compose restart tiles valhalla
set -euo pipefail
cd "$(dirname "$0")/../.."
DATA="${DATA_DIR:-$PWD/.data}"
mkdir -p "$DATA"
DATA="$(cd "$DATA" && pwd)"

REGION="${1:?region name, e.g. iberia}"
WHAT="${2:-all}"

case "$REGION" in
  iberia)
    REGION_FILE="scripts/data/iberia.geojson"
    PBFS="https://download.geofabrik.de/europe/spain-latest.osm.pbf https://download.geofabrik.de/europe/portugal-latest.osm.pbf https://download.geofabrik.de/europe/andorra-latest.osm.pbf"
    ;;
  alps)
    REGION_FILE=""
    BBOX="5.5,43.6,16.5,48.4"
    PBFS="https://download.geofabrik.de/europe/alps-latest.osm.pbf"
    ;;
  *) echo "Unknown region '$REGION' (add it to this script)"; exit 1 ;;
esac

PMTILES_IMAGE=protomaps/go-pmtiles:v1.31.2
VALHALLA_IMAGE=ghcr.io/valhalla/valhalla-scripted:3.9.1

if [[ "$WHAT" == all || "$WHAT" == tiles ]]; then
  # Newest daily world build (they are kept for about a week).
  BUILD=""
  for i in 0 1 2 3 4 5 6; do
    d=$(date -u -v-"${i}"d +%Y%m%d 2>/dev/null || date -u -d "-${i} day" +%Y%m%d)
    if curl -sfI "https://build.protomaps.com/$d.pmtiles" >/dev/null; then BUILD=$d; break; fi
  done
  [[ -n "$BUILD" ]] || { echo "No Protomaps world build found"; exit 1; }
  echo "▶ map tiles: cutting $REGION from world build $BUILD"
  mkdir -p "$DATA/tiles"
  if [[ -n "${REGION_FILE:-}" ]]; then
    docker run --rm -v "$DATA/tiles":/out -v "$PWD/scripts/data":/regions:ro "$PMTILES_IMAGE" \
      extract "https://build.protomaps.com/$BUILD.pmtiles" "/out/$REGION.pmtiles.tmp" --region="/regions/$(basename "$REGION_FILE")" --maxzoom=15 --download-threads=8
  else
    docker run --rm -v "$DATA/tiles":/out "$PMTILES_IMAGE" \
      extract "https://build.protomaps.com/$BUILD.pmtiles" "/out/$REGION.pmtiles.tmp" --bbox="$BBOX" --maxzoom=15 --download-threads=8
  fi
  mv "$DATA/tiles/$REGION.pmtiles.tmp" "$DATA/tiles/$REGION.pmtiles"
  echo "✔ $DATA/tiles/$REGION.pmtiles"
fi

if [[ "$WHAT" == all || "$WHAT" == routing ]]; then
  echo "▶ routing: building Valhalla tiles for $REGION (with elevation)"
  VOL="valhalla-build-$REGION"
  docker volume rm "$VOL" >/dev/null 2>&1 || true
  docker volume create "$VOL" >/dev/null
  # Download the extracts and merge them into one file: Valhalla fails on overlapping borders
  # when given several extracts.
  docker run --rm -e PBFS="$PBFS" -v "$VOL":/custom_files debian:bookworm-slim sh -euc '
    apt-get update -qq && apt-get install -y -qq curl ca-certificates osmium-tool >/dev/null
    mkdir -p /tmp/src && cd /tmp/src
    for u in $PBFS; do echo "downloading $u"; curl -fsSL -o "$(basename "$u")" "$u"; done
    if [ "$(ls *.pbf | wc -l)" -gt 1 ]; then osmium merge --overwrite -o /custom_files/region.osm.pbf *.pbf; else mv *.pbf /custom_files/region.osm.pbf; fi
    ls -l /custom_files/region.osm.pbf'
  docker run --rm -e build_elevation=True -e build_admins=True -e build_time_zones=True \
    -e build_tar=True -e serve_tiles=False -e force_rebuild=True -v "$VOL":/custom_files "$VALHALLA_IMAGE"
  NEW="$DATA/valhalla-$REGION"
  rm -rf "$NEW" && mkdir -p "$NEW"
  docker run --rm -v "$VOL":/src:ro -v "$NEW":/dst alpine:3.20 sh -c \
    'cd /src && cp -r valhalla_tiles.tar valhalla.json admins.sqlite timezones.sqlite file_hashes.txt default_speeds.json elevation_data /dst/'
  docker volume rm "$VOL" >/dev/null
  # Swap in atomically; keep the previous data until the new one is in place.
  if [[ -d "$DATA/valhalla" ]]; then rm -rf "$DATA/valhalla.old" && mv "$DATA/valhalla" "$DATA/valhalla.old"; fi
  mv "$NEW" "$DATA/valhalla"
  echo "✔ $DATA/valhalla ($REGION). Previous data in $DATA/valhalla.old (delete when happy)."
fi
