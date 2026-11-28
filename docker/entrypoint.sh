#!/bin/sh
# App container start: apply pending migrations, make sure the media bucket exists, then serve.
set -e

tries=0
until node tools/migrate.mjs; do
  tries=$((tries + 1))
  [ "$tries" -ge 20 ] && { echo "database not reachable, giving up"; exit 1; }
  echo "waiting for the database…"; sleep 3
done

tries=0
until node tools/storage-init.mjs; do
  tries=$((tries + 1))
  [ "$tries" -ge 20 ] && { echo "object storage not reachable, giving up"; exit 1; }
  echo "waiting for object storage…"; sleep 3
done

exec node server.js
