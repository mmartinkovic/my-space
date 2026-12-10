#!/usr/bin/env bash
# Nightly backup (DEPLOYMENT.md §7), run as root by projectu-backup.timer; by hand: ./ops/backup.sh
# Steps: Healthchecks /start → pg_dump | age → weekly .env + caddy_data archive (age) → rclone copy
# → delete local archives older than 7 days → backup:record → Healthchecks success ping.
# Any failure records a failed run (if the database is reachable) and pings Healthchecks /fail.
# Reads AGE_RECIPIENT, RCLONE_DESTINATION, HEALTHCHECKS_BACKUP_URL and POSTGRES_* from .env;
# rclone uses ./rclone.conf unless RCLONE_CONFIG is set.
set -euo pipefail

readonly backup_dir=/var/backups/projectu
readonly work_dir="${backup_dir}/.work"
readonly lock_file=/run/lock/projectu-backup.lock
readonly local_retention_days=7
# A new .env + caddy_data archive once none is younger than 6.5 days: weekly, despite timer jitter.
readonly secrets_interval_minutes=$(((7 * 24 - 12) * 60))
# Upload only recent archives; older ones are already in the bucket (the key cannot delete them).
readonly upload_max_age=48h
readonly ping_timeout_seconds=10

umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  echo "backup: no .env in $(pwd)" >&2
  exit 2
fi

exec 9>"${lock_file}"
if ! flock -n 9; then
  echo "backup: another backup is running (${lock_file})" >&2
  exit 1
fi

# Last assignment of KEY in .env, without one pair of surrounding quotes (as Compose reads it).
env_value() {
  local value double_quoted='^"(.*)"$' single_quoted="^'(.*)'$"
  value="$(sed -n "s/^$1=//p" .env | tail -n 1)"
  if [[ "${value}" =~ ${double_quoted} || "${value}" =~ ${single_quoted} ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s' "${value}"
}

healthchecks_url="$(env_value HEALTHCHECKS_BACKUP_URL)"
if [[ -n "${healthchecks_url}" && ! "${healthchecks_url}" =~ ^https://[^[:space:]]+$ ]]; then
  echo "backup: HEALTHCHECKS_BACKUP_URL must be an https URL; continuing without pings" >&2
  healthchecks_url=""
fi

# $1: '' (success), /start or /fail; $2: body, stored by Healthchecks as diagnostics.
# A 200 alone does not mean the ping counted (DATA-SOURCES.md §9): the body must be exactly OK.
ping_healthchecks() {
  local response
  [[ -n "${healthchecks_url}" ]] || return 0
  if ! response="$(curl -fsS --max-time "${ping_timeout_seconds}" --retry 3 \
    --data-raw "$2" "${healthchecks_url}$1")"; then
    echo "backup: Healthchecks ping ${1:-success} failed" >&2
    return 1
  fi
  if [[ "${response}" != OK ]]; then
    echo "backup: Healthchecks did not accept the ping ${1:-success}: ${response:0:200}" >&2
    return 1
  fi
}

# $@: backup:record options. The one-off backend container reads DATABASE_URL from compose.yaml.
record_run() {
  docker compose run --rm -T backend node src/cli.ts backup:record --started-at "${started_at}" "$@"
}

started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
step="configuration"
recorded=false

finish() {
  local status=$? message
  trap - EXIT
  rm -rf "${work_dir}"
  rm -f "${backup_dir}"/*.partial
  if ((status == 0)); then
    return
  fi
  message="backup failed during ${step} (exit ${status}); details: journalctl -u projectu-backup"
  echo "backup: ${message}" >&2
  if [[ "${recorded}" == false ]]; then
    record_run --outcome failure --message "${message}" ||
      echo "backup: could not record the failed run" >&2
  fi
  ping_healthchecks /fail "${message}" || echo "backup: nobody was told about the failure" >&2
  exit "${status}"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

ping_healthchecks /start "" || echo "backup: continuing without the start ping" >&2

age_recipient="$(env_value AGE_RECIPIENT)"
rclone_destination="$(env_value RCLONE_DESTINATION)"
postgres_user="$(env_value POSTGRES_USER)"
postgres_db="$(env_value POSTGRES_DB)"
export RCLONE_CONFIG="${RCLONE_CONFIG:-$(pwd)/rclone.conf}"
if [[ ! "${age_recipient}" =~ ^age1[0-9a-z]+$ ]]; then
  echo "backup: AGE_RECIPIENT in .env must be an age public key (age1...)" >&2
  exit 2
fi
if [[ ! "${rclone_destination}" =~ ^[A-Za-z0-9_.-]+:[^[:space:]]*$ ]]; then
  echo "backup: RCLONE_DESTINATION in .env must be <remote>:<path>" >&2
  exit 2
fi
if [[ ! -f "${RCLONE_CONFIG}" ]]; then
  echo "backup: rclone configuration ${RCLONE_CONFIG} not found" >&2
  exit 2
fi

mkdir -p "${backup_dir}"
chmod 700 "${backup_dir}"
rm -rf "${work_dir}"
rm -f "${backup_dir}"/*.partial
stamp="$(TZ=Europe/Bratislava date +%Y%m%d-%H%M)"
created=()

step="database dump"
db_file="db-${stamp}.dump.age"
echo "backup: dumping the database into ${db_file}"
# Inside the container pg_dump connects over the local socket, which needs no password.
docker compose exec -T postgres \
  pg_dump -U "${postgres_user:-projectu}" -d "${postgres_db:-projectu}" -Fc |
  age -r "${age_recipient}" -o "${backup_dir}/${db_file}.partial"
mv "${backup_dir}/${db_file}.partial" "${backup_dir}/${db_file}"
created+=("${db_file}")

step="secrets archive"
if [[ -z "$(find "${backup_dir}" -maxdepth 1 -type f -name 'secrets-*.tar.age' \
  -mmin -"${secrets_interval_minutes}" -print -quit)" ]]; then
  secrets_file="secrets-${stamp}.tar.age"
  echo "backup: archiving .env and caddy_data into ${secrets_file}"
  mkdir -p "${work_dir}"
  docker compose exec -T caddy tar -C /data -cf - . >"${work_dir}/caddy_data.tar"
  tar -cf - .env -C "${work_dir}" caddy_data.tar |
    age -r "${age_recipient}" -o "${backup_dir}/${secrets_file}.partial"
  mv "${backup_dir}/${secrets_file}.partial" "${backup_dir}/${secrets_file}"
  rm -rf "${work_dir}"
  created+=("${secrets_file}")
fi

step="upload"
echo "backup: uploading to ${rclone_destination}"
rclone copy "${backup_dir}" "${rclone_destination}" --include '/*.age' --max-age "${upload_max_age}"

step="local retention"
find "${backup_dir}" -maxdepth 1 -type f -name '*.age' -mtime +"${local_retention_days}" -print -delete

step="recording the run"
size_bytes=0
for file in "${created[@]}"; do
  size_bytes=$((size_bytes + $(stat -c %s "${backup_dir}/${file}")))
done
summary="${created[*]} (${size_bytes} bytes)"
record_run --outcome success --size-bytes "${size_bytes}" --message "${created[*]}"
recorded=true

step="success ping"
ping_healthchecks "" "${summary}"
echo "backup: done: ${summary}"
