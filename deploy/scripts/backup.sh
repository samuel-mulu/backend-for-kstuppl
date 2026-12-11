#!/usr/bin/env bash
# Nightly PostgreSQL backup (custom format), verified and rotated.
#   ./scripts/backup.sh                 # writes deploy/backups/kstuppl-YYYYmmdd-HHMMSS.dump
#   BACKUP_RETENTION_DAYS=30 ./scripts/backup.sh
# Schedule with cron, e.g.: 15 2 * * * cd /srv/kstuppl/deploy && ./scripts/backup.sh >> backups/backup.log 2>&1
# Copy the backups directory off the host (for example to a separate R2 bucket) — a backup on the
# same disk does not survive the loss of that disk.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
stamp=$(date -u +%Y%m%d-%H%M%S)
file="backups/kstuppl-${stamp}.dump"
docker compose -f compose.production.yml exec -T postgres pg_dump -U kstuppl -d kstuppl --format=custom --no-owner > "${file}.partial"
# A dump that pg_restore cannot list is not a backup.
docker compose -f compose.production.yml exec -T postgres pg_restore --list < "${file}.partial" > /dev/null
mv "${file}.partial" "${file}"
sha256sum "${file}" > "${file}.sha256"
find backups -name 'kstuppl-*.dump*' -mtime "+${BACKUP_RETENTION_DAYS:-14}" -delete
echo "Backup written: ${file} ($(du -h "${file}" | cut -f1))"
