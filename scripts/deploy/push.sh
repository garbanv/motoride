#!/usr/bin/env bash
# Copy the app to the server and (re)start it.
#   scripts/deploy/push.sh root@203.0.113.10            # code only, then rebuild + restart
#   scripts/deploy/push.sh root@203.0.113.10 --data     # also upload map + routing data (first time)
#
# The server keeps its own .env.production and database; this never overwrites them.
set -euo pipefail
cd "$(dirname "$0")/../.."

HOST="${1:?usage: push.sh user@server [--data]}"
DEST=/opt/motoride

rsync -az --delete \
  --exclude node_modules --exclude .next --exclude .data --exclude dist-tools \
  --exclude 'test-results' --exclude 'playwright-report' --exclude '.env*' --exclude '.claude' \
  --exclude 'public/map-assets' --exclude 'public/vendor' \
  ./ "$HOST:$DEST/"
rsync -az .env.production.example "$HOST:$DEST/"

if [[ "${2:-}" == "--data" ]]; then
  echo "▶ uploading map + routing data (several GB)…"
  ssh "$HOST" "mkdir -p $DEST/.data/tiles $DEST/.data/valhalla"
  rsync -az --partial --info=progress2 .data/tiles/ "$HOST:$DEST/.data/tiles/"
  rsync -az --partial --info=progress2 --exclude '*.osm.pbf' .data/valhalla/ "$HOST:$DEST/.data/valhalla/"
fi

ssh "$HOST" "cd $DEST && test -f .env.production || { echo 'Create $DEST/.env.production first (see docs/05-deployment.md)'; exit 1; }
  docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build --remove-orphans
  docker image prune -f >/dev/null
  docker compose -f docker-compose.prod.yml --env-file .env.production ps"
