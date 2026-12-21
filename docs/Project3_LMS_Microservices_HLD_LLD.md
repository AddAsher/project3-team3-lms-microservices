# PROJECT P3 — LMS Monolith to Microservices Conversion

## High-Level Design (HLD) and Low-Level Design (LLD)

Stack: Java 21, Spring Boot 3.5.x with the matching Spring Cloud release train (verify the exact BOM at project start), Spring Cloud Gateway, Spring Cloud Config, Spring Cloud Circuit Breaker (Resilience4j), Spring AI, Apache Kafka, PostgreSQL (one per service), Redis, Docker and Docker Compose, React + TypeScript + Vite, Playwright, JUnit 5, Mockito, Testcontainers, JaCoCo, k6, GitHub Actions.

Document status: Draft v1.0 for team review. Baseline: Project P2 modular monolith (HLD/LLD Updated, Product Backlog, Team Allocation).

---

## 0. How to read this document

- Section 1 states the baseline, scope and interpretation decisions.
- Section 2 lists functional and non-functional requirements.
- Section 3 is the HLD: architecture, decomposition, cross-cutting concerns and data flow.
- Section 4 is the LLD: packages, APIs, ERDs, events, saga, security, configuration and environments.
- Section 5 covers Git branching and repository layout.
- Section 6 covers CI/CD.
- Section 7 covers the test strategy.
- Section 8 covers risks and assumptions.
- The companion workbook `Project3_LMS_Product_and_Sprint_Backlog.xlsx` holds the product backlog, the two sprint backlogs and the day-by-day plan.

---

## 1. Scope, baseline and decisions

### 1.1 Product
A corporate Learning and Training Management System (LMS) for three roles: Administrator, Trainer and Learner. Capabilities: identity, course catalogue and curriculum, learning content and progress, enrolment, assessment (with AI-assisted question drafting), reviews, notifications and reporting.

### 1.2 Baseline (P2 monolith → P3 microservices)
The P2 monolith has six logical modules in one Spring Boot JAR and one shared database. P3 keeps the same six business capabilities and splits them into deployable services.

| P2 module (monolith) | P3 service | Change |
|---|---|---|
| M1 Identity, Users & Roles | identity-service | Owns JWT issuance (RS256), JWKS, users, roles, refresh tokens |
| M2 Course & Curriculum | course-service | Owns courses and categories; answers course-validation commands for the enrolment saga |
| M3 Learning Content & Delivery | content-service | Owns modules, lessons, progress and completion |
| M4 Enrolment & Assessment | enrolment-assessment-service | Owns enrolments (saga orchestrator), assessments, questions, attempts; hosts Spring AI quiz drafting |
| M5 Reviews & Learner Feedback | review-service | Owns reviews and a local eligibility projection built from events |
| M6 Notifications & Reporting | notification-reporting-service | Owns notifications, idempotency log and admin metrics |
| (new) Platform | api-gateway, config-server | Routing, JWT validation, RBAC, rate limiting, Swagger aggregation, central configuration |

### 1.3 Interpretation decisions
1. "product-catalog, sprint-catalog" in the request is read as **Product Backlog** and **Sprint Backlog**.
2. Two sprints of five working days each, six engineers. One point is one member half-day (about four focused hours), so capacity is 6 members × 10 half-days = 60 points per sprint. Sprint 1 commits 55 points and Sprint 2 commits 60 points, which leaves little buffer. Items that do not fit are listed as **Stretch** with a cut order in the workbook.
3. Database per service replaces the P2 shared database. The P2 `team_id` isolation is not needed because P3 is one team, and independent databases are a core microservice rule.
4. The enrolment API becomes asynchronous: `POST` returns `202 Accepted` with status `PENDING`, and the client polls `GET` until `CONFIRMED` or `REJECTED`. This is the cost of a saga.
5. Service discovery uses Docker Compose DNS names. Eureka is not added because Kubernetes will replace it later.
6. Spring AI is used for assessment question drafting. The model provider is configurable and a deterministic stub is used in test and CI, so the build never depends on a paid API.
7. Kafka runs in KRaft mode with a single broker in dev and stage. Partitions and replication factor are configurable for a real cluster.
8. The ELK stack and Loki run side by side: Loki serves Grafana, and ELK serves Kibana for full-text search. Both are sourced from the same JSON logs.
9. k6 is added for load, stress and performance tests. It is not in the requested list, but JMeter or Gatling can replace it. The curl scripts and Playwright cover functional and end-to-end testing as requested.

---

## 2. Requirements

### 2.1 Functional requirements

| ID | Requirement | Actor | Service | Priority |
|---|---|---|---|---|
| FR-001 | Register with email and password; default role is LEARNER | Visitor | identity | Must |
| FR-002 | Login returns an RS256 access token and a refresh token | All | identity | Must |
| FR-003 | View and update own profile | All | identity | Must |
| FR-004 | Administrator assigns or removes roles | ADMIN | identity | Must |
| FR-005 | Administrator activates or deactivates accounts; inactive users cannot log in | ADMIN | identity | Must |
| FR-006 | Trainer creates, updates and lists own courses; Administrator can manage any course | TRAINER, ADMIN | course | Must |
| FR-007 | Publish and archive courses with valid lifecycle transitions only | TRAINER, ADMIN | course | Must |
| FR-008 | Search published courses with filters, sorting and pagination | LEARNER | course | Must |
| FR-009 | Create ordered modules and lessons; reorder them | TRAINER | content | Must |
| FR-010 | Learner records lesson progress and completion; completion is derived from required lessons | LEARNER | content | Must |
| FR-011 | Learner enrols in a published course; duplicate enrolment is prevented; enrolment is confirmed by saga | LEARNER | enrolment-assessment | Must |
| FR-012 | Learner polls enrolment status (PENDING, CONFIRMED, REJECTED) | LEARNER | enrolment-assessment | Must |
| FR-013 | Trainer creates an assessment with questions for a course | TRAINER | enrolment-assessment | Must |
| FR-014 | Trainer requests AI-drafted quiz questions from lesson text; drafts are reviewed before publishing | TRAINER | enrolment-assessment (Spring AI) | Must |
| FR-015 | Learner submits an attempt; the service scores it and keeps every attempt | LEARNER | enrolment-assessment | Must |
| FR-016 | Learner reviews a completed course (1–5 rating plus text), once per enrolment | LEARNER | review | Must |
| FR-017 | Administrator moderates reviews; rating summary per course | ADMIN | review | Should |
| FR-018 | Learner receives in-app notifications for enrolment confirmation, graded assessment and course archive; can mark them read | LEARNER | notification-reporting | Must |
| FR-019 | Administrator views aggregate dashboard metrics | ADMIN | notification-reporting | Must |

### 2.2 Non-functional requirements

