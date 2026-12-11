#!/usr/bin/env bash
# Returns the API, scheduler and web containers to the previous release's images.
# Migrations are forward-only: if the failed release changed the schema in a way the old code
# cannot use, restore the pre-release backup with restore.sh (see deploy/README.md).
set -euo pipefail
cd "$(dirname "$0")/.."
target=${1:-$(cat .releases/previous 2>/dev/null || true)}
[ -n "$target" ] || { echo "No previous release recorded; pass an image tag." >&2; exit 1; }
export IMAGE_TAG=$target
docker compose -f compose.production.yml up -d --no-build api scheduler web
echo "$target" > .releases/current
echo "Rolled back to ${target}"
