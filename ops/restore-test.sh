#!/usr/bin/env bash
# Restore drill (DEPLOYMENT.md §7), run by the owner on the server: sudo ./ops/restore-test.sh
# Steps: ask for the age identity (not echoed; kept in /dev/shm, removed on exit) → check that it
# belongs to AGE_RECIPIENT → rclone the newest db-*.dump.age from the bucket → age -d | pg_restore
# into a throwaway postgres:18 container → row-count sanity query → backup:record --kind restore_drill.
# The throwaway database has no network and keeps its data directory in RAM, so neither the
# identity nor the decrypted data is written to the server's disk.
# A failure after the identity was accepted records a failed drill. Healthchecks is not pinged:
# its backup check belongs to the nightly ops/backup.sh.
# Reads AGE_RECIPIENT and RCLONE_DESTINATION from .env; rclone uses ./rclone.conf unless
# RCLONE_CONFIG is set.
set -euo pipefail

readonly lock_file=/run/lock/projectu-restore-test.lock
readonly container=projectu-restore-test
readonly postgres_image=postgres:18
readonly drill_db=restore_test
readonly data_dir_size=2g
readonly ready_timeout_seconds=60
# Without these a dump would not bring the app back: the applied migrations, the settings row
# seeded by migration 0001 and the owner's passkey (setup done in P0-10d).
readonly required_tables=(drizzle.__drizzle_migrations public.app_settings public.webauthn_credential)

umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."
if [[ ! -f .env ]]; then
  echo "restore-test: no .env in $(pwd)" >&2
  exit 2
fi
if [[ ! -t 0 ]]; then
  echo "restore-test: run it from a terminal: it asks for the age identity" >&2
  exit 2
fi

exec 9>"${lock_file}"
if ! flock -n 9; then
  echo "restore-test: another restore drill is running (${lock_file})" >&2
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

# $@: backup:record options. The one-off backend container reads DATABASE_URL from compose.yaml.
record_run() {
  docker compose run --rm -T backend node src/cli.ts backup:record --kind restore_drill \
    --started-at "${started_at}" "$@"
}

started_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
step="configuration"
record_failure=false
identity_file=""
work_dir=""
container_created=false

finish() {
  local status=$? message
  trap - EXIT
  if [[ -n "${identity_file}" ]]; then
    rm -f "${identity_file}"
  fi
  if [[ "${container_created}" == true ]]; then
    docker rm -f -v "${container}" >/dev/null ||
      echo "restore-test: could not remove the container ${container}" >&2
  fi
  if [[ -n "${work_dir}" ]]; then
    rm -rf "${work_dir}"
  fi
  if ((status == 0)); then
    return
  fi
  message="restore drill failed during ${step} (exit ${status})"
  echo "restore-test: ${message}" >&2
  if [[ "${record_failure}" == true ]]; then
    record_run --outcome failure --message "${message}" ||
      echo "restore-test: could not record the failed drill" >&2
  fi
  exit "${status}"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

age_recipient="$(env_value AGE_RECIPIENT)"
rclone_destination="$(env_value RCLONE_DESTINATION)"
export RCLONE_CONFIG="${RCLONE_CONFIG:-$(pwd)/rclone.conf}"
if [[ ! "${age_recipient}" =~ ^age1[0-9a-z]+$ ]]; then
  echo "restore-test: AGE_RECIPIENT in .env must be an age public key (age1...)" >&2
  exit 2
fi
if [[ ! "${rclone_destination}" =~ ^[A-Za-z0-9_.-]+:[^[:space:]]*$ ]]; then
  echo "restore-test: RCLONE_DESTINATION in .env must be <remote>:<path>" >&2
  exit 2
fi
if [[ ! -f "${RCLONE_CONFIG}" ]]; then
  echo "restore-test: rclone configuration ${RCLONE_CONFIG} not found" >&2
  exit 2
fi

step="age identity"
identity_file="$(mktemp /dev/shm/projectu-restore-test.XXXXXX)"
# read and printf are builtins: the identity never appears in a process list or on the disk.
IFS= read -rs -p "Paste the age identity (the AGE-SECRET-KEY-1... line), then Enter: " identity
echo
identity="${identity//[[:space:]]/}"
if [[ ! "${identity}" =~ ^AGE-SECRET-KEY-1[0-9A-Z]+$ ]]; then
  echo "restore-test: that is not an age identity (AGE-SECRET-KEY-1...)" >&2
  exit 2
fi
printf '%s\n' "${identity}" >"${identity_file}"
unset identity
if [[ "$(age-keygen -y "${identity_file}")" != "${age_recipient}" ]]; then
  echo "restore-test: this identity does not belong to AGE_RECIPIENT in .env" >&2
  exit 2
fi
record_failure=true

step="finding the newest dump"
# Archive names sort by time (db-YYYYMMDD-HHMM.dump.age); hidden B2 files are not listed.
dump_file="$(rclone lsf "${rclone_destination}" --files-only --include '/db-*.dump.age' |
  sort | tail -n 1)"
