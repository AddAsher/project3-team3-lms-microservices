# Service template guide

Every service in `services/` starts from the same template. This page explains how it is laid out, the rules we follow, and how to write tests that pass the coverage gate. Examples use `course-service`; swap in your own service name and package.

Your service already exists. Pull `dev` into your module branch and you will find it in `services/<your-service>`.

## Quick start

```powershell
cd services\course-service
.\mvnw.cmd verify
```

Docker Desktop must be running: the integration tests start a real Postgres in a container. A green build means every test passed and coverage is at least 95%. Your service's `README.md` has the port, database and run commands.

## Package layout

The root package is `com.syskan.lms.<service>` (`identity`, `course`, `content`, `enrolment`, `review` or `notification`).

| Package | What goes in it |
|---|---|
| `api` | REST controllers. They check input, call **one application service method**, and return a DTO. No business rules here. |
| `api.dto` | Request and response records with no logic. This folder is skipped by the coverage gate, so keep logic out of it. |
| `application` | Application services (use cases). Put `@Transactional` here. They load domain objects, call domain rules, save, and publish events. |
| `domain` | Entities, value objects, enums and business rules. Plain Java as much as possible, so it is easy to unit test. |
| `infrastructure` | JPA repositories, Kafka producers and consumers, the outbox relay, REST clients to other services. |
| `security` | JWT resource-server setup and role mapping. You rarely need to change it. |
| `config` | Framework beans (OpenAPI, Kafka, Resilience4j). Skipped by the coverage gate, so no logic here. |
| `common` | Error model, exceptions, the global exception handler, the request-id filter. |

**Layering:** `api` → `application` → `domain`, with `infrastructure` used by `application`. Controllers call application services only. They never call a repository directly and never hold domain logic.

### Adding an endpoint, step by step

1. Write the failing test first (see the templates below).
2. Add a migration `V2__create_courses.sql` for any new table.
3. Add the entity in `domain`, the repository in `infrastructure`.
4. Add the use case in `application`.
5. Add request/response records in `api.dto` and the controller method in `api`. Protect it with `@PreAuthorize("hasRole('TRAINER')")` or similar if not every logged-in user may call it.
6. Throw `NotFoundException`, `ConflictException` and so on for expected errors.
7. Run `.\mvnw.cmd verify`.

## Rules

- **Never import another service's classes.** There is no shared Java library (ASSUMPTIONS D-08). Services talk through REST or Kafka, defined in `contracts/`.
- **Never use another service's database.** Your service connects only to its own database with its own user (D-02). If you need another service's data, call its API or keep a local copy built from its events.
- **Add tables with a new Flyway file**: `V2__create_courses.sql`, `V3__add_course_status.sql`, and so on. **Never edit `V1` or any migration that has already been merged.** Flyway checks every file's checksum and will refuse to start if one changed.
- **Report errors by throwing an `ApiException` subclass**: `BadRequestException` (400), `UnauthorizedException` (401), `ForbiddenException` (403), `NotFoundException` (404), `ConflictException` (409). Each takes a message, or a code and a message: `throw new ConflictException("EMAIL_TAKEN", "Email is already registered")`. The message is shown to the client, so keep it free of SQL and internal details.
  - To point at one field, pass field errors: `new BadRequestException("INVALID_CURRENT_PASSWORD", "Current password is incorrect", List.of(new ErrorResponse.FieldError("currentPassword", "Current password is incorrect")))`. They appear in the body's `fieldErrors`, like a failed `@Valid`.
  - For another status or an extra response header (for example `423` with `Retry-After`), write your own subclass of `ApiException` and override `getHeaders()`.
- **Do not add another `@RestControllerAdvice`.** `GlobalExceptionHandler` already turns every exception into the standard error body.
- **The template files are the same in all six services:** `common/`, `security/SecurityConfig` and its handlers, `config/OpenApiConfig`, the test `support/` package, `Dockerfile`, `.dockerignore`, and the template parts of `application*.yml` and `pom.xml`. Don't edit them yourself. If you find a bug there, tell M1 so it is fixed everywhere. `scripts/check-template.ps1` compares them (CI job `template-parity`) and lists any difference.
- **`ApplicationStartupIntegrationTest` only checks that V1 ran first and succeeded**, so adding `V2__...` and later migrations doesn't break it. Don't pin the full list of versions there.

