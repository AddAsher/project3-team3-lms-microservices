# The web container (ME8, ASSUMPTIONS D-24): the production build of the React app, served by nginx.
#   .\scripts\lms.ps1 up            builds and starts it with the stack: http://localhost:5173
#   .\scripts\lms.ps1 rebuild web   after a frontend change
#
# Build once, run anywhere (ME7, P3-CI-002): the gateway URL the browser calls is read when the container
# starts, from LMS_API_BASE_URL (nginx/40-lms-config.sh writes /config.js and the CSP's connect-src). The
# build arg VITE_API_BASE_URL (default http://localhost:8080) is only the image's default for it, so dev runs
# the image unchanged. The image holds only static files and nginx: no Node, no source.

# ---- Build: Node 22, npm ci, type-check, vite build and the bundle check -------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
# Cypress is a dev dependency for the E2E tests; its 500 MB binary is not needed to build.
ENV CYPRESS_INSTALL_BINARY=0
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG VITE_API_BASE_URL=http://localhost:8080
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
# The bundle check: no demo password, mock session or key material in what nginx serves.
RUN npm run build && npm run check:bundle

# ---- Runtime: nginx (same version as the HA edge), non-root ------------------------------------------------
FROM nginx:1.30-alpine
# OS fixes newer than the base image (CI builds without a cache, like the Java images' apt-get upgrade).
RUN apk upgrade --no-cache \
    && rm -f /etc/nginx/conf.d/default.conf
COPY nginx/nginx.conf /etc/nginx/nginx.conf
# A template: __API_ORIGIN__ is filled in at container start (the CSP lets the page call only itself and
# the gateway).
COPY nginx/security-headers.conf /etc/nginx/security-headers.conf
# Run by the nginx image's entrypoint before nginx starts (writes to /tmp/lms; the file system is read-only).
COPY --chmod=0755 nginx/40-lms-config.sh /docker-entrypoint.d/40-lms-config.sh
ARG VITE_API_BASE_URL=http://localhost:8080
ENV LMS_API_BASE_URL=${VITE_API_BASE_URL}
COPY --from=build /app/dist /usr/share/nginx/html
# Runs as the image's unprivileged nginx user (uid 101): port 8080, pid and temp files in /tmp.
USER nginx
EXPOSE 8080
