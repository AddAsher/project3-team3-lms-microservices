# syntax=docker/dockerfile:1

# ---- Build stage -------------------------------------------------------------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /build

# Dependencies first: this layer is cached until pom.xml changes. The Maven repository is a BuildKit cache
# mount, shared by every image built on the same machine (the 8 images of the stack download each
# dependency once); "locked" stops two parallel builds writing to it at once.
COPY pom.xml .
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    for attempt in 1 2 3; do \
        mvn -B -q dependency:go-offline && exit 0; \
        if [ "$attempt" -lt 3 ]; then sleep "$((attempt * 10))"; fi; \
    done; \
    exit 1

# Tests run in CI and in "mvnw verify", not in the image build.
COPY src ./src
RUN --mount=type=cache,target=/root/.m2,sharing=locked mvn -B -q package -DskipTests && mv target/*.jar app.jar

# Split the jar into layers (dependencies change rarely, application code often), so a
# code-only change rebuilds and pushes only the small "application" layer.
RUN java -Djarmode=tools -jar app.jar extract --layers --destination extracted

# ---- Runtime stage -----------------------------------------------------------
FROM eclipse-temurin:21-jre

# Security updates published after the base image was built (ASSUMPTIONS D-20): the Trivy image scan fails on
# a HIGH or CRITICAL finding that has a fix, and Ubuntu often ships the fix before the base image is rebuilt.
# The Ubuntu 26.04 base image also ships Pebble, its service manager, as a bare binary outside dpkg, so apt
# never updates it and its Go runtime goes stale (CVE-2026-97044 and five more, 2026-12-18). Nothing here runs
# it (the ENTRYPOINT below is java), so it is deleted.
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* \
    && rm -f /usr/bin/pebble

RUN groupadd --system --gid 10001 app \
    && useradd --system --uid 10001 --gid app --no-create-home --shell /usr/sbin/nologin app

WORKDIR /app

# D-04: cache DNS answers for 5 s (the JVM default is 30 s), so requests spread across the
# replicas Docker DNS returns. Loaded with -Djava.security.properties in the ENTRYPOINT.
RUN printf 'networkaddress.cache.ttl=5\nnetworkaddress.cache.negative.ttl=5\n' > /app/dns.java.security

# Least-changing layer first.
COPY --from=build --chown=app:app /build/extracted/dependencies/ ./
COPY --from=build --chown=app:app /build/extracted/spring-boot-loader/ ./
COPY --from=build --chown=app:app /build/extracted/snapshot-dependencies/ ./
COPY --from=build --chown=app:app /build/extracted/application/ ./
USER app

EXPOSE 8084

# curl ships with the base image, so no extra packages are installed for this.
HEALTHCHECK --interval=15s --timeout=3s --start-period=60s --retries=3 \
    CMD curl -fsS "http://localhost:${SERVER_PORT:-8084}/actuator/health/readiness" || exit 1

# Container-aware heap sizing. Add more JVM flags at run time with JAVA_TOOL_OPTIONS.
ENTRYPOINT ["java", "-XX:MaxRAMPercentage=75", "-XX:+ExitOnOutOfMemoryError", "-Djava.security.properties=/app/dns.java.security", "-jar", "/app/app.jar"]
