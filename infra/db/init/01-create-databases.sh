#!/bin/bash
# Creates one database and one login user per service (ASSUMPTIONS D-02).
# Run once by the postgres image, only when the data volume is empty. After changing this file,
# run ".\scripts\lms.ps1 reset" (deletes the volume) so it runs again.
#
# Each user owns its database. CONNECT is revoked from PUBLIC, so a service user cannot even
# connect to another service's database. Passwords come from the environment (compose passes them
# from .env.dev); none are written here.
set -euo pipefail

create_service_database() {
    local name="$1" password="$2"
    psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
        -v db="${name}_db" -v usr="${name}_user" -v pw="$password" <<'SQL'
CREATE ROLE :"usr" LOGIN PASSWORD :'pw';
CREATE DATABASE :"db" OWNER :"usr";
REVOKE CONNECT, TEMPORARY ON DATABASE :"db" FROM PUBLIC;
SQL
    echo "created ${name}_db owned by ${name}_user"
}

create_service_database identity     "${IDENTITY_DB_PASSWORD:?IDENTITY_DB_PASSWORD is not set}"
create_service_database course       "${COURSE_DB_PASSWORD:?COURSE_DB_PASSWORD is not set}"
create_service_database content      "${CONTENT_DB_PASSWORD:?CONTENT_DB_PASSWORD is not set}"
create_service_database enrolment    "${ENROLMENT_DB_PASSWORD:?ENROLMENT_DB_PASSWORD is not set}"
create_service_database review       "${REVIEW_DB_PASSWORD:?REVIEW_DB_PASSWORD is not set}"
create_service_database notification "${NOTIFICATION_DB_PASSWORD:?NOTIFICATION_DB_PASSWORD is not set}"
