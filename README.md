# P3 — LMS Microservices

Revature Project 3: converting the P2 LMS modular monolith into independently deployable Spring Boot microservices.

- Design: [`docs/`](docs/) (HLD/LLD, backlog workbook)
- **Assumptions and design decisions: [`docs/ASSUMPTIONS.md`](docs/ASSUMPTIONS.md)** — read this first; it resolves conflicts between the provided documents.
- Architecture decision records: [`docs/adr/`](docs/adr/) 

## Services

| Service | Folder | Owner |
|---|---|---|
| identity-service | `services/identity-service` | M1 |
| course-service | `services/course-service` | M2 |
| content-service | `services/content-service` | M3 |
| enrolment-assessment-service | `services/enrolment-assessment-service` | M4 |
| review-service | `services/review-service` | M5 |
| notification-reporting-service | `services/notification-reporting-service` | M6 |
| api-gateway | `platform/api-gateway` | M1 |
| config-server | `platform/config-server` | M1 |

## Repository layout

```
services/      six business services (each its own Spring Boot app, pom.xml, Dockerfile)
platform/      api-gateway, config-server
contracts/     openapi/ specs and events/ JSON Schemas — the only thing services share
config-repo/   files served by config-server ({service}-{profile}.yml)
infra/         compose/, observability/, kafka/, db/
frontend/      React + TypeScript + Vite
tests/         api/ (curl), e2e/ (Playwright), perf/ (k6)
docs/          design docs, ADRs, assumptions, runbook
```

## Prerequisites

Java 21 · Maven 3.9+ (or `./mvnw`) · Docker Desktop with 8–10 GB RAM allocated · Node.js 22 LTS · Git · GitHub CLI

## Run locally

_Added in P3-PLT-005 (Sprint 1, D2)._ Target: `make up ENV=dev` starts the full stack.

## How we work

- Trunk-based: branch off `main`, merge back within 1–2 days via PR. No `develop` branch.
- Branch names: `feature/P3-<story-id>-<slug>` or `fix/P3-<story-id>-<slug>`, e.g. `feature/P3-ID-001-login`.
- Conventional commits: `feat(identity): login endpoint`, `test(course): publish transitions`, `chore(ci): ...`.
- Every PR links its backlog issue (`Closes #12`), includes tests, and passes CI. Squash merge.
- Never commit secrets. Copy `.env.example` to `.env.dev` (git-ignored).
- Do not import another service's classes or read another service's database. Cross-service calls go through REST or Kafka, defined in `contracts/`.