if [[ -z "${dump_file}" ]]; then
  echo "restore-test: no db-*.dump.age in ${rclone_destination}" >&2
  exit 1
fi
if [[ "${rclone_destination}" == *: ]]; then
  remote_file="${rclone_destination}${dump_file}"
else
  remote_file="${rclone_destination%/}/${dump_file}"
fi

step="download"
echo "restore-test: downloading ${remote_file}"
work_dir="$(mktemp -d /var/tmp/projectu-restore-test.XXXXXX)"
rclone copyto "${remote_file}" "${work_dir}/${dump_file}"
size_bytes="$(stat -c %s "${work_dir}/${dump_file}")"

step="starting the throwaway database"
if docker container inspect "${container}" >/dev/null 2>&1; then
  echo "restore-test: removing the container ${container} left by an earlier drill"
  docker rm -f -v "${container}" >/dev/null
fi
container_created=true
# No network: psql and pg_restore reach it through docker exec, so trust authentication is safe.
docker run --detach --name "${container}" --network none \
  --security-opt no-new-privileges:true \
  --tmpfs "/var/lib/postgresql:rw,size=${data_dir_size}" \
  --env POSTGRES_HOST_AUTH_METHOD=trust --env POSTGRES_DB="${drill_db}" \
  "${postgres_image}" >/dev/null

step="waiting for the throwaway database"
# During initialisation the entrypoint's temporary server listens on the socket only, so a TCP
# check on 127.0.0.1 succeeds only once the final server is up.
deadline=$((SECONDS + ready_timeout_seconds))
until docker exec "${container}" pg_isready -q -h 127.0.0.1 -U postgres -d "${drill_db}"; do
  if [[ "$(docker container inspect -f '{{.State.Running}}' "${container}")" != true ]] ||
    ((SECONDS >= deadline)); then
    echo "restore-test: the throwaway database did not start; its last log lines:" >&2
    docker logs --tail 50 "${container}" >&2
    exit 1
  fi
  sleep 1
done

step="decryption and restore"
echo "restore-test: decrypting ${dump_file} and restoring it into a throwaway ${postgres_image}"
# One transaction: any error fails the drill instead of leaving a partial database.
age -d -i "${identity_file}" "${work_dir}/${dump_file}" |
  docker exec -i "${container}" pg_restore -U postgres -d "${drill_db}" \
    --no-owner --no-privileges --single-transaction --exit-on-error

step="sanity query"
counts="$(docker exec -i "${container}" psql -U postgres -d "${drill_db}" \
  -X -q -A -t -F $'\t' -v ON_ERROR_STOP=1 <<'SQL'
SELECT table_schema || '.' || table_name,
  (xpath('/row/n/text()', query_to_xml(
    format('SELECT count(*) AS n FROM %I.%I', table_schema, table_name), false, true, '')))[1]
    ::text::bigint
FROM information_schema.tables
WHERE table_type = 'BASE TABLE' AND table_schema NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1;
SQL
)"
echo "restore-test: rows per table in the restored database:"
while IFS=$'\t' read -r table rows; do
  printf '  %-40s %10s\n' "${table}" "${rows}"
done <<<"${counts}"

missing=()
for table in "${required_tables[@]}"; do
  rows="$(awk -F '\t' -v table="${table}" '$1 == table { print $2 }' <<<"${counts}")"
  if [[ -z "${rows}" || "${rows}" -eq 0 ]]; then
    missing+=("${table}")
  fi
done
if ((${#missing[@]} > 0)); then
  echo "restore-test: missing or empty in the restored database: ${missing[*]}" >&2
  exit 1
fi
table_count="$(wc -l <<<"${counts}")"
total_rows="$(awk -F '\t' '{ total += $2 } END { print total }' <<<"${counts}")"

step="recording the drill"
summary="${dump_file}: ${table_count} tables, ${total_rows} rows restored"
record_run --outcome success --size-bytes "${size_bytes}" --message "${summary}"
record_failure=false
echo "restore-test: done: ${summary}"