| ID | Category | Requirement | Measure and target | Verified by |
|---|---|---|---|---|
| NFR-001 | Availability | Core APIs stay available when one replica of any service fails | 2 replicas for gateway, course, enrolment-assessment and identity; zero failed requests during a single-replica kill test beyond the retry window | Chaos test (replica kill) |
| NFR-002 | Recovery | Recover from a crashed service without manual steps | RTO ≤ 2 min (compose restart policy plus health checks); RPO = 0 for committed writes (per-service Postgres volume plus nightly `pg_dump`) | Recovery drill |
| NFR-003 | Performance | Response time under nominal load | p95 ≤ 500 ms reads, p95 ≤ 800 ms writes at 100 concurrent virtual users | k6 performance test |
| NFR-004 | Throughput | Sustained throughput | ≥ 200 req/s mixed workload with error rate < 1% | k6 load test |
| NFR-005 | Stress | Graceful degradation above capacity | At 2× target load the system returns 429 or 503 quickly (p95 < 1 s) instead of hanging | k6 stress test |
| NFR-006 | Security | JWT authentication at the gateway, RBAC at gateway and service | 100% of protected routes return 401 without a valid token and 403 for the wrong role | Automated RBAC matrix test |
| NFR-007 | Security | Token lifetime and key handling | Access token ≤ 15 min; RS256 keys; private key never in git or images; JWKS served by identity | Config review and test |
| NFR-008 | Security | Input validation and secure defaults | No critical or high findings from dependency scan (Trivy or OWASP dependency-check); actuator restricted to health and prometheus | CI security job |
| NFR-009 | Rate limiting | Protect services from abuse | 100 requests/min per authenticated user; 20 requests/min per IP on `/auth/**`; 429 with `Retry-After` | Automated test and k6 |
| NFR-010 | Resilience | Circuit breaker on every synchronous inter-service call | Opens at 50% failures over a 20-call window; open state lasts 10 s; 2 s timeout; retries only for idempotent GET | Fault-injection test |
| NFR-011 | Consistency | Cross-service consistency | Saga completes within 5 s p95 at nominal load; compensation restores a consistent state on rejection; consumers are idempotent | Saga integration test |
| NFR-012 | Observability | Logs, metrics and traces for every request | 100% of log lines carry `traceId` and `spanId`; metrics scraped every 15 s; traces visible in Jaeger; logs visible in Grafana (Loki) and Kibana (ELK) within 10 s | Observability smoke test |
| NFR-013 | Scalability | Horizontal scale without code change | Services are stateless; replicas controlled by compose `deploy.replicas` or environment variable | Scale test with 3 replicas |
| NFR-014 | Maintainability | Test coverage | ≥ 95% line and branch coverage per service, for new and migrated code; JaCoCo gate fails the build below threshold | CI coverage gate |
| NFR-015 | Portability | Identical images across environments | Same image digest promoted from dev to stage; only env files and profiles differ | CI/CD check |
| NFR-016 | Configuration | Externalized and environment-specific | Config served by config-server per profile; secrets only through environment or docker secrets | Review and test |
| NFR-017 | Auditability | Important actions recorded | Audit entries for role change, account status change, course publish and archive, enrolment confirm or reject, review moderation | Automated test |
| NFR-018 | Documentation | All APIs documented | 100% of endpoints visible in the gateway-aggregated Swagger UI | Automated check |
| NFR-019 | Deployability | One command to run the full stack locally | `make up ENV=dev` starts all services healthy in ≤ 5 min on a 16 GB machine | Deployment check |
| NFR-020 | Usability | Responsive SPA | Usable at 360 px and 1280 px widths; no axe-core critical violations on main pages | Playwright plus axe |

---

## 3. High-Level Design (HLD)

### 3.1 Actors and use cases

```mermaid
flowchart LR
    Admin([Administrator])
    Trainer([Trainer])
    Learner([Learner])
    subgraph LMS[LMS Platform]
        UC1((Manage users and roles))
        UC2((Manage courses))
        UC3((Publish and archive course))
        UC4((Author content))
        UC5((Generate quiz with AI))
        UC6((Browse and enrol))
        UC7((Study and track progress))
        UC8((Submit assessment))
        UC9((Review course))
        UC10((Receive notifications))
        UC11((View dashboard metrics))
        UC12((Moderate reviews))
    end
    Admin --- UC1
    Admin --- UC3
    Admin --- UC11
    Admin --- UC12
    Trainer --- UC2
    Trainer --- UC3
    Trainer --- UC4
    Trainer --- UC5
    Learner --- UC6
    Learner --- UC7
    Learner --- UC8
    Learner --- UC9
    Learner --- UC10
```

### 3.2 Logical architecture (containers)

```mermaid
flowchart TB
    SPA["React SPA (Vite, TypeScript)"]
    subgraph Edge[Edge]
        GW["api-gateway<br/>JWT validation, RBAC, rate limit,<br/>Swagger aggregation, tracing"]
    end
    subgraph Platform[Platform services]
        CFG["config-server<br/>(git-backed config repo)"]
        REDIS[(Redis<br/>rate-limit buckets)]
        KAFKA{{"Kafka (KRaft)<br/>topics + DLT"}}
    end
    subgraph Domain[Domain services]
        ID["identity-service"]
        CS["course-service"]
        CN["content-service"]
        EA["enrolment-assessment-service<br/>saga orchestrator + Spring AI"]
        RV["review-service"]
        NR["notification-reporting-service"]
    end
    subgraph Data[Data stores, one per service]
        DBID[(identity-db)]
        DBCS[(course-db)]
        DBCN[(content-db)]
        DBEA[(enrolment-db)]
        DBRV[(review-db)]
        DBNR[(notification-db)]
    end
    subgraph Obs[Observability]
        PROM["Prometheus"]
        GRAF["Grafana"]
        LOKI["Loki + Promtail"]
        ELK["Filebeat → Logstash → Elasticsearch → Kibana"]
        JAE["Jaeger (OTLP)"]
    end
    LLM["LLM provider (Spring AI)<br/>stub in test/CI"]

    SPA -->|HTTPS /api/v1| GW
    GW --> ID & CS & CN & EA & RV & NR
    GW --- REDIS
    CFG -. config .-> GW & ID & CS & CN & EA & RV & NR
    ID --- DBID
    CS --- DBCS
    CN --- DBCN
    EA --- DBEA
    RV --- DBRV
    NR --- DBNR
    EA -- "sync REST with circuit breaker" --> CN
    EA -- "saga commands / replies" --> KAFKA
    KAFKA -- "saga commands" --> CS
    CS -- "saga replies" --> KAFKA
    EA -- "domain events" --> KAFKA
    CS & RV & NR -- "domain events" --> KAFKA
    KAFKA -- "events" --> RV & NR & EA
    EA --> LLM
    GW & ID & CS & CN & EA & RV & NR -. metrics .-> PROM --> GRAF
    GW & ID & CS & CN & EA & RV & NR -. JSON logs .-> LOKI --> GRAF
    GW & ID & CS & CN & EA & RV & NR -. JSON logs .-> ELK
    GW & ID & CS & CN & EA & RV & NR -. OTLP spans .-> JAE
```

### 3.3 Service decomposition and ownership

