#!/usr/bin/env bash
# Restores a backup. By default it restores into a separate check database so the backup can be
# inspected without touching live data:
#   ./scripts/restore.sh backups/kstuppl-20270101-021500.dump
# Replacing the live database is destructive and requires an explicit flag; stop the API first:
#   ./scripts/restore.sh backups/kstuppl-20270101-021500.dump --replace-live-database
set -euo pipefail
cd "$(dirname "$0")/.."
file=${1:?usage: restore.sh <backup.dump> [--replace-live-database]}
[ -f "$file" ] || { echo "No such file: $file" >&2; exit 1; }
if [ -f "${file}.sha256" ]; then sha256sum --check "${file}.sha256"; fi
compose="docker compose -f compose.production.yml"

if [ "${2:-}" = "--replace-live-database" ]; then
  read -r -p "This REPLACES the live database with ${file}. Type the domain to confirm: " answer
  [ "$answer" = "$(grep -E '^DOMAIN=' .env | cut -d= -f2)" ] || { echo "Not confirmed." >&2; exit 1; }
  ./scripts/backup.sh   # safety copy of the current state first
  $compose stop api scheduler web
  $compose exec -T postgres pg_restore -U kstuppl -d kstuppl --clean --if-exists --no-owner --single-transaction < "$file"
  $compose start api scheduler web
  echo "Live database restored from ${file}."
else
  target=kstuppl_restore_check
  $compose exec -T postgres psql -U kstuppl -d postgres -c "DROP DATABASE IF EXISTS ${target}" -c "CREATE DATABASE ${target}"
  $compose exec -T postgres pg_restore -U kstuppl -d "$target" --no-owner < "$file"
  $compose exec -T postgres psql -U kstuppl -d "$target" -c 'SELECT count(*) AS users FROM "User"' -c 'SELECT count(*) AS courses FROM "Course"' -c 'SELECT count(*) AS paid_orders FROM "Order" WHERE status = '"'"'PAID'"'"''
  echo "Restored into ${target} for inspection. Drop it when done."
fi
