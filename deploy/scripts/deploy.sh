#!/usr/bin/env bash
# Build, migrate and start a release. Images are tagged with the git commit (or a timestamp) so a
# release can be rolled back by tag.
#   ./scripts/deploy.sh            # tag = current commit
#   IMAGE_TAG=v1.2.0 ./scripts/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "deploy/.env is missing (copy .env.example)" >&2; exit 1; }
export IMAGE_TAG=${IMAGE_TAG:-$(git rev-parse --short HEAD 2>/dev/null || date -u +%Y%m%d%H%M%S)}
compose="docker compose -f compose.production.yml"
mkdir -p .releases
previous=$(cat .releases/current 2>/dev/null || true)

$compose up -d postgres
if [ -n "$previous" ]; then ./scripts/backup.sh; fi   # every release that changes a live database starts with a backup

$compose --profile tools build migrate api web
$compose --profile tools run --rm migrate
$compose up -d --remove-orphans api scheduler web nginx

# Wait for the stack to report healthy before recording the release.
for i in $(seq 1 30); do
  if curl -fsS "https://$(grep -E '^DOMAIN=' .env | cut -d= -f2)/status" > /dev/null 2>&1; then break; fi
  [ "$i" = 30 ] && { echo "Release ${IMAGE_TAG} did not become healthy. Roll back with ./scripts/rollback.sh" >&2; exit 1; }
  sleep 5
done
if [ -n "$previous" ]; then echo "$previous" > .releases/previous; fi
echo "$IMAGE_TAG" > .releases/current
echo "Released ${IMAGE_TAG} (previous: ${previous:-none})"