| Service | Bounded context | Owns (data) | Publishes | Consumes | Sync calls |
|---|---|---|---|---|---|
| identity-service | Identity and access | users, roles, user_roles, refresh_tokens, audit | UserRegistered, UserStatusChanged | none | none |
| course-service | Catalogue | courses, categories | CoursePublished, CourseArchived | ValidateCourseCommand (saga) | none |
| content-service | Learning content | modules, lessons, lesson_progress | LessonCompleted, CourseCompleted | CoursePublished, CourseArchived, enrolment status events (to refresh local copies) | GET lesson text (for AI drafting) |
| enrolment-assessment-service | Enrolment and assessment | enrolments, assessments, questions, attempts, outbox, saga state | EnrolmentRequested, EnrolmentConfirmed, EnrolmentRejected, EnrolmentCompleted, EnrolmentWithdrawn, AssessmentGraded | saga replies, CourseArchived, LessonCompleted | content-service (circuit breaker), LLM provider |
| review-service | Feedback | reviews, eligibility_projection | ReviewCreated | EnrolmentCompleted | none |
| notification-reporting-service | Notifications and reporting | notifications, processed_events, report snapshots | NotificationRead | EnrolmentConfirmed, EnrolmentRejected, AssessmentGraded, CourseArchived, ReviewCreated | none |

Boundary rules:
- No service reads another service's database.
- Cross-service reads use REST through the circuit breaker, or a local projection built from events.
- Each service has its own Flyway migrations.
- Controllers call application services only. Domain logic does not sit in controllers.

### 3.4 Cross-cutting concerns

**API gateway.** Spring Cloud Gateway is the single entry point. Responsibilities:
1. Route `/api/v1/**` to the correct service (route table in LLD §4.6).
2. Validate the RS256 JWT using the JWKS from identity-service, cached for 5 minutes.
3. Enforce route-level RBAC from the claims in the token (matrix in LLD §4.5).
4. Apply Redis-backed rate limiting per user and per IP.
5. Apply circuit breaker and timeout filters per route.
6. Propagate `X-Request-Id` and W3C `traceparent`.
7. Aggregate OpenAPI documents of all services into one Swagger UI at `/swagger-ui.html`.

Defence in depth: each service also validates the JWT and applies `@PreAuthorize`, so a service is still protected if someone reaches it directly inside the network.

**Configuration.** Config server serves `application.yml` shared defaults, `<service>.yml`, and `<service>-<profile>.yml` from `infra/config-repo`. Each service reads `SPRING_PROFILES_ACTIVE` (dev, test, stage or prod) from its environment. Secrets are never in the config repo; they are injected through environment variables that Compose reads from an env file.

**Resilience.** Resilience4j through Spring Cloud Circuit Breaker, applied to the `content-service` client, the LLM client and gateway routes. Timeout 2 s. Retry 2 times with exponential backoff for idempotent calls only. Bulkhead limits concurrent calls to the LLM client to 5. Fallbacks: AI drafting returns `503` with a clear message; course search falls back to a cached page for up to 60 s.

**Observability.** Every service emits:
- Micrometer metrics at `/actuator/prometheus`.
- JSON logs on stdout with `traceId`, `spanId`, `service`, `env` and `requestId`.
- OTLP spans to Jaeger through OpenTelemetry.

Log pipeline: Promtail ships to Loki for Grafana dashboards; Filebeat ships to Logstash, then Elasticsearch, for Kibana search. The same log line reaches both stacks.

**High availability.** Stateless services, two replicas for gateway, identity, course and enrolment-assessment; health checks (`/actuator/health/readiness`); graceful shutdown with a 20 s drain; Kafka consumers in consumer groups so a replica failure rebalances work; idempotent consumers so reprocessing is safe; Postgres with a named volume and a nightly backup job.

**Messaging and reliability.** Transactional outbox in each producing service: the business row and the event row are written in one local transaction, and a relay publishes the event to Kafka. Consumers record processed event IDs in `processed_events` and skip duplicates. Failed messages retry three times, then move to a `<topic>.DLT`.

### 3.5 Key data flows

**Flow A — Login and authenticated call.**
1. SPA posts credentials to `/api/v1/auth/login` on the gateway.
2. The gateway routes to identity-service, which checks the Argon2 or bcrypt hash and returns an RS256 access token (15 min) and a refresh token (7 days, stored hashed).
3. The SPA calls `/api/v1/courses` with `Authorization: Bearer <token>`.
4. The gateway validates the signature and expiry against the cached JWKS, checks the route policy, applies the rate limit and forwards with `X-User-Id` and `X-User-Roles`.
5. course-service re-checks the role with `@PreAuthorize` and returns the page.

**Flow B — Enrolment saga (orchestrated).** See the sequence diagram in §4.4.

**Flow C — Notification (choreographed).** `EnrolmentConfirmed` is published by enrolment-assessment; notification-reporting consumes it, stores a notification once (idempotent on event ID), and the SPA reads it through `/api/v1/notifications`.

### 3.6 Deployment topology (local, Docker Compose)

```mermaid
flowchart TB
    subgraph Host[Developer or stage machine - Docker Engine]
        subgraph Net[lms-net bridge network]
            GW1[api-gateway x2]
            CFG2[config-server]
            ID1[identity x2]
            CS1[course x2]
            CN1[content x1]
            EA1[enrolment-assessment x2]
            RV1[review x1]
            NR1[notification-reporting x1]
            K[kafka]
            R[redis]
            P1[(postgres x6 logical DBs, one container each)]
            OBS[prometheus, grafana, loki, promtail, jaeger, elasticsearch, logstash, filebeat, kibana]
        end
        WEB[web: nginx serving React build]
    end
    Browser((Browser)) --> WEB
    Browser --> GW1
    GW1 --> ID1 & CS1 & CN1 & EA1 & RV1 & NR1
```

Each environment is a Compose file set: `compose.yml` (base), `compose.dev.yml`, `compose.test.yml`, `compose.stage.yml` and `compose.prod-like.yml`. Details in §4.9.

---

## 4. Low-Level Design (LLD)

### 4.1 Repository and package structure (per service)

```
services/<service>/
├── pom.xml
├── Dockerfile
├── src/main/java/com/syskan/lms/<service>/
│   ├── api/            # REST controllers, request/response DTOs, OpenAPI annotations
│   ├── application/    # application services (use cases), transaction boundaries
│   ├── domain/         # entities, value objects, enums, domain rules, events
│   ├── infrastructure/ # JPA repositories, Kafka producers/consumers, outbox relay, REST clients
│   ├── security/       # JWT resource-server config, method security
│   ├── config/         # Resilience4j, OpenAPI, Kafka, tracing beans
│   └── common/         # error model, exception handler, correlation filter, pagination
├── src/main/resources/
│   ├── application.yml              # local defaults; real values come from config-server
│   ├── db/migration/V1__baseline.sql ...
│   └── db/seed/data-{dev,test,stage}.sql   # sample data, loaded only when app.seed.enabled=true
└── src/test/java/...                # unit, integration (Testcontainers), contract tests
```

Frontend (`frontend/`) follows Atomic Design: `atoms/`, `molecules/`, `organisms/`, `templates/`, `pages/`, with feature folders for API clients (`src/api/<service>.ts`) generated from each service's OpenAPI document.

### 4.2 Core relational model (one ERD per database)

Each service owns its own schema. The diagram shows all of them together for review; in the code they are separate databases. Common columns on every table: `id` (UUID), `created_at`, `updated_at`, `created_by`, `version` (optimistic lock).

