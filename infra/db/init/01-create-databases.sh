#!/bin/bash
# Creates one database and one login user per service (ASSUMPTIONS D-02).
# Run once by the postgres image, only when the data volume is empty. After changing this file,
# run ".\scripts\lms.ps1 reset" (deletes the volume) so it runs again.
#
# Each user owns its database. CONNECT is revoked from PUBLIC, so a service user cannot even
# connect to another service's database. Passwords are never written here. Each one comes from either
#   <NAME>_DB_PASSWORD_FILE  a file, e.g. a docker secret in /run/secrets (stage and prod-like, D-22), or
#   <NAME>_DB_PASSWORD       the environment (dev: compose passes it from .env.dev).
# The file wins when both are set, like the postgres image's own POSTGRES_PASSWORD_FILE.
set -euo pipefail

# Prints the password for one service: from the file named by ${var}_FILE, else from ${var}.
password_of() {
    local var="$1" file_var="${1}_FILE"
    if [ -n "${!file_var:-}" ]; then
        if [ ! -r "${!file_var}" ]; then
            echo "${file_var} points to ${!file_var}, which is not a readable file" >&2
            return 1
        fi
        cat "${!file_var}"
    elif [ -n "${!var:-}" ]; then
        printf '%s' "${!var}"
    else
        echo "Set ${var} or ${file_var}" >&2
        return 1
    fi
}

create_service_database() {
    local name="$1" password
    password="$(password_of "$2")"
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
        -v db="${name}_db" -v usr="${name}_user" -v pw="$password" <<'SQL'
CREATE ROLE :"usr" LOGIN PASSWORD :'pw';
CREATE DATABASE :"db" OWNER :"usr";
REVOKE CONNECT, TEMPORARY ON DATABASE :"db" FROM PUBLIC;
SQL
    echo "created ${name}_db owned by ${name}_user"
}

create_service_database identity     IDENTITY_DB_PASSWORD
create_service_database course       COURSE_DB_PASSWORD
create_service_database content      CONTENT_DB_PASSWORD
create_service_database enrolment    ENROLMENT_DB_PASSWORD
create_service_database review       REVIEW_DB_PASSWORD
create_service_database notification NOTIFICATION_DB_PASSWORD
