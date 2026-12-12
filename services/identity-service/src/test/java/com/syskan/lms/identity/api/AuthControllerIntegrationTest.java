package com.syskan.lms.identity.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.support.IdentityIntegrationTest;
import com.syskan.lms.identity.support.TestJwts;
import org.junit.jupiter.api.Test;

/** Register, login (lockout, inactive), refresh (rotation, reuse) and logout through HTTP. */
class AuthControllerIntegrationTest extends IdentityIntegrationTest {

    @Test
    void registerCreatesAnActiveLearnerWithAuditRowAndEvent() throws Exception {
        String email = newEmail();

        String response = postJson("/api/v1/auth/register", Map.of("firstName", " Ada ", "lastName", "Lovelace",
                "email", "  " + email.toUpperCase() + " ", "password", PASSWORD))
                .andExpect(status().isCreated())
                .andExpect(header().string("Location", startsWith("/api/v1/admin/users/")))
                .andExpect(jsonPath("$.email").value(email))
                .andExpect(jsonPath("$.firstName").value("Ada"))
                .andExpect(jsonPath("$.roles", contains("LEARNER")))
                .andExpect(jsonPath("$.status").value("ACTIVE"))
                .andExpect(jsonPath("$.createdAt").isNotEmpty())
                .andExpect(jsonPath("$.lastLoginAt").isEmpty())
                .andReturn().getResponse().getContentAsString();
        UUID id = UUID.fromString(json.readTree(response).get("id").asString());

        assertThat(readMap(response).keySet()).containsExactly("id", "email", "firstName", "lastName", "roles",
                "status", "createdAt", "lastLoginAt");
        assertThat(jdbc.queryForObject("SELECT password_hash FROM users WHERE id = ?", String.class, id))
                .startsWith("$2a$10$");
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'USER_REGISTERED' AND target_id = ?", id))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM outbox_event WHERE event_type = 'UserRegistered' AND aggregate_id = ?",
                id)).isEqualTo(1);
    }

    @Test
    void duplicateEmailIs409AndWritesNothing() throws Exception {
        String email = newEmail();
        register(email);
        int events = count("SELECT count(*) FROM outbox_event");
        int audits = count("SELECT count(*) FROM audit_log WHERE action = 'USER_REGISTERED'");

        postJson("/api/v1/auth/register", Map.of("firstName", "Ada", "lastName", "Lovelace",
                "email", email.toUpperCase(), "password", PASSWORD))
                .andExpect(errorResponse(409, "EMAIL_EXISTS", "/api/v1/auth/register"));

        assertThat(count("SELECT count(*) FROM outbox_event")).isEqualTo(events);
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'USER_REGISTERED'")).isEqualTo(audits);
    }

    @Test
    void registerValidatesEveryField() throws Exception {
        postJson("/api/v1/auth/register", Map.of("firstName", "A", "lastName", "", "email", "nope",
                "password", "short"))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", "/api/v1/auth/register"))
                .andExpect(jsonPath("$.fieldErrors[?(@.field == 'firstName')]").exists())
                .andExpect(jsonPath("$.fieldErrors[?(@.field == 'lastName')]").exists())
                .andExpect(jsonPath("$.fieldErrors[?(@.field == 'email')]").exists())
                .andExpect(jsonPath("$.fieldErrors[?(@.field == 'password')]").exists());
    }

    @Test
    void passwordOver72BytesIsRejected() throws Exception {
        // 42 characters, 82 bytes in UTF-8: passes @Size, fails the BCrypt byte limit.
        String password = "é".repeat(40) + "a1";

        postJson("/api/v1/auth/register", Map.of("firstName", "Ada", "lastName", "Lovelace", "email", newEmail(),
                "password", password))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", "/api/v1/auth/register"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("password"))
                .andExpect(jsonPath("$.fieldErrors[0].message").value("Password must be at most 72 characters"));
    }

    @Test
    void loginReturnsTokensAndTheUser() throws Exception {
        long before = Instant.now().toEpochMilli();

        Map<String, Object> body = login("ADMIN1@lms.test ", PASSWORD);

        assertThat(body.keySet()).containsExactly("accessToken", "tokenType", "expiresAt", "refreshToken",
                "refreshExpiresAt", "user");
        assertThat(body.get("tokenType")).isEqualTo("Bearer");
        long expiresAt = ((Number) body.get("expiresAt")).longValue();
        assertThat(expiresAt - before).isBetween(Duration.ofMinutes(14).toMillis(), Duration.ofMinutes(16).toMillis());
        long refreshExpiresAt = ((Number) body.get("refreshExpiresAt")).longValue();
        assertThat(refreshExpiresAt - before).isBetween(Duration.ofDays(7).minusMinutes(1).toMillis(),
                Duration.ofDays(7).plusMinutes(1).toMillis());
        @SuppressWarnings("unchecked")
        Map<String, Object> user = (Map<String, Object>) body.get("user");
        assertThat(user).containsEntry("id", ADMIN1.toString()).containsEntry("roles", List.of("ADMIN"));
        Map<String, Object> claims = TestJwts.claims((String) body.get("accessToken"));
        assertThat(claims).containsEntry("sub", ADMIN1.toString()).containsEntry("iss", "lms-identity")
                .containsEntry("roles", List.of("ADMIN")).containsEntry("email", "admin1@lms.test");
        String refreshHash = jdbc.queryForObject("SELECT token_hash FROM refresh_tokens WHERE family_id = ?::uuid",
                String.class, claims.get("sid"));
        assertThat(refreshHash).hasSize(64).isNotEqualTo(body.get("refreshToken"));
    }

    @Test
    void loginErrors() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        postJson("/api/v1/auth/login", Map.of("email", "nobody@example.test", "password", PASSWORD))
                .andExpect(errorResponse(401, "INVALID_CREDENTIALS", "/api/v1/auth/login"));
        postJson("/api/v1/auth/login", Map.of("email", email, "password", "wrong-pass1"))
                .andExpect(errorResponse(401, "INVALID_CREDENTIALS", "/api/v1/auth/login"));
        postJson("/api/v1/auth/login", Map.of("email", "", "password", ""))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", "/api/v1/auth/login"));
        String inactiveEmail = jdbc.queryForObject("SELECT email FROM users WHERE id = ?", String.class, INACTIVE1);
        postJson("/api/v1/auth/login", Map.of("email", inactiveEmail, "password", PASSWORD))
                .andExpect(errorResponse(403, "ACCOUNT_INACTIVE", "/api/v1/auth/login"));

        assertThat(count("SELECT failed_login_count FROM users WHERE id = ?", id)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'LOGIN_FAILURE' AND actor_id IS NULL "
                + "AND target_id IS NULL AND details->>'email' = 'nobody@example.test'")).isPositive();
    }

    @Test
    void sixthAttemptAfterFiveWrongPasswordsIsLocked() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        for (int i = 0; i < 5; i++) {
            postJson("/api/v1/auth/login", Map.of("email", email, "password", "wrong-pass1"))
                    .andExpect(errorResponse(401, "INVALID_CREDENTIALS", "/api/v1/auth/login"));
        }

        postJson("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .andExpect(errorResponse(423, "ACCOUNT_LOCKED", "/api/v1/auth/login"))
                .andExpect(header().string("Retry-After", matchesPattern("\\d+")))
                .andExpect(result -> assertThat(Long.parseLong(result.getResponse().getHeader("Retry-After")))
                        .isBetween(880L, 900L));

        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'LOGIN_FAILURE' AND target_id = ?", id))
                .isEqualTo(6);
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'ACCOUNT_LOCKED' AND target_id = ?", id))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM users WHERE id = ? AND failed_login_count = 0 "
                + "AND locked_until > now() + interval '14 minutes'", id)).isEqualTo(1);
    }

    @Test
    void refreshRotatesAndReuseRevokesTheFamily() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String first = (String) login(email, PASSWORD).get("refreshToken");

        String refreshed = postJson("/api/v1/auth/refresh", Map.of("refreshToken", first))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.user.email").value(email))
                .andReturn().getResponse().getContentAsString();
        String second = (String) readMap(refreshed).get("refreshToken");
        assertThat(second).isNotEqualTo(first);
        assertThat(count("SELECT count(*) FROM refresh_tokens WHERE user_id = ? AND replaced_by IS NOT NULL", id))
                .isEqualTo(1);

        // The first token again: reuse. The whole family is revoked, so the second one stops working too.
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", first))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", second))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'REFRESH_TOKEN_REUSE' AND target_id = ?", id))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM refresh_tokens WHERE user_id = ? AND revoked_at IS NULL", id)).isZero();
    }

    @Test
    void refreshErrors() throws Exception {
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", "not-a-real-token"))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", ""))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", "/api/v1/auth/refresh"));
    }

    @Test
    void logoutRevokesAndIsIdempotent() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String refresh = (String) login(email, PASSWORD).get("refreshToken");

        postJson("/api/v1/auth/logout", Map.of("refreshToken", refresh)).andExpect(status().isNoContent());
        postJson("/api/v1/auth/logout", Map.of("refreshToken", refresh)).andExpect(status().isNoContent());
        postJson("/api/v1/auth/logout", Map.of("refreshToken", "unknown")).andExpect(status().isNoContent());

        postJson("/api/v1/auth/refresh", Map.of("refreshToken", refresh))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        // Logout is not reuse: no family-wide revocation and no reuse audit.
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'REFRESH_TOKEN_REUSE' AND target_id = ?", id))
                .isZero();
    }

    @Test
    void jwksIsPublicAndCached() throws Exception {
        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders
                        .get("/.well-known/jwks.json"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "max-age=300, public"))
                .andExpect(jsonPath("$.keys[0].kty").value("RSA"))
                .andExpect(jsonPath("$.keys[0].alg").value("RS256"))
                .andExpect(jsonPath("$.keys[0].use").value("sig"))
                .andExpect(jsonPath("$.keys[0].kid").isNotEmpty())
                .andExpect(jsonPath("$.keys[0].n").isNotEmpty())
                .andExpect(jsonPath("$.keys[0].e").value("AQAB"))
                .andExpect(jsonPath("$.keys[0].d").doesNotExist());
    }
}
