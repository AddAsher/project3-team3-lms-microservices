#!/bin/sh
# First-use files for stage and prod-like on Mac and Linux (make up ENV=stage|prod-like; ASSUMPTIONS D-22).
# scripts/lms.ps1 does the same on Windows. Everything it writes is git-ignored and made only once:
#   .env.<env>            from .env.example: the profile, no passwords (the *_PASSWORD keys say "docker-secret")
#   secrets/<env>/        a random password per database user and for the postgres superuser, the JWT key, and
#                         for prod-like the bootstrap admin's email and password (printed once)
#   secrets/tls/          a self-signed certificate for localhost (shared by stage and prod-like)
# Keys and the certificate are made in a throwaway alpine/openssl container, like the dev JWT key.
set -eu

env="${1:-}"
case "$env" in
    stage) profile=stage ;;
    prod-like) profile=prod ;;
    *) echo "Usage: scripts/env-init.sh stage|prod-like" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/.."

envfile=".env.$env"
if [ ! -f "$envfile" ]; then
    {
        echo "# .env.$env: created by scripts/env-init.sh from .env.example (git-ignored). ASSUMPTIONS D-22."
        echo "# NO passwords here: they are docker secrets in secrets/$env/. The *_PASSWORD keys below only say"
        echo '# "docker-secret" because compose.yml requires them; the override file removes them from every container.'
        sed -e "s/^SPRING_PROFILES_ACTIVE=.*/SPRING_PROFILES_ACTIVE=$profile/" \
            -e 's/^\([A-Z_]*\)=change-me$/\1=docker-secret/' .env.example
        if [ "$env" = prod-like ]; then
            echo ''
            echo '# Strict CORS (prod): the only origin the gateway allows, the web app on the TLS edge. No default in prod.'
            echo 'CORS_ALLOWED_ORIGINS=https://localhost:5443'
        fi
    } > "$envfile"
    echo "Created $envfile (no passwords in it; git-ignored)."
fi

# 18 random bytes as hex, with a letter and a digit around them (meets the sign-up password rules).
random_password() {
    printf 'L%s7' "$(od -An -tx1 -N18 /dev/urandom | tr -d ' \n')"
}

mkdir -p "secrets/$env" secrets/tls
for name in postgres_admin_password identity_db_password course_db_password content_db_password \
        enrolment_db_password review_db_password notification_db_password; do
    if [ ! -f "secrets/$env/$name" ]; then
        random_password > "secrets/$env/$name"
        echo "Created secrets/$env/$name"
    fi
done

openssl_run() {
    docker run --rm -v "$(pwd)/secrets:/out" --entrypoint sh alpine/openssl -c "$1" >/dev/null 2>&1 \
        || { echo "Could not create $2 with the alpine/openssl container" >&2; exit 1; }
}

if [ ! -f "secrets/$env/jwt_private.pem" ]; then
    echo "Creating the $env JWT signing key secrets/$env/jwt_private.pem."
    openssl_run "openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 -out /out/$env/jwt_private.pem && chmod 0644 /out/$env/jwt_private.pem" "secrets/$env/jwt_private.pem"
fi

if [ ! -f secrets/tls/tls.crt ] || [ ! -f secrets/tls/tls.key ]; then
    echo 'Creating a self-signed TLS certificate for localhost in secrets/tls/ (825 days).'
    openssl_run 'openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 825 -subj /CN=localhost -addext subjectAltName=DNS:localhost,IP:127.0.0.1 -keyout /out/tls/tls.key -out /out/tls/tls.crt && chmod 0644 /out/tls/tls.key /out/tls/tls.crt' 'the TLS certificate'
fi

if [ "$env" = prod-like ] && { [ ! -f secrets/prod-like/bootstrap_admin_email ] || [ ! -f secrets/prod-like/bootstrap_admin_password ]; }; then
    password="$(random_password)"
    printf '%s' 'admin@lms.local' > secrets/prod-like/bootstrap_admin_email
    printf '%s' "$password" > secrets/prod-like/bootstrap_admin_password
    echo ''
    echo 'prod-like bootstrap admin (shown ONCE; identity-service creates it when no admin exists):'
    echo '  email:    admin@lms.local'
    echo "  password: $password"
    echo '  Stored in secrets/prod-like/bootstrap_admin_email and bootstrap_admin_password (git-ignored).'
    echo ''
fi