```mermaid
erDiagram
    %% identity-db
    USER ||--o{ USER_ROLE : has
    ROLE ||--o{ USER_ROLE : assigned
    USER ||--o{ REFRESH_TOKEN : holds
    USER {
        uuid id PK
        string email UK
        string password_hash
        string full_name
        string status "ACTIVE, INACTIVE"
    }
    ROLE {
        uuid id PK
        string name UK "ADMIN, TRAINER, LEARNER"
    }
    USER_ROLE {
        uuid user_id PK,FK
        uuid role_id PK,FK
    }
    REFRESH_TOKEN {
        uuid id PK
        uuid user_id FK
        string token_hash UK
        timestamp expires_at
        boolean revoked
    }
```

```mermaid
erDiagram
    %% course-db
    CATEGORY ||--o{ COURSE : groups
    COURSE {
        uuid id PK
        uuid trainer_id "reference to identity USER id, no FK across DBs"
        uuid category_id FK
        string title
        string status "DRAFT, PUBLISHED, ARCHIVED"
        string level
        timestamp published_at
    }
    CATEGORY {
        uuid id PK
        string name UK
    }
```

```mermaid
erDiagram
    %% content-db
    COURSE_REF ||--o{ COURSE_MODULE : contains
    COURSE_MODULE ||--o{ LESSON : contains
    LESSON ||--o{ LESSON_PROGRESS : tracked_by
    COURSE_REF {
        uuid course_id PK
        string status
        timestamp synced_at
    }
    COURSE_MODULE {
        uuid id PK
        uuid course_id FK
        int position UK "unique per course"
        string title
    }
    LESSON {
        uuid id PK
        uuid module_id FK
        int position UK "unique per module"
        string title
        text body_text
        boolean required
    }
    LESSON_PROGRESS {
        uuid id PK
        uuid learner_id
        uuid lesson_id FK
        string status "NOT_STARTED, IN_PROGRESS, COMPLETED"
        timestamp completed_at
    }
```

```mermaid
erDiagram
    %% enrolment-assessment-db
    ENROLMENT ||--o{ ATTEMPT : produces
    ASSESSMENT ||--o{ QUESTION : contains
    ASSESSMENT ||--o{ ATTEMPT : scored_by
    ENROLMENT {
        uuid id PK
        uuid learner_id
        uuid course_id
        string status "PENDING, CONFIRMED, REJECTED, COMPLETED"
        string rejection_reason
        timestamp requested_at
        timestamp decided_at
    }
    ASSESSMENT {
        uuid id PK
        uuid course_id
        string title
        string status "DRAFT, PUBLISHED"
        int pass_mark
    }
    QUESTION {
        uuid id PK
        uuid assessment_id FK
        int position
        text prompt
        string type "SINGLE_CHOICE, MULTI_CHOICE, TRUE_FALSE"
        jsonb options
        jsonb correct_answers
        string source "MANUAL, AI_DRAFT"
    }
    ATTEMPT {
        uuid id PK
        uuid assessment_id FK
        uuid enrolment_id FK
        uuid learner_id
        int score
        boolean passed
        jsonb answers
        timestamp submitted_at
    }
    OUTBOX_EVENT {
        uuid id PK
        string aggregate_type
        string aggregate_id
        string event_type
        jsonb payload
        string status "NEW, SENT"
        timestamp created_at
    }
    SAGA_STATE {
        uuid saga_id PK
        uuid enrolment_id UK
        string step
        string status "STARTED, COMPENSATING, COMPLETED, FAILED"
        timestamp updated_at
    }
```

Constraints: `UNIQUE (learner_id, course_id) WHERE status IN ('PENDING','CONFIRMED','COMPLETED')` enforces duplicate-enrolment prevention at database level. Review eligibility is enforced again in review-service with a unique `(learner_id, enrolment_id)`.

```mermaid
erDiagram
    %% review-db
    ELIGIBILITY_PROJECTION ||--o| REVIEW : permits
    ELIGIBILITY_PROJECTION {
        uuid enrolment_id PK
        uuid learner_id
        uuid course_id
        timestamp completed_at
    }
    REVIEW {
        uuid id PK
        uuid enrolment_id UK
        uuid learner_id
        uuid course_id
        int rating "1 to 5"
        text comment
        string moderation_status "VISIBLE, HIDDEN"
    }
```

```mermaid
erDiagram
    %% notification-reporting-db
    PROCESSED_EVENT {
        string event_id PK
        string consumer PK
        timestamp processed_at
    }
    NOTIFICATION {
        uuid id PK
        uuid recipient_id
        string type "ENROLMENT_CONFIRMED, ENROLMENT_REJECTED, ASSESSMENT_GRADED, COURSE_ARCHIVED, REVIEW_POSTED"
        string title
        text body
        boolean read
        string source_event_id UK
    }
    REPORT_SNAPSHOT {
        uuid id PK
        string metric
        jsonb value
        timestamp captured_at
    }
```

### 4.3 Class diagram — enrolment-assessment core

```mermaid
classDiagram
    class EnrolmentController {
        +requestEnrolment(courseId, principal) ResponseEntity~202~
        +getEnrolment(id, principal) EnrolmentResponse
    }
    class EnrolmentApplicationService {
        -EnrolmentRepository repo
        -OutboxWriter outbox
        -CourseCatalogueClient catalogue
        +request(learnerId, courseId) Enrolment
        +onCourseValidated(enrolmentId, valid, reason) void
    }
    class EnrolmentSagaOrchestrator {
        -SagaStateRepository sagas
        +start(enrolment) void
        +onReply(sagaId, reply) void
        +compensate(enrolment, reason) void
    }
    class Enrolment {
        -UUID id
        -UUID learnerId
        -UUID courseId
        -EnrolmentStatus status
        -String rejectionReason
        +confirm() void
        +reject(reason) void
        +complete() void
    }
    class EnrolmentStatus {
        <<enumeration>>
        PENDING
        CONFIRMED
        REJECTED
        COMPLETED
    }
    class SagaState {
        -UUID sagaId
        -UUID enrolmentId
        -String step
        -SagaStatus status
    }
    class OutboxWriter {
        +append(aggregateType, aggregateId, eventType, payload) void
    }
    class OutboxRelay {
        +publishPending() int
    }
    class QuizDraftService {
        -ChatClient chatClient
        -LessonTextClient lessons
        +draftQuestions(lessonId, count) List~QuestionDraft~
    }
    class LessonTextClient {
        <<interface>>
        +fetchLessonText(lessonId) String
    }
    class ContentServiceClient
    class LlmStubChatClient

    EnrolmentController --> EnrolmentApplicationService
    EnrolmentApplicationService --> Enrolment
    EnrolmentApplicationService --> EnrolmentSagaOrchestrator
    EnrolmentApplicationService --> OutboxWriter
    EnrolmentSagaOrchestrator --> SagaState
    Enrolment --> EnrolmentStatus
    OutboxRelay ..> OutboxWriter : reads table
    QuizDraftService --> LessonTextClient
    ContentServiceClient ..|> LessonTextClient
```

Multiplicity: one `Enrolment` has zero or many `Attempt` records and exactly one `SagaState`. One `Course` in course-service has many enrolments in another service, linked by `courseId` only.

### 4.4 Sequence diagram — enrolment saga (orchestration with compensation)

