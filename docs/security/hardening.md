# Security scans and hardening

This page explains, in plain words, what the automatic security checks look for, how to run them yourself and
what was hardened in M5 (P3-SEC-001, NFR-008). It goes with [`gateway.md`](gateway.md) and
[`identity.md`](identity.md). The decisions are in [`ASSUMPTIONS.md`](../ASSUMPTIONS.md) D-20; how CI runs them
and how to read a red run is in [`CI.md`](../CI.md).

## The short version

- **Every PR is scanned** for committed secrets, for dependencies and images with known vulnerabilities, and for
  settings that open too much (actuator, CORS, Swagger in prod).
- **It fails only on what we can fix:** a CRITICAL or HIGH vulnerability for which a fixed version exists. A
  vulnerability with no fix yet is not reported (we can't act on it); it is reported as soon as a fix ships.
- **The same scans run on your machine** with one command: `.\scripts\security-scan.ps1` (needs Docker).
- **Nothing is hidden quietly:** an accepted finding is written down with its reason, in `.trivyignore` or
  `.gitleaks.toml`, and listed below.
- **The gateway adds browser security headers** to every answer, and the actuator shows only health and metrics.

## What each scan catches

| Scan | Tool | Looks at | Catches | Fails when |
|---|---|---|---|---|
| **secrets** | gitleaks 8.30.1 (Docker image) | Every commit (on a PR: the PR's commits) | Passwords, API keys, private keys, tokens committed to git, even if a later commit deleted them | Anything matches a rule and is not on the allowlist |
| **dependencies** | Trivy 0.77.0 | Every `pom.xml` with its full dependency tree, and `frontend/package-lock.json` (production dependencies) | Libraries with a published CVE, including ones that come in indirectly (for example through Kafka) | A CRITICAL or HIGH CVE has a fixed version |
| **images** | Trivy 0.77.0 | Each built image: the Ubuntu packages of the Java base image and every jar in `/app/lib`; for `web` (the frontend, ME8) the Alpine packages of the nginx image | Old OS packages (glibc, openssl, ...) and vulnerable jars as they actually ship | Same as dependencies |
| **hardening** | `scripts/check-hardening.ps1` | All `application*.yml`, `config-repo/`, the compose files, `.env.example`, Java code | An actuator endpoint other than health/prometheus, a CORS wildcard, Swagger left on in prod | Any of these |

Why Trivy and not OWASP dependency-check: one tool covers both the poms and the images, it needs no API key, and
its database downloads in seconds instead of ten minutes (D-20).

## How to run the scans yourself

From the repository root, with Docker running (Windows PowerShell 5.1 or PowerShell 7):

```powershell
.\scripts\security-scan.ps1                                  # everything, as CI does (about 5 minutes)
.\scripts\security-scan.ps1 -Scan secrets                    # just gitleaks
.\scripts\security-scan.ps1 -Scan dependencies               # just the poms
.\scripts\security-scan.ps1 -Scan images -Image course-service   # build and scan one image
.\scripts\security-scan.ps1 -Scan images -NoBuild            # scan the lms/*:dev images you already have
.\scripts\security-scan.ps1 -Scan images -NoCache           # rebuild without Docker's cache (newest OS fixes)
.\scripts\security-scan.ps1 -Scan hardening                  # or .\scripts\check-hardening.ps1
```

It prints a table per finding (CVE, package, installed version, fixed version, where), a summary with PASS or
FAIL per scan, and exits with 1 if any scan failed. The JSON reports are in `%TEMP%\lms-security-scan`.

**A dependency finding:** the table says which pom and which version fixes it.

1. If the library's version comes from Spring Boot or Spring Cloud (most do), check whether a newer Boot or Cloud
   patch release has it, and bump `spring-boot-starter-parent` or the `spring-cloud.version` property.
2. If it doesn't, pin the library in your pom's `<dependencyManagement>` to the fixed version, with a comment
   naming the CVE and saying when to remove the pin. identity-service's pom has an example.
3. Run `.\mvnw.cmd verify` and the scan again.

**An image finding** in an OS package: the runtime stage runs `apt-get upgrade`, but Docker caches that step, so
rebuild without the cache: `.\scripts\security-scan.ps1 -Scan images -NoCache` (then `.\scripts\lms.ps1 up` uses
the fresh images). CI always builds without a cache. If Ubuntu has no fix yet, the scan doesn't report it.
A finding in a file no package owns (`dpkg -S <path>` finds nothing) is not fixed by `apt-get upgrade`: the
runtime stage deletes `/usr/bin/pebble` for that reason (Ubuntu 26.04's service manager, a Go binary we never
run; Go stdlib CVE-2026-97044, -97047, -97048, -97049, -97050, -97053, found 2026-12-18).

**A secret was found:** the secret is in git history, so treat it as leaked. Change it where it is used first
(new password, new key), then remove it from the code. Deleting the file in a new commit does not remove it from
history. If it is a false positive (an example value, not a real secret), add a narrow allowlist entry to
`.gitleaks.toml` (one rule, the path and the value) with a comment saying why, and add it to the table below.

## The ignore files

Only two kinds of finding may be accepted: **no fix exists**, or a **genuine false positive**. Each entry has its
reason next to it in the file and is listed here. Lowering the severity or turning a rule off is never the fix.

### `.trivyignore`

No entries. Every CRITICAL or HIGH finding on 2026-12-13 has a fixed version, so each one is fixed or reported
to its owner (below), not ignored. The file holds only the rules for adding an entry.

### `.gitleaks.toml`

The default gitleaks rules, plus three narrow allowlists. Before them the full history gave 9 findings, all of
them false positives; after them, 0. A real secret in the same files is still found (tested by planting one).

| Rule | Where | What it matched | Why it is not a secret |
|---|---|---|---|
| `generic-api-key` | `tests/api/*.ps1`, `docs/*.md`, `README.md` files | `api-gateway:8090/actuator/...` | An address (host, port, path): the rule reads `api-gateway:` as a key name |
| `generic-api-key` | `services/*/.../api/ApiExamples.java` | Two exact values: an example access token whose signature is the word "signature", and base64 for "Bob knows this is not a real token" | Example values shown in Swagger |
| `private-key` | `identity-service/.../security/JwtKeyProvider.java` | The text `-----BEGIN PRIVATE KEY-----` | The code checks a key file for this header; the real dev key is made at runtime in `secrets/` (git-ignored) |

## Scan results (M5, 2026-12-13)

| | Before | After | Left |
|---|---|---|---|
| Secrets (gitleaks, 36 commits) | 9 (all false positives) | 0 | none |
| Dependencies (poms) | 12 HIGH, 0 CRITICAL | 6 HIGH, 0 CRITICAL | course-service, content-service |
| Images (8) | 44 HIGH, 0 CRITICAL | 6 HIGH, 0 CRITICAL | course-service, content-service |

What was fixed:

- **glibc CVE-2026-136270** (`libc6`, `libc-bin`, `libc-gconv-modules-extra`, `locales` 2.43-2ubuntu2.7, fixed in
  2.8), in all eight images: the newest `eclipse-temurin:21-jre` still ships 2.7, so the runtime stage of every
  Dockerfile now runs `apt-get upgrade`. 32 findings.
- **lz4-java 1.11.2 (CVE-2026-106451) and snappy-java 1.1.10.7 (CVE-2026-93451, CVE-2026-108106)**, which come
  with kafka-clients 4.2.2 (Spring Boot 4.1.3): pinned to 1.11.4 and 1.1.10.11 (the versions kafka-clients
  4.3.2 ships) in identity-service and api-gateway. No Boot or Cloud property manages these two libraries,
  there is no kafka-clients 4.2.3, and raising `kafka.version` to 4.3 would put a client minor version under
  Spring Kafka that Boot 4.1 was not tested with. Remove the pins when Boot's `kafka.version` brings the fixed
  versions. 12 findings (6 in poms, 6 in images).
- **Tomcat 11.0.27 (CVE-2026-118028, CRITICAL)**, which comes with Spring Boot 4.1.3 (reported 2026-12-26):
  `tomcat.version` set to 11.0.30, the version Boot 4.1.4 ships, in config-server and the six services.
  api-gateway runs on Netty and has no Tomcat. Remove the property when the parent is 4.1.4 or newer.
  14 findings (7 in poms, 7 in images).

Left for their owners (the same three CVEs, same fix: copy the two pins from identity-service's pom):

| Owner | File | Dependency | CVE | Fixed version |
|---|---|---|---|---|
| Tushar (M2) | `services/course-service/pom.xml` (and its image) | `at.yawk.lz4:lz4-java` 1.11.2 | CVE-2026-106451 | 1.11.4 |
| Tushar (M2) | `services/course-service/pom.xml` (and its image) | `org.xerial.snappy:snappy-java` 1.1.10.7 | CVE-2026-93451, CVE-2026-108106 | 1.1.10.9 (pin 1.1.10.11) |
| Orestes (M3) | `services/content-service/pom.xml` (and its image) | `at.yawk.lz4:lz4-java` 1.11.2 | CVE-2026-106451 | 1.11.4 |
| Orestes (M3) | `services/content-service/pom.xml` (and its image) | `org.xerial.snappy:snappy-java` 1.1.10.7 | CVE-2026-93451, CVE-2026-108106 | 1.1.10.9 (pin 1.1.10.11) |

Until those two poms are fixed, the `dependencies` job and the `image (course-service)` and
`image (content-service)` jobs are red.

## Browser security headers (gateway)

The gateway adds these to **every** answer: the services' answers, its own errors (401, 403, 404, 429, 503) and
the Swagger UI. Each is sent exactly once (`SecurityHeadersWebFilter`, `SecurityHeadersTest`,
`gateway-security.ps1` check 12, `swagger-check.ps1` check 1b).

| Header | Value | What it does |
|---|---|---|
| `Content-Security-Policy` (API) | `default-src 'none'; frame-ancestors 'none'` | An API answer is JSON, never a web page: if a browser ever shows one, it may load nothing and run nothing, and no other site may put it in a frame |
| `Content-Security-Policy` (Swagger UI: `/swagger-ui.html`, `/swagger-ui/**`, `/webjars/**`) | `default-src 'none'; script-src 'self'; style-src 'self' 'sha256-RL3i...'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` | The page may load scripts, styles and fonts only from the gateway itself and call only the gateway. No `'unsafe-inline'`: the one inline stylesheet (the colours of the Swagger logo) is allowed by its exact hash, which a test checks against the bundled Swagger UI. Checked in a browser: the UI loads, switches services and runs "Try it out" with no policy violation |
| `Referrer-Policy` | `no-referrer` | Links from our pages don't tell other sites which page the user came from |
| `X-Content-Type-Options` | `nosniff` | The browser trusts the declared content type (JSON stays JSON, never runs as a script) |
| `Permissions-Policy` | `accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()` | Pages from the gateway can't ask for the camera, microphone, location, motion sensors, payment or USB |
| `X-Frame-Options` | `DENY` | Spring Security's default, kept for old browsers that don't read `frame-ancestors` |

**`Strict-Transport-Security` (HSTS) in stage and prod-like only:** HSTS tells a browser "only ever use HTTPS for
this site", which only makes sense once the site has HTTPS. Dev runs plain HTTP and sends none. Stage and prod-like
have a TLS edge (ME7, [ENVIRONMENTS.md](../ENVIRONMENTS.md)), which adds `Strict-Transport-Security: max-age=31536000`
to every HTTPS answer (API on 8443, web app on 5443) and never to plain HTTP (port 8080 only redirects).
`gateway-security.ps1` check 12 checks both cases.

## Actuator: health and prometheus only

Spring Boot's actuator can show a lot (settings, beans, environment, log levels). Every service, the gateway's
internal management port (8090) and config-server now expose **only**:

- `health` (with `/readiness` and `/liveness`): Docker, the HA edge and the scripts use it;
- `prometheus`: metrics for M6's monitoring.

Everything else, including `/actuator/info`, answers 404 (on a service's own port without a token it is 401 first,
like any unknown path). The gateway's public port 8080 has no actuator at all. CORS on the gateway is an explicit
list of origins (no `*`), and the prod profile turns off Swagger and the API documents.
`check-hardening.ps1` checks all three in every config file on every PR.

## Future work

| Item | Why it is not done yet |
|---|---|
| **Image signing** (e.g. cosign) | Images are pushed to GHCR since P3-CI-002 (docs/CD.md), but nothing signs them yet; a signature would go with each pushed digest |
| **SBOM per image** (e.g. `trivy image --format cyclonedx`) | Images and releases exist since P3-CI-002; an SBOM per image is not generated yet |
| **Automated dependency update PRs** | Not added in M5 by agreement; until then the weekly scan says when a bump is needed |
