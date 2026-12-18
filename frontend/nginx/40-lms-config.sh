#!/bin/sh
# Runtime config for the web container (ME7, ASSUMPTIONS D-22): the same image in every environment
# (build once, P3-CI-002), so the gateway URL the browser calls is read when the container starts, not baked
# into the bundle. The nginx image's entrypoint runs this before nginx starts.
#
# LMS_API_BASE_URL   the gateway as the browser sees it, e.g. https://localhost:8443 (stage, prod-like).
#                    The image's default is the build arg VITE_API_BASE_URL (http://localhost:8080), so dev is
#                    unchanged.
#
# Writes two files to /tmp (the file system is read-only, /tmp is a tmpfs):
#   /tmp/lms/config.js              window.__LMS_CONFIG__ = {"apiBaseUrl":"..."}; served as /config.js
#   /tmp/lms/security-headers.conf  the browser security headers, connect-src set to the gateway's origin
set -eu

url="${LMS_API_BASE_URL:-}"
# Only a plain http(s) URL: it goes into JavaScript and into an nginx header, so no quotes, spaces or ";".
if ! printf '%s' "$url" | grep -Eq '^https?://[A-Za-z0-9.-]+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$'; then
    echo "40-lms-config.sh: LMS_API_BASE_URL '$url' is not an http(s) URL such as https://localhost:8443" >&2
    exit 1
fi
origin=$(printf '%s' "$url" | sed -E 's#^(https?://[^/]+).*#\1#')

mkdir -p /tmp/lms
printf 'window.__LMS_CONFIG__ = {"apiBaseUrl":"%s"};\n' "$url" > /tmp/lms/config.js
sed "s#__API_ORIGIN__#${origin}#g" /etc/nginx/security-headers.conf > /tmp/lms/security-headers.conf
echo "40-lms-config.sh: API base URL ${url} (connect-src ${origin})"
