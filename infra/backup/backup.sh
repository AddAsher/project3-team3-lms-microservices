#!/bin/sh
# Backups of the six service databases (NFR-002, HLD §4.14, ASSUMPTIONS D-22). Runs in the "backup" container
# (compose.stage.yml, image postgres:18-alpine: the same pg_dump major version as the server), started by
#   .\scripts\lms.ps1 backup                 a new backup
#   .\scripts\lms.ps1 backup -Name list      list the backups
#   .\scripts\lms.ps1 restore <timestamp>    restore one (lms.ps1 stops the six services first)
#
# Layout in the pgbackups volume: /backups/<env>/<timestamp>/<db>.dump (pg_dump custom format), one folder per run,
# timestamp in UTC (20261218T221500Z). The newest LMS_BACKUP_KEEP runs are kept (default 7). A run that fails
# leaves only a ".partial" folder, which the next run removes.
#
# The superuser password is read from the secret file into this process only: never an environment variable of
# the container (docker inspect shows none).
set -eu

DBS="identity_db course_db content_db enrolment_db review_db notification_db"
dir="/backups/${LMS_BACKUP_ENV:?LMS_BACKUP_ENV is not set}"
keep="${LMS_BACKUP_KEEP:-7}"
PGPASSWORD="$(cat "${PGPASSFILE_SOURCE:?PGPASSFILE_SOURCE is not set}")"
export PGPASSWORD

is_timestamp() {
    printf '%s' "$1" | grep -Eq '^[0-9]{8}T[0-9]{6}Z$'
}

list_backups() {
    [ -d "$dir" ] || return 0
    ls -1 "$dir" | grep -E '^[0-9]{8}T[0-9]{6}Z$' | sort || true
}

case "${1:-backup}" in
    backup)
        ts="$(date -u +%Y%m%dT%H%M%SZ)"
        mkdir -p "$dir"
        rm -rf "$dir"/.*.partial
        tmp="$dir/.$ts.partial"
        mkdir -p "$tmp"
        for db in $DBS; do
            pg_dump --format=custom --dbname="$db" --file="$tmp/$db.dump"
            echo "  dumped $db ($(du -k "$tmp/$db.dump" | cut -f1) KB)"
        done
        mv "$tmp" "$dir/$ts"
        echo "Backup $ts done ($dir/$ts)."
        # Keep the newest $keep runs.
        list_backups | sort -r | tail -n "+$((keep + 1))" | while read -r old; do
            rm -rf "${dir:?}/$old"
            echo "  removed old backup $old"
        done
        ;;
    list)
        list_backups
        ;;
    restore)
        ts="${2:-}"
        if ! is_timestamp "$ts" || [ ! -d "$dir/$ts" ]; then
            echo "No backup '$ts'. Backups:" >&2
            list_backups >&2
            exit 1
        fi
        for db in $DBS; do
            owner="${db%_db}_user"
            # Each -c runs on its own (DROP DATABASE can't run in a transaction). FORCE ends leftover connections.
            psql --dbname=postgres -v ON_ERROR_STOP=1 -q \
                -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" \
                -c "CREATE DATABASE \"$db\" OWNER \"$owner\"" \
                -c "REVOKE CONNECT, TEMPORARY ON DATABASE \"$db\" FROM PUBLIC"
            pg_restore --dbname="$db" --exit-on-error "$dir/$ts/$db.dump"
            echo "  restored $db"
        done
        echo "Restore of $ts done."
        ;;
    *)
        echo "Usage: backup.sh backup | list | restore <timestamp>" >&2
        exit 1
        ;;
esac
