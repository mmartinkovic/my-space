#!/usr/bin/env bash
# Updates the server to the newest commit on main of the public repository:
#   ./ops/update.sh
# Steps: resolve main → fetch the stack files of that exact commit → wait until the release
# workflow has pushed its images to GHCR → ./ops/deploy.sh sha-<short> → reload Caddy if needed.
# Deploying the sha tag (not `main`) means the server never picks up images of an older commit.
set -euo pipefail

readonly repo_name="${REPO_NAME:-my-space}"
readonly image_wait_timeout_seconds=1800
readonly image_poll_seconds=20
readonly stack_files=(
  compose.yaml
  Caddyfile
  ops/deploy.sh
  ops/update.sh
  ops/backup.sh
  ops/restore-test.sh
  ops/systemd/projectu-backup.service
  ops/systemd/projectu-backup.timer
)

cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  echo "update: no .env in $(pwd)" >&2
  exit 2
fi

# IMAGE_PREFIX=ghcr.io/<owner>/projectu → the repository owner.
image_prefix="$(grep -m1 '^IMAGE_PREFIX=' .env | cut -d= -f2- | tr -d "\"'")"
owner="${image_prefix#ghcr.io/}"
owner="${owner%%/*}"
if [[ ! "${owner}" =~ ^[A-Za-z0-9-]+$ ]]; then
  echo "update: cannot read the GitHub owner from IMAGE_PREFIX='${image_prefix}'" >&2
  exit 2
fi

echo "update: resolving main of ${owner}/${repo_name}"
sha="$(curl -fsSL -H 'Accept: application/vnd.github.sha' \
  "https://api.github.com/repos/${owner}/${repo_name}/commits/main")"
if [[ ! "${sha}" =~ ^[0-9a-f]{40}$ ]]; then
  echo "update: unexpected commit id '${sha}'" >&2
  exit 1
fi
tag="sha-${sha:0:7}"
current_tag="$(grep -m1 '^IMAGE_TAG=' .env | cut -d= -f2- || true)"
echo "update: main is ${sha:0:7} (deployed: ${current_tag:-none})"

# Raw files by commit id, not by branch name: the CDN caches /main/ for several minutes.
download_dir="$(mktemp -d ./.update.XXXXXX)"
trap 'rm -rf "${download_dir}"' EXIT
for file in "${stack_files[@]}"; do
  mkdir -p "${download_dir}/$(dirname "${file}")"
  curl -fsSL -o "${download_dir}/${file}" \
    "https://raw.githubusercontent.com/${owner}/${repo_name}/${sha}/${file}"
done

changed_files=()
for file in "${stack_files[@]}"; do
  if ! cmp -s "${download_dir}/${file}" "${file}" 2>/dev/null; then
    changed_files+=("${file}")
    mkdir -p "$(dirname "${file}")"
    [[ "${file}" == *.sh ]] && chmod +x "${download_dir}/${file}"
    # mv replaces the inode, so overwriting this running script is safe.
    mv -f "${download_dir}/${file}" "${file}"
  fi
done
if ((${#changed_files[@]} > 0)); then
  echo "update: updated stack files: ${changed_files[*]}"
else
  echo "update: stack files unchanged"
fi

echo "update: waiting for images ${image_prefix}-{web,backend}:${tag} (CI + release take a few minutes)"
deadline=$((SECONDS + image_wait_timeout_seconds))
until docker manifest inspect "${image_prefix}-web:${tag}" >/dev/null 2>&1 &&
  docker manifest inspect "${image_prefix}-backend:${tag}" >/dev/null 2>&1; do
  if ((SECONDS >= deadline)); then
    echo "update: images for ${tag} did not appear within ${image_wait_timeout_seconds} s;" \
      "check the CI and Release runs: https://github.com/${owner}/${repo_name}/actions" >&2
    exit 1
  fi
  sleep "${image_poll_seconds}"
done

./ops/deploy.sh "${tag}"

# Compose does not restart Caddy when only the bind-mounted Caddyfile changes.
if [[ " ${changed_files[*]} " == *" Caddyfile "* ]]; then
  echo "update: reloading Caddy"
  docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile
fi
if [[ " ${changed_files[*]} " == *" ops/systemd/"* ]]; then
  echo "update: systemd units changed; install them as root (DEPLOYMENT.md, backups):" \
    "install -m 644 ops/systemd/projectu-backup.* /etc/systemd/system/ && systemctl daemon-reload"
fi
