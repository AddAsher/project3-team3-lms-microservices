# The web container (ME8, ASSUMPTIONS D-24): the production build of the React app, served by nginx.
#   .\scripts\lms.ps1 up            builds and starts it with the stack: http://localhost:5173
#   .\scripts\lms.ps1 rebuild web   after a frontend change
#
# Vite bakes VITE_* values into the bundle at build time, so the gateway URL the browser calls is a build
# arg (default http://localhost:8080). The image holds only static files and nginx: no Node, no source.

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
COPY nginx/security-headers.conf /etc/nginx/security-headers.conf
# The Content-Security-Policy lets the page call only itself and the gateway it was built for.
ARG VITE_API_BASE_URL=http://localhost:8080
RUN sed -i "s#__API_ORIGIN__#${VITE_API_BASE_URL}#g" /etc/nginx/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
# Runs as the image's unprivileged nginx user (uid 101): port 8080, pid and temp files in /tmp.
USER nginx
EXPOSE 8080