```mermaid
sequenceDiagram
    autonumber
    actor L as Learner (SPA)
    participant GW as api-gateway
    participant EA as enrolment-assessment
    participant K as Kafka
    participant CS as course-service
    participant NR as notification-reporting

    L->>GW: POST /api/v1/courses/{id}/enrolments (Bearer JWT)
    GW->>GW: verify RS256 signature, RBAC LEARNER, rate limit
    GW->>EA: forward with X-User-Id, traceparent
    EA->>EA: insert ENROLMENT PENDING + SAGA_STATE STARTED + OUTBOX (one transaction)
    EA-->>GW: 202 Accepted {enrolmentId, status: PENDING}
    GW-->>L: 202 Accepted
    Note over EA,K: Outbox relay publishes asynchronously
    EA->>K: lms.saga.enrolment.commands ValidateCourse(courseId, enrolmentId)
    K->>CS: consume (idempotent on eventId)
    CS->>CS: check course PUBLISHED
    CS->>K: lms.saga.enrolment.replies CourseValidated | CourseRejected
    K->>EA: consume reply
    alt course valid
        EA->>EA: ENROLMENT CONFIRMED, SAGA COMPLETED
        EA->>K: lms.enrolment.events EnrolmentConfirmed
        K->>NR: consume, create notification once
    else course not published or missing
        EA->>EA: compensate: ENROLMENT REJECTED, SAGA COMPENSATED
        EA->>K: lms.enrolment.events EnrolmentRejected
        K->>NR: consume, create rejection notification
    end
    L->>GW: GET /api/v1/enrolments/{id}
    GW->>EA: forward
    EA-->>L: 200 {status: CONFIRMED | REJECTED}
```

Timeouts: if no reply arrives within 30 s, a scheduled job marks the saga `FAILED` and sends `EnrolmentRejected` with reason `VALIDATION_TIMEOUT`. Replies are idempotent on `sagaId + step`.

### 4.5 Activity diagram — learner enrolment

```mermaid
flowchart TD
    A([Learner clicks Enrol]) --> B{Authenticated and LEARNER role?}
    B -- No --> B1[401 or 403 at gateway] --> Z([End])
    B -- Yes --> C{Rate limit OK?}
    C -- No --> C1[429 with Retry-After] --> Z
    C -- Yes --> D{Duplicate PENDING, CONFIRMED or COMPLETED enrolment exists?}
    D -- Yes --> D1[409 Conflict] --> Z
    D -- No --> E[Insert ENROLMENT PENDING and outbox event in one transaction]
    E --> F[202 Accepted returned to learner]
    F --> G[Saga sends ValidateCourse command]
    G --> H{Course PUBLISHED?}
    H -- Yes --> I[ENROLMENT CONFIRMED]
    H -- No --> J[Compensate: ENROLMENT REJECTED with reason]
    H -- No reply in 30 s --> K[Timeout: mark FAILED and REJECTED]
    I --> L[Publish EnrolmentConfirmed]
    J --> M[Publish EnrolmentRejected]
    K --> M
    L --> N[Notification created]
    M --> N
    N --> O([Learner polls status and sees result])
```

### 4.6 Saga state machine

```mermaid
stateDiagram-v2
    [*] --> STARTED: enrolment requested
    STARTED --> VALIDATING: ValidateCourse sent
    VALIDATING --> COMPLETED: CourseValidated
    VALIDATING --> COMPENSATING: CourseRejected
    VALIDATING --> COMPENSATING: timeout 30 s
    COMPENSATING --> COMPENSATED: enrolment REJECTED, event published
    COMPLETED --> [*]
    COMPENSATED --> [*]
    COMPENSATING --> FAILED: compensation error after 3 retries
    FAILED --> [*]: operator alert raised
```

### 4.7 Kafka topics and event contracts

| Topic | Key | Producers | Consumers | Notes |
|---|---|---|---|---|
| lms.saga.enrolment.commands | enrolmentId | enrolment-assessment | course-service | ValidateCourse |
| lms.saga.enrolment.replies | enrolmentId | course-service | enrolment-assessment | CourseValidated, CourseRejected |
| lms.enrolment.events | learnerId | enrolment-assessment | content-service, notification-reporting, review-service | EnrolmentRequested, EnrolmentConfirmed, EnrolmentRejected, EnrolmentCompleted, EnrolmentWithdrawn |
| lms.course.events | courseId | course-service | content-service, enrolment-assessment, notification-reporting | CoursePublished, CourseArchived |
| lms.content.events | learnerId | content-service | enrolment-assessment | LessonCompleted, CourseCompleted |
| lms.assessment.events | learnerId | enrolment-assessment | notification-reporting | AssessmentGraded |
| lms.review.events | courseId | review-service | notification-reporting | ReviewCreated |
| lms.identity.events | userId | identity-service | notification-reporting | UserRegistered, UserStatusChanged |

Every topic has a `.DLT` dead-letter topic. Every envelope carries: `eventId` (UUID), `eventType`, `occurredAt`, `schemaVersion`, `traceId`, and a `payload`. Partitions: 3 per topic in dev and stage. Replication factor: 1 in dev, 3 in a real cluster.

Example envelope:
```json
{
  "eventId": "7f3c2a1e-1b2d-4c3f-9a10-0a1b2c3d4e5f",
  "eventType": "EnrolmentConfirmed",
  "schemaVersion": 1,
  "occurredAt": "2026-12-10T09:15:02Z",
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "payload": { "enrolmentId": "…", "learnerId": "…", "courseId": "…" }
}
```

### 4.8 API contracts (gateway paths)