### The error body

Every error looks like this (HLD §4.8):

```json
{ "timestamp": "2026-12-11T10:15:30Z", "status": 404, "code": "COURSE_NOT_FOUND",
  "message": "Course 42 not found", "path": "/api/v1/courses/42",
  "traceId": "6b1c…", "fieldErrors": [] }
```

`fieldErrors` is filled for validation errors (`@Valid` on a request body), with one `{ "field", "message" }` per bad field.

Codes the template produces for you:

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | `@Valid` failed; `fieldErrors` lists the bad fields |
| 400 | `MALFORMED_REQUEST` | The body is missing, isn't valid JSON, has a value of the wrong type, or **has a field the DTO doesn't declare** (see below). The message says which (table below) |
| 400 | `INVALID_PARAMETER` | A path or query parameter has the wrong type |
| 401 | `UNAUTHORIZED` | No token, or the token is invalid, expired, or has the wrong issuer or audience |
| 403 | `FORBIDDEN` | The role or `@PreAuthorize` check failed |
| 404 | `NOT_FOUND` | No such path |
| 405 | `METHOD_NOT_ALLOWED` | Wrong HTTP method |
| 409 | `CONFLICT` | A database constraint failed (duplicate key and so on) |
| 409 | `CONCURRENT_MODIFICATION` | Two requests changed the same row at once: a JPA `@Version` check failed (`ObjectOptimisticLockingFailureException` or `OptimisticLockException`). The client should reload and retry. |
| 500 | `INTERNAL_ERROR` | Anything unexpected (details only in the log) |

**Unknown JSON fields are rejected.** `spring.jackson.deserialization.fail-on-unknown-properties` is `true`, so `{"title":"Java","isAdmin":true}` sent to a DTO without `isAdmin` returns 400 `MALFORMED_REQUEST` instead of silently dropping the field. This catches typos in client code and stops clients from trying to set fields they shouldn't. If a DTO really must ignore extra fields, put `@JsonIgnoreProperties(ignoreUnknown = true)` on that record and say why in a comment.

What a `MALFORMED_REQUEST` says (M5). The message and `fieldErrors` name what was wrong, never Java class names or parser positions:

| Cause | `message` | `fieldErrors` |
|---|---|---|
| unknown field | `Unknown field 'isAdmin'` | `[{"field": "isAdmin", "message": "unknown field"}]` |
| invalid enum value | `Invalid value 'TEST' for 'level'` | `[{"field": "level", "message": "must be one of BEGINNER, INTERMEDIATE, ADVANCED"}]` |
| other wrong value or type (text for a number, a number too large) | `Invalid value for 'count'` | `[{"field": "count", "message": "invalid value"}]` |
| broken JSON (e.g. a trailing comma) | `Request body is not valid JSON` | empty |
| no body | `Request body is missing` | empty |
| JSON of the wrong shape (e.g. a string instead of an object) | `Request body does not have the expected structure` | empty |

Nested fields use their JSON path, e.g. `lessons[2].title`.

### Security in one paragraph

Every path except health, metrics (`/actuator/prometheus`) and Swagger needs a valid JWT (default-deny). A service can open more paths with the list property `lms.security.public-paths` (empty by default). Only identity-service sets it, for `/api/v1/auth/**` and `/.well-known/jwks.json`; don't set it in your service without asking M1. A token is accepted only if its signature checks out against identity-service's public keys (JWKS), it hasn't expired, its `iss` is `lms-identity` and its `aud` contains `lms-api` (ASSUMPTIONS D-14; override with `JWT_ISSUER` / `JWT_AUDIENCE`). `SecurityConfig.jwtDecoder` builds that check; `SecurityConfig.tokenValidator(...)` is the shared validator list. If the token can't be checked at all because identity-service's keys can't be fetched (for example while an identity replica restarts), the answer is **503 `SERVICE_UNAVAILABLE`** with `Retry-After: 1` instead of a 500 (`RestAuthenticationFailureHandler`), so the gateway retries a GET on another replica (ASSUMPTIONS D-18). Tests that use `jwtWithRoles(...)` or `jwt()` skip the decoder, so they need no real token. The token's `roles` claim, for example `["TRAINER"]`, becomes the Spring authority `ROLE_TRAINER`, so `@PreAuthorize("hasRole('TRAINER')")` works. The user id is the token's subject: in a controller, take `@AuthenticationPrincipal Jwt jwt` and call `jwt.getSubject()`.

