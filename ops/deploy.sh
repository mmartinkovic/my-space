#!/usr/bin/env bash
# Deploys the web and backend images with one tag (DEPLOYMENT.md §6):
#   ./ops/deploy.sh [tag]    default: main; rollback: ./ops/deploy.sh sha-<previous>
# Steps: pull → migrate → record the tag in .env → up → wait until every service is healthy.
set -euo pipefail

readonly health_timeout_seconds=90
readonly failure_log_lines=100

tag="${1:-main}"
# Docker tag grammar; also keeps the value safe inside the sed expression below.
if [[ ! "${tag}" =~ ^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$ ]]; then
  echo "deploy: invalid image tag '${tag}'" >&2
  exit 2
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  echo "deploy: no .env in $(pwd)" >&2
  exit 2
fi

# The shell value wins over IMAGE_TAG in .env while this script runs.
export IMAGE_TAG="${tag}"

echo "deploy: pulling images with tag ${tag}"
docker compose pull web backend

echo "deploy: applying database migrations"
docker compose run --rm backend node src/cli.ts db:migrate

# Later manual commands (e.g. `docker compose up -d backend`) must keep using this tag.
# GNU sed -i keeps the file mode (chmod 600).
if grep -q '^IMAGE_TAG=' .env; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=${tag}/" .env
else
  printf 'IMAGE_TAG=%s\n' "${tag}" >>.env
fi

echo "deploy: starting services (waiting up to ${health_timeout_seconds} s for health)"
if ! docker compose up -d --remove-orphans --wait --wait-timeout "${health_timeout_seconds}"; then
  echo "deploy: services did not become healthy; last ${failure_log_lines} log lines per service:" >&2
  docker compose ps --all >&2
  docker compose logs --no-color --tail "${failure_log_lines}" >&2
  exit 1
fi

docker compose ps
echo "deploy: ${tag} is running"