| Method and path | Service | Purpose | Roles | Success | Errors |
|---|---|---|---|---|---|
| POST /api/v1/auth/register | identity | Register | public | 201 | 400, 409 |
| POST /api/v1/auth/login | identity | Login | public | 200 | 401, 423 (locked) |
| POST /api/v1/auth/refresh | identity | Rotate refresh token | public | 200 | 401 |
| GET /api/v1/users/me | identity | Current profile | any | 200 | 401 |
| PATCH /api/v1/users/me | identity | Update profile | any | 200 | 400 |
| PATCH /api/v1/admin/users/{id}/roles | identity | Assign or remove role | ADMIN | 200 | 403, 404 |
| PATCH /api/v1/admin/users/{id}/status | identity | Activate or deactivate | ADMIN | 200 | 403, 404 |
| GET /api/v1/courses | course | Search published catalogue (pagination, sort) | LEARNER, TRAINER, ADMIN | 200 | 400 |
| POST /api/v1/courses | course | Create course | TRAINER, ADMIN | 201 | 400, 403 |
| PUT /api/v1/courses/{id} | course | Update own course | TRAINER (owner), ADMIN | 200 | 403, 404, 409 |
| PATCH /api/v1/courses/{id}/publish | course | Publish course | TRAINER (owner), ADMIN | 200 | 409 (invalid transition) |
| PATCH /api/v1/courses/{id}/archive | course | Archive course | TRAINER (owner), ADMIN | 200 | 409 |
| POST /api/v1/courses/{id}/modules | content | Add module | TRAINER (owner), ADMIN | 201 | 400, 403 |
| POST /api/v1/modules/{id}/lessons | content | Add lesson | TRAINER (owner), ADMIN | 201 | 400, 403 |
| PATCH /api/v1/modules/{id}/order | content | Reorder modules | TRAINER (owner), ADMIN | 200 | 409 |
| GET /api/v1/courses/{id}/content | content | Read modules and lessons | enrolled LEARNER, owner TRAINER, ADMIN | 200 | 403 |
| PUT /api/v1/lessons/{id}/progress | content | Record progress | enrolled LEARNER | 200 | 403 |
| POST /api/v1/courses/{id}/enrolments | enrolment-assessment | Request enrolment (saga) | LEARNER | 202 | 403, 409, 503 |
| GET /api/v1/enrolments/{id} | enrolment-assessment | Enrolment status | owner LEARNER, ADMIN | 200 | 403, 404 |
| POST /api/v1/courses/{id}/assessments | enrolment-assessment | Create assessment | TRAINER (owner), ADMIN | 201 | 400 |
| POST /api/v1/assessments/{id}/questions/ai-draft | enrolment-assessment | Draft questions with Spring AI from a lesson | TRAINER (owner) | 200 | 503 (breaker open) |
| POST /api/v1/assessments/{id}/attempts | enrolment-assessment | Submit attempt | LEARNER (confirmed enrolment) | 201 | 403, 409 |
| POST /api/v1/enrolments/{id}/reviews | review | Review completed course | LEARNER (owner) | 201 | 403, 409 |
| PATCH /api/v1/admin/reviews/{id}/moderation | review | Hide or show a review | ADMIN | 200 | 404 |
| GET /api/v1/courses/{id}/rating | review | Rating summary | any authenticated | 200 | 404 |
| GET /api/v1/notifications | notification-reporting | Own notifications | any | 200 | 401 |
| PATCH /api/v1/notifications/{id}/read | notification-reporting | Mark read | recipient | 200 | 403, 404 |
| GET /api/v1/admin/reports/summary | notification-reporting | Dashboard metrics | ADMIN | 200 | 403 |

Standards: versioned paths; Bean Validation on request DTOs; pagination with `page`, `size`, `sort`; error body:
```json
{ "timestamp": "…", "status": 400, "code": "VALIDATION_FAILED", "message": "…",
  "path": "/api/v1/courses", "traceId": "…", "fieldErrors": [ { "field": "title", "message": "must not be blank" } ] }
```

### 4.9 Security design

**Token.** RS256 JWT issued by identity-service.
- Claims: `iss`, `aud` (`lms-api`), `sub` (user id), `email`, `roles` (array), `status`, `iat`, `exp` (15 min), `jti`.
- Keys: private key in a secret volume (`/run/secrets/jwt_private.pem`), public key and JWKS at `/.well-known/jwks.json`. Key rotation uses `kid`; the gateway refreshes JWKS every 5 minutes.

**Passwords.** bcrypt with cost 12 or Argon2id. Account lock after five failed logins for 15 minutes.

**RBAC matrix.**

| Capability | ADMIN | TRAINER | LEARNER |
|---|---|---|---|
| Manage users, roles, status | ✔ | ✘ | ✘ |
| Create, edit own course, publish, archive | ✔ (any) | ✔ (own) | ✘ |
| Browse published catalogue | ✔ | ✔ | ✔ |
| Author content and assessments | ✔ | ✔ (own) | ✘ |
| AI question draft | ✔ | ✔ (own) | ✘ |
| Enrol in a published course | ✘ | ✘ | ✔ |
| Study content, record progress | ✘ | ✘ | ✔ (enrolled only) |
| Submit attempts | ✘ | ✘ | ✔ (confirmed only) |
| Review completed course | ✘ | ✘ | ✔ (own enrolment) |
| Moderate reviews, dashboard | ✔ | ✘ | ✘ |

**Enforcement.** Gateway route policy; `@PreAuthorize` with resource checks (ownership) in each service; tests generated from the matrix so a change to the matrix breaks the build.

**Transport and headers.** TLS at the gateway in stage and prod-like (self-signed locally). CORS allowlist from config. Security headers: `Content-Security-Policy`, `X-Content-Type-Options`, `Strict-Transport-Security` (stage and prod-like).

**Secrets.** Never committed. `.env.example` is committed; `.env.dev`, `.env.stage` and `.env.prod-like` are git-ignored. Compose uses docker secrets for JWT keys and DB passwords in stage and prod-like.

### 4.10 Spring AI design (FR-014)

- Dependency: Spring AI `ChatClient`, provider chosen by property (`spring.ai.model.chat`). Default in dev is a local model endpoint; in test and CI it is the deterministic `StubChatModel`, which returns fixed JSON.
- Flow: trainer calls `POST /assessments/{id}/questions/ai-draft` with `lessonId` and `count`. The service fetches lesson text from content-service through the circuit breaker, builds a prompt that asks for JSON only, validates the JSON against a schema, and stores each result as a question with `source = AI_DRAFT` and `status = DRAFT`.
- Guardrails: input length capped at 8,000 characters; output validated; trainer must approve drafts before publish; prompt and output are not logged in full (only hashes and lengths) to limit data leakage.
- Failure: if the breaker is open or the provider times out, the endpoint returns `503` with `code = AI_UNAVAILABLE` and the trainer can write questions manually.

### 4.11 Observability design

- Metrics: `http_server_requests_seconds` (per route), `resilience4j_circuitbreaker_state`, `kafka_consumer_lag`, `lms_enrolment_saga_duration_seconds`, `lms_enrolment_saga_outcome_total{outcome}`.
- Dashboards (Grafana, provisioned as code): Service health, API latency and errors, Saga, Kafka lag, Rate limiting, Logs (Loki).
- Alert rules (examples): error rate > 5% for 5 min; p95 > 800 ms for 10 min; breaker open for 2 min; saga FAILED count > 0.
- Logging format (JSON): `timestamp, level, service, env, traceId, spanId, requestId, userId, message, logger`. Passwords, tokens and request bodies are never logged. Audit events go to a dedicated logger `AUDIT`.
- Tracing: OpenTelemetry Java agent or Micrometer Tracing with the OTLP exporter; gateway creates the root span; Kafka headers carry `traceparent` so consumer spans join the saga trace.

### 4.12 Resilience configuration (defaults in config repo)

```yaml
resilience4j:
  circuitbreaker:
    instances:
      contentService:
        slidingWindowType: COUNT_BASED
        slidingWindowSize: 20
        failureRateThreshold: 50
        waitDurationInOpenState: 10s
        permittedNumberOfCallsInHalfOpenState: 3
      llm:
        slidingWindowSize: 10
        failureRateThreshold: 50
        waitDurationInOpenState: 30s
  timelimiter:
    instances:
      contentService: { timeoutDuration: 2s }
      llm: { timeoutDuration: 15s }
  retry:
    instances:
      contentService: { maxAttempts: 3, waitDuration: 200ms, enableExponentialBackoff: true }
  bulkhead:
    instances:
      llm: { maxConcurrentCalls: 5 }
```

### 4.13 Configuration repository layout