## Test templates

There are two kinds of tests:

- **Unit tests** (`*Test`): one class, dependencies mocked with Mockito, no Spring. Fast. Most tests should be these.
- **Integration tests** (`*IntegrationTest`): extend `AbstractIntegrationTest`. They start the whole service against a real Postgres (Testcontainers) and call it with MockMvc. Use them for repositories, migrations, controllers and security.

`mvnw verify` runs both. Copy the templates below and change the names.

### 1. Unit test with Mockito

```java
package com.syskan.lms.course.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

import java.util.Optional;

import com.syskan.lms.course.common.NotFoundException;
import com.syskan.lms.course.domain.Course;
import com.syskan.lms.course.infrastructure.CourseRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

@ExtendWith(MockitoExtension.class)
class CourseServiceTest {

    @Mock
    private CourseRepository courseRepository;

    @InjectMocks
    private CourseService courseService;

    @Test
    void returnsTheCourseWhenItExists() {
        when(courseRepository.findById(42L)).thenReturn(Optional.of(new Course(42L, "Java 101")));

        assertThat(courseService.get(42L).getTitle()).isEqualTo("Java 101");
    }

    @Test
    void throwsNotFoundWhenTheCourseIsMissing() {
        when(courseRepository.findById(42L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> courseService.get(42L))
                .isInstanceOf(NotFoundException.class)
                .hasMessage("Course 42 not found");
    }
}
```

### 2. Integration test (real Postgres)

```java
package com.syskan.lms.course.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;

import com.syskan.lms.course.domain.Course;
import com.syskan.lms.course.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

@Transactional // each test is rolled back, so tests don't see each other's rows
class CourseRepositoryIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    private CourseRepository courseRepository;

    @Test
    void savesAndFindsACourse() {
        Course saved = courseRepository.save(new Course(null, "Java 101"));

        assertThat(courseRepository.findById(saved.getId())).get()
                .extracting(Course::getTitle).isEqualTo("Java 101");
    }
}
```

All integration tests share one Postgres container and one Spring context, so they start fast after the first. The container lives for the whole test run: a class with `@DirtiesContext` or its own context (for example `@TestPropertySource`) no longer stops it for the classes after it (M5; `support/PostgresTestcontainer` registers only the connection details as a bean, not the container). Avoid `@MockitoBean` (the Boot 4 replacement for `@MockBean`) in integration tests unless you really need it: each different set of mocks starts a new Spring context.

### 3. Controller test with a JWT and roles

`jwtWithRoles(...)` (from `AbstractIntegrationTest`) adds a fake, already-validated token, so no real login or JWKS is needed.

```java
package com.syskan.lms.course.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.course.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

class CourseControllerIntegrationTest extends AbstractIntegrationTest {

    @Test
    void trainerCanCreateACourse() throws Exception {
        mockMvc.perform(post("/api/v1/courses")
                        .with(jwtWithRoles("TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                { "title": "Java 101" }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.title").value("Java 101"));
    }

    @Test
    void blankTitleGivesValidationError() throws Exception {
        mockMvc.perform(post("/api/v1/courses")
                        .with(jwtWithRoles("TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{ \"title\": \"\" }"))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", "/api/v1/courses"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("title"));
    }
}
```

Need a specific user id (for ownership checks)? Build the token yourself:

```java
jwt().jwt(token -> token.subject("trainer-7").claim("roles", List.of("TRAINER")))
     .authorities(SecurityConfig.rolesAuthoritiesConverter())
```