```
infra/config-repo/
├── application.yml                 # shared: actuator, tracing, logging, Kafka bootstrap
├── identity-service.yml
├── identity-service-dev.yml
├── identity-service-test.yml
├── identity-service-stage.yml
├── identity-service-prod.yml
├── course-service*.yml
├── content-service*.yml
├── enrolment-assessment-service*.yml
├── review-service*.yml
├── notification-reporting-service*.yml
└── api-gateway*.yml                # routes, rate limits, CORS, Swagger aggregation list
```

### 4.14 Environments and sample data

| Environment | Profile | How it runs | Database | Seed data | Controls |
|---|---|---|---|---|---|
| dev | dev | `make up ENV=dev` (compose.yml + compose.dev.yml) | One Postgres per service, Testcontainers not used | `db/seed/data-dev.sql` (3 trainers, 5 courses, 20 learners, sample enrolments) | Debug logs; relaxed CORS for localhost; LLM local endpoint or stub |
| test | test | Testcontainers in CI and local `mvn verify` | Ephemeral Postgres, Kafka, Redis | `data-test.sql`, reset per test class | Deterministic fixtures; stub LLM; fixed clock where needed |
| stage | stage | `make up ENV=stage` (compose.yml + compose.stage.yml) | Postgres volumes with resource limits | `data-stage.sql` (sanitized; no real personal data) | TLS at gateway; docker secrets; JSON logs; full observability stack |
| prod-like | prod | `make up ENV=prod-like` (compose.yml + compose.prod-like.yml) | Same as stage with backups | No demo seed; only bootstrap admin from secret | Replicas 2 for HA services; strict CORS; actuator limited; security headers; backup job |

Sample-data rules: all seed files are idempotent (`INSERT … ON CONFLICT DO NOTHING`), loaded after Flyway migrations, and controlled by `app.seed.enabled`. Seed IDs are fixed UUIDs so the e2e tests can refer to them.

### 4.15 Docker and Compose design

- One multi-stage Dockerfile per service: Maven build stage, then a JRE 21 runtime image running as a non-root user, with `HEALTHCHECK` on `/actuator/health/readiness`.
- Images are tagged with the git SHA and built once; the same digest is promoted through environments.
- `compose.yml` defines the common services, networks (`lms-net`), named volumes and health-based `depends_on: condition: service_healthy`.
- Override files add replicas, env files, secrets, observability and resource limits.
- Makefile targets: `make up ENV=…`, `make down`, `make logs`, `make seed`, `make test-e2e`, `make load`.

---

## 5. Git branching strategy and repository layout

### 5.1 Repository
One monorepo `p3-lms-microservices`:
```
p3-lms-microservices/
├── services/            # one folder per service (Maven project)
├── frontend/            # React + TypeScript + Vite
├── infra/
│   ├── compose/         # compose.yml and overrides
│   ├── config-repo/     # config-server backing store
│   ├── observability/   # prometheus, grafana dashboards, loki, logstash, kibana
│   └── kafka/           # topic definitions script
├── tests/
│   ├── api/             # curl scripts and Swagger contract checks
│   ├── e2e/             # Playwright
│   └── perf/            # k6 scripts and thresholds
├── docs/                # this design, ADRs, runbook
├── .github/
│   ├── workflows/       # ci.yml, cd-local.yml, release.yml
│   ├── CODEOWNERS
│   └── pull_request_template.md
└── Makefile
```

### 5.2 Branches

| Branch | Purpose | Protection |
|---|---|---|
| main | Production-ready history; every commit is a release candidate | PR only, CI green, one approval, no force-push |
| develop | Integration branch for the sprint | PR only, CI green |
| feature/S{n}-{service}-{story-id}-{slug} | One story | Deleted after merge |
| fix/{service}-{issue} | Non-urgent defects found in develop | Same as feature |
| release/v{major}.{minor} | Stabilisation before a release | Only fixes, merged back to develop |
| hotfix/v{x.y.z}-{slug} | Urgent fix from main | Merged to main and develop |

Example: `feature/S1-course-P3-CS-001-course-crud`.

### 5.3 Rules
1. Conventional commits: `feat(course): publish course endpoint`, `fix(gateway): …`, `test(enrolment): …`, `chore(ci): …`.
2. Squash merge to develop; merge commit for release to main.
3. Every PR links a backlog ID (P3-…), includes tests, and keeps coverage ≥ 95% on changed files.
4. CODEOWNERS assigns each service folder to its owner; platform folders (`infra/`, `.github/`) to M1 and M6.
5. Tags on main: `v1.0.0`; images tagged with the same version and the git SHA.
6. Feature flags are not used in sprint 1 and 2; any unfinished work stays behind a route not yet exposed by the gateway.

---

## 6. CI/CD design (GitHub Actions)

### 6.1 Pipelines

**ci.yml** — on pull request and on push to develop and main:
1. `build-and-test` (matrix over services and frontend): compile, unit tests, integration tests with Testcontainers, JaCoCo report and gate (≥ 95% line and branch), SpotBugs, OWASP dependency check.
2. `contract-check`: generate OpenAPI from each service and diff against the committed baseline; breaking change fails the build unless labelled `breaking-change` and approved.
3. `image-build`: build each image with Buildx, scan with Trivy (fail on critical or high), push to GHCR on develop and main only, tagged with SHA.
4. `e2e` (after image-build): bring up `compose.yml` + `compose.test.yml`, seed test data, run Playwright, upload trace and video artifacts on failure.
5. `perf-smoke`: 60-second k6 run at 50 virtual users with thresholds; full load test runs nightly and on demand.

**cd-local.yml** — on push to develop (automatic deploy to dev) and on release (deploy to stage, then prod-like after manual approval):
- Runs on a self-hosted runner installed on the target machine with the label `lms-local` (GitHub-hosted runners cannot reach a laptop or local server).
- Steps: pull images by SHA, `docker compose … up -d --wait`, run migrations and seed, smoke test (`tests/api/smoke.sh`), publish the deployed version to the run summary.
- Rollback: on smoke failure, re-deploy the previous image tags recorded in `deploy-state.json` and fail the job.
- Environments in GitHub (dev, stage, prod-like) with protection rules; prod-like requires manual approval.

**release.yml** — on tag `v*`: builds release notes from conventional commits, attaches compose files and the Postman/curl collection, creates the GitHub Release.

### 6.2 Secrets in GitHub
Repository secrets: `GHCR_TOKEN` (or `GITHUB_TOKEN` with packages permission), `JWT_PRIVATE_KEY_B64`, `DB_PASSWORD_*`, `LLM_API_KEY` (optional). Environment-scoped secrets override repository secrets for stage and prod-like.

---

## 7. Test strategy

### 7.1 Principles
- TDD: write the failing test first for every story. Pull requests without tests for changed behaviour are rejected at review.
- Test pyramid: many unit tests, a solid layer of integration tests with real Postgres, Kafka and Redis, a focused set of API and end-to-end tests, and scheduled load tests.
- Real infrastructure in integration tests (Testcontainers). H2 is not used for service tests, because migrations must run on the same engine as production.

### 7.2 Test types