### 4. 401 and 403 tests

`errorResponse(status, code, path)` checks the status and every field of the error body.

```java
@Test
void noTokenGives401() throws Exception {
    mockMvc.perform(post("/api/v1/courses"))
            .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/courses"));
}

@Test
void learnerCannotCreateACourse() throws Exception {
    mockMvc.perform(post("/api/v1/courses")
                    .with(jwtWithRoles("LEARNER"))
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{ \"title\": \"Java 101\" }"))
            .andExpect(errorResponse(403, "FORBIDDEN", "/api/v1/courses"));
}
```

Write one 401 test per endpoint and one 403 test per role that is not allowed (HLD §4.9 RBAC matrix).

## The coverage gate

- JaCoCo records which lines and branches (each side of an `if`, `&&`, `?:`, `switch` case) your tests ran.
- `.\mvnw.cmd test` runs the tests and writes the report. `.\mvnw.cmd verify` also **fails the build if line or branch coverage is below 95%** for the service as a whole (ASSUMPTIONS D-11).
- Not counted: the `*Application` class, everything in `config/`, and logic-free records in `api/dto/`.
- Open `target\site\jacoco\index.html` in a browser. Click down to a class:
  - green line: ran in a test
  - red line: never ran
  - yellow line or diamond: only some branches ran. Hover the diamond to see how many.
- When the gate fails, the log says which limit was missed, e.g. `branches covered ratio is 0.91, but expected minimum is 0.95`. Open the report, find the red and yellow code, and add tests for that behaviour. Don't add tests that only touch code without checking anything.

## Creating a service with `new-service.ps1`

All six services already exist, so this is for reference (for example, if a service has to be regenerated):

```powershell
.\scripts\new-service.ps1 -Name course-service -Package course -Port 8082 -Db course
```

It copies `services/identity-service` to `services/course-service`, skipping `target/` and IDE files, and renames the artifact, Java package and folders, `CourseServiceApplication`, the port, `course_db` / `course_user` and `/api/v1/course`. It stops if the folder already exists. `-Owns "..."` sets the README's ownership line. The JWKS URI keeps port 8081 on purpose, because every service checks tokens against identity-service's keys.

## Common errors

| What you see | Cause and fix |
|---|---|
| `Could not find a valid Docker environment` (tests fail at startup) | Docker Desktop is not running. Start it, wait until it says "running", and run the tests again. |
| `Web server failed to start. Port 8082 was already in use.` | Another app (often an old run of the service) holds the port. Find it with `Get-NetTCPConnection -LocalPort 8082` and stop it, or run on another port with `$env:SERVER_PORT = "9082"`. |
| `The JAVA_HOME environment variable is not defined correctly` | Point it at your JDK for this terminal: `$env:JAVA_HOME = "C:\Program Files\Java\jdk-21"` (or your JDK 25 folder). Set it permanently in Windows "Environment Variables" so you don't have to repeat it. |
| `Schema-validation: missing table [courses]` (or missing column) | `ddl-auto: validate` means Hibernate checks your entities against the real schema and never creates tables. You added or changed an entity without a migration. Add `V2__...sql` (or the next number). |
| `Validate failed: Migrations have failed validation` / checksum mismatch | Someone edited a migration that already ran. Undo the edit and put the change in a new `V<n>__...sql`. On your own machine you can also drop and recreate your local database. |
| `password authentication failed for user "course_user"` | `LMS_DB_PASSWORD` is missing or wrong. Set `$env:LMS_DB_PASSWORD` before `.\mvnw.cmd spring-boot:run`, or use `.\mvnw.cmd spring-boot:test-run`, which starts its own database. The database variables are `LMS_DB_URL`, `LMS_DB_USERNAME` and `LMS_DB_PASSWORD`: the `LMS_` prefix keeps unrelated global `DB_*` variables on your PC (from another project) away from the service. |
| `Could not locate PropertySource ... localhost:8888` warning at startup | Normal when config-server is not running. The service uses its local defaults. |