| Type | Scope | Tools | Count target (sprint 2 end) | Gate |
|---|---|---|---|---|
| Unit | Domain rules, application services, mappers, validators | JUnit 5, Mockito, AssertJ | ≥ 400 | Coverage ≥ 95% line and branch |
| Integration | Repositories, Flyway migrations, outbox, consumers, REST clients, security filters | Spring Boot Test, Testcontainers (Postgres, Kafka, Redis), WireMock | ≥ 120 | All green |
| Contract | OpenAPI diff, consumer-driven contract for events | springdoc export, Spring Cloud Contract (optional), JSON schema for events | 1 per service | No breaking change without approval |
| Security | RBAC matrix, JWT tampering, expired tokens, rate limit | JUnit, curl | matrix-generated (≈ 60) | 100% of matrix cells pass |
| Saga and resilience | Happy path, rejection, timeout, duplicate replies, breaker open | Testcontainers Kafka, Resilience4j test utilities | ≥ 15 | All green |
| API | Every endpoint through the gateway | curl scripts (`tests/api/*.sh`), Swagger UI check | 100% of endpoints | Script exit code 0 |
| End-to-end | Learner journey, trainer journey, admin journey | Playwright (TypeScript) against compose stack | 6 critical journeys | All green, trace on failure |
| Accessibility | Main pages | Playwright with axe-core | 5 pages | No critical violations |
| Load | Nominal mixed workload | k6 | 1 scenario | p95 ≤ 500 ms reads; error < 1% |
| Stress | Ramp to 2× target | k6 | 1 scenario | Degrades with 429/503 under 1 s p95 |
| Performance | Per-endpoint latency and DB plans | k6, `EXPLAIN ANALYZE` | top 10 endpoints | Within NFR-003 |
| Resilience (chaos) | Kill replica, stop Kafka for 60 s, slow content-service | docker compose stop/pause, `tc` latency (optional) | 3 scenarios | No data loss; saga recovers |
| Observability | Trace and log correlation | Script queries Jaeger and Loki APIs | 1 smoke | Trace ID present in logs and spans |

### 7.3 Coverage plan for the existing monolith
The P2 monolith code also needs 95% coverage. Approach (characterization first):
1. Day 1: run JaCoCo on the monolith and record the baseline.
2. Day 1–2: write characterization tests that lock current behaviour of each P2 service class, using the P2 API as the reference.
3. Each module moves into its service only when its characterization tests are green in the new service.
4. Migrated code must reach ≥ 95% before the story closes.

### 7.4 Example test cases (traceability)

| Test | Requirement | Level |
|---|---|---|
| Learner cannot enrol twice in the same course; second request returns 409 | FR-011, NFR-011 | Integration |
| Enrolment on an unpublished course ends as REJECTED with reason COURSE_NOT_PUBLISHED | FR-011, §4.4 | Saga integration |
| Duplicate CourseValidated reply does not confirm the enrolment twice | NFR-011 | Saga integration |
| Expired access token returns 401 at gateway, not forwarded | NFR-006, NFR-007 | Security |
| LEARNER calling `/admin/reports/summary` gets 403 at gateway and at service | NFR-006 | Security |
| 21st request in one minute from one user returns 429 with Retry-After | NFR-009 | API |
| Breaker opens after 10 failures of content-service; AI drafting returns 503 | NFR-010, FR-014 | Resilience |
| Every log line produced during enrolment contains the same traceId as the HTTP request | NFR-012 | Observability |
| Learner completes login → enrol → study → attempt → review → notification | FR-001–FR-018 | E2E |
| Trainer generates AI drafts; drafts stay DRAFT until approved | FR-014 | E2E and unit |

---

## 8. Risks, assumptions and mitigations

| # | Risk or assumption | Impact | Mitigation |
|---|---|---|---|
| R-01 | 10 working days is very tight for six services, saga, Kafka, Spring AI, ELK, CI/CD and a 95% coverage target | High | Sprint 1 commits foundation and core extraction; Sprint 2 commits saga, observability, tests and CI/CD. Items marked Stretch are cut first, in this order: ELK, Spring AI drafting UI polish, accessibility checks, notification preferences |
| R-02 | ELK plus Loki plus Jaeger plus Prometheus plus Kafka plus Postgres ×6 is heavy for one laptop | High | Run ELK only in stage profile; reduce Elasticsearch heap to 1 GB; `make up ENV=dev` excludes ELK |
| R-03 | Legacy coverage to 95% may not finish | Medium | Characterization tests start day 1; coverage gate applied to new code from day 1; legacy gap reported with a dated plan if not closed |
| R-04 | Saga bugs cause inconsistent enrolments | High | Idempotent consumers, saga state table, timeout job, dedicated saga integration tests, DLT monitoring |
| R-05 | GitHub-hosted runners cannot deploy to a local machine | Medium | Self-hosted runner with label `lms-local` installed on the deployment host |
| R-06 | LLM provider cost or availability | Medium | Stub in test and CI; breaker and bulkhead; prompt length cap |
| R-07 | Shared Kafka and Postgres on one host become a single point of failure | Medium | Documented as local HA limitation; compose replicas for services; production target is Kubernetes with managed Kafka and Postgres (out of scope) |
| R-08 | Six engineers working in one repo cause merge conflicts | Low | Service folders, CODEOWNERS, small PRs, daily integration to develop |
| A-01 | Spring Boot and Spring Cloud versions are pinned at project start | — | Confirm the compatible BOM before Day 1 |
| A-02 | Docker Desktop or Docker Engine with at least 16 GB RAM is available to every developer | — | Otherwise dev profile runs a reduced set of services |
| A-03 | Playwright, k6, Trivy and Testcontainers are allowed in the toolchain | — | Confirm with the instructor; curl-based load fallback exists |
| A-04 | Sample data is synthetic | — | No real personal data in any environment |

---

## 9. Sprint summary (details in the workbook)

| Sprint | Days | Theme | Committed exit gate |
|---|---|---|---|
| Sprint 1 | D1–D5 | Foundation and decomposition: monorepo and branching, config server, compose skeleton, gateway with JWT and RBAC, rate limiting, extraction of identity, course, content, enrolment-assessment, review and notification services, outbox and Kafka basics, JSON logging, CI skeleton | All six services start in compose, route through the gateway, pass unit and integration tests, and the core endpoints work end to end |
| Sprint 2 | D6–D10 | Distributed behaviour and quality: enrolment saga, circuit breakers, Spring AI drafting, Prometheus/Grafana, Loki and ELK, Jaeger tracing, aggregated Swagger, HA replicas, Playwright e2e, load/stress/perf tests, coverage to 95%, CD to local environments, documentation and demo | Coverage gate green, saga and resilience tests green, e2e journeys green, CD deploys to dev and stage, demo script rehearsed |

Day-by-day breakdown and owners are in the workbook sheets **Sprint 1 Backlog**, **Sprint 2 Backlog** and **Sprint Plan**.

---

## Appendix A — Glossary
- **Saga (orchestrated):** a central coordinator sends commands and reacts to replies, compensating on failure.
- **Outbox:** events are written to a table in the same transaction as the business change, then relayed to Kafka.
- **Circuit breaker:** stops calls to a failing dependency for a set time, then probes again.
- **HA (local):** replicas and health checks on one host; not a substitute for multi-zone production HA.
- **Characterization test:** a test that records what existing code does, so refactoring can be checked against it.
