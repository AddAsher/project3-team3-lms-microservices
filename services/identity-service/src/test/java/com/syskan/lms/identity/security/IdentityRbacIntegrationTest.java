package com.syskan.lms.identity.security;

import static com.syskan.lms.identity.support.TestJwts.jwtFor;
import static org.hamcrest.Matchers.matchesPattern;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.ServerSocket;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.infrastructure.UserRepository;
import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

/**
 * Task 8: who may call what. One row per endpoint (Task 5) and caller. Authorized callers send requests
 * that change nothing (or only a fresh user), so the expected status shows the role check passed.
 *
 * <p>Runs on a real port with the template's real {@code JwtDecoder}, which fetches identity-service's own
 * JWKS over HTTP, so the token cases at the end use real signed tokens.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.DEFINED_PORT,
        properties = "spring.cloud.config.enabled=false")
class IdentityRbacIntegrationTest extends IdentityIntegrationTest {

    private static final int PORT = freePort();
    /** The caller for the /users/me rows (a fresh LEARNER in the database, whatever role its token claims). */
    private static UUID self;
    /** The user the admin rows act on. */
    private static UUID target;

    @Autowired
    private JwtKeyProvider keys;

    @Autowired
    private UserRepository users;

    @DynamicPropertySource
    static void realServer(DynamicPropertyRegistry registry) {
        registry.add("server.port", () -> PORT);
        registry.add("spring.security.oauth2.resourceserver.jwt.jwk-set-uri",
                () -> "http://localhost:" + PORT + "/.well-known/jwks.json");
    }

    @ParameterizedTest(name = "{0} as {1} -> {2}")
    @CsvSource(delimiter = '|', textBlock = """
            register       | ANONYMOUS | 400
            register       | LEARNER   | 400
            register       | TRAINER   | 400
            register       | ADMIN     | 400
            login          | ANONYMOUS | 400
            login          | LEARNER   | 400
            login          | TRAINER   | 400
            login          | ADMIN     | 400
            refresh        | ANONYMOUS | 401
            refresh        | LEARNER   | 401
            refresh        | TRAINER   | 401
            refresh        | ADMIN     | 401
            logout         | ANONYMOUS | 204
            logout         | LEARNER   | 204
            logout         | TRAINER   | 204
            logout         | ADMIN     | 204
            jwks           | ANONYMOUS | 200
            jwks           | LEARNER   | 200
            jwks           | TRAINER   | 200
            jwks           | ADMIN     | 200
            getMe          | ANONYMOUS | 401
            getMe          | LEARNER   | 200
            getMe          | TRAINER   | 200
            getMe          | ADMIN     | 200
            patchMe        | ANONYMOUS | 401
            patchMe        | LEARNER   | 200
            patchMe        | TRAINER   | 200
            patchMe        | ADMIN     | 200
            changePassword | ANONYMOUS | 401
            changePassword | LEARNER   | 400
            changePassword | TRAINER   | 400
            changePassword | ADMIN     | 400
            listUsers      | ANONYMOUS | 401
            listUsers      | LEARNER   | 403
            listUsers      | TRAINER   | 403
            listUsers      | ADMIN     | 200
            getUser        | ANONYMOUS | 401
            getUser        | LEARNER   | 403
            getUser        | TRAINER   | 403
            getUser        | ADMIN     | 200
            changeRoles    | ANONYMOUS | 401
            changeRoles    | LEARNER   | 403
            changeRoles    | TRAINER   | 403
            changeRoles    | ADMIN     | 200
            changeStatus   | ANONYMOUS | 401
            changeStatus   | LEARNER   | 403
            changeStatus   | TRAINER   | 403
            changeStatus   | ADMIN     | 200
            """)
    void rbac(String endpoint, String caller, int expectedStatus) throws Exception {
        setUpUsers();
        MockHttpServletRequestBuilder request = request(endpoint);
        if (!"ANONYMOUS".equals(caller)) {
            UUID subject = "ADMIN".equals(caller) && endpoint.startsWith("change") && !"changePassword".equals(endpoint)
                    ? ADMIN1 : self;
            request.with(jwtFor(subject, caller));
        }
        mockMvc.perform(request).andExpect(status().is(expectedStatus));
    }

    /**
     * Requests chosen so an allowed caller gets a fixed answer without changing seed data: public endpoints
     * get an invalid body (400) or an unknown token (401, 204); the role-protected ones succeed on fresh users
     * (same roles or status again is a no-op); the password change uses a wrong current password (400).
     */
    private MockHttpServletRequestBuilder request(String endpoint) {
        return switch (endpoint) {
            case "register" -> json(post("/api/v1/auth/register"), Map.of());
            case "login" -> json(post("/api/v1/auth/login"), Map.of());
            case "refresh" -> json(post("/api/v1/auth/refresh"), Map.of("refreshToken", "unknown"));
            case "logout" -> json(post("/api/v1/auth/logout"), Map.of("refreshToken", "unknown"));
            case "jwks" -> get("/.well-known/jwks.json");
            case "getMe" -> get("/api/v1/users/me");
            case "patchMe" -> json(patch("/api/v1/users/me"), Map.of("firstName", "Rbac", "lastName", "Self"));
            case "changePassword" -> json(put("/api/v1/users/me/password"),
                    Map.of("currentPassword", "wrong-pass1", "newPassword", "NewPassword456"));
            case "listUsers" -> get("/api/v1/admin/users");
            case "getUser" -> get("/api/v1/admin/users/" + target);
            case "changeRoles" -> json(patch("/api/v1/admin/users/" + target + "/roles"),
                    Map.of("roles", List.of("LEARNER")));
            case "changeStatus" -> json(patch("/api/v1/admin/users/" + target + "/status"),
                    Map.of("status", "ACTIVE"));
            default -> throw new IllegalArgumentException(endpoint);
        };
    }

    private MockHttpServletRequestBuilder json(MockHttpServletRequestBuilder request, Object body) {
        return request.contentType(MediaType.APPLICATION_JSON).content(body(body));
    }

    private void setUpUsers() throws Exception {
        if (self == null) {
            self = register(newEmail());
            target = register(newEmail());
        }
    }

    // ---- Real tokens through the real decoder ---------------------------------------------------------

    @Test
    void aRealTokenFromLoginIsAccepted() throws Exception {
        String token = (String) login("learner1@lms.test", PASSWORD).get("accessToken");

        mockMvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk());
    }

    @Test
    void anExpiredTokenIs401() throws Exception {
        String token = tokens(keys, Instant.now().minus(Duration.ofMinutes(20)), "lms-api").issue(learner1(),
                UUID.randomUUID()).value();

        mockMvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/users/me"));
    }

    @Test
    void aTokenSignedByAnotherKeyIs401() throws Exception {
        JwtKeyProvider otherKey = new JwtKeyProvider("", "", Set.of("test"));
        String token = tokens(otherKey, Instant.now(), "lms-api").issue(learner1(), UUID.randomUUID()).value();

        mockMvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/users/me"));
    }

    @Test
    void aTokenForAnotherAudienceIs401() throws Exception {
        String token = tokens(keys, Instant.now(), "some-other-api").issue(learner1(), UUID.randomUUID()).value();

        mockMvc.perform(get("/api/v1/users/me").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/users/me"));
    }

    @Test
    void afterARoleChangeTheOldRefreshTokenIs401() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String refresh = (String) login(email, PASSWORD).get("refreshToken");
        String adminToken = (String) login("admin1@lms.test", PASSWORD).get("accessToken");

        mockMvc.perform(json(patch("/api/v1/admin/users/" + id + "/roles"), Map.of("roles", List.of("TRAINER")))
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        postJson("/api/v1/auth/refresh", Map.of("refreshToken", refresh))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
    }

    @Test
    void aLockedAccountIs423WithRetryAfter() throws Exception {
        String email = newEmail();
        register(email);
        for (int i = 0; i < 5; i++) {
            postJson("/api/v1/auth/login", Map.of("email", email, "password", "wrong-pass1"))
                    .andExpect(status().isUnauthorized());
        }

        postJson("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .andExpect(errorResponse(423, "ACCOUNT_LOCKED", "/api/v1/auth/login"))
                .andExpect(header().string(HttpHeaders.RETRY_AFTER, matchesPattern("\\d+")));
    }

    private User learner1() {
        return users.findWithRolesById(LEARNER1).orElseThrow();
    }

    private static TokenService tokens(JwtKeyProvider signingKeys, Instant now, String audience) {
        return new TokenService(signingKeys, Clock.fixed(now, ZoneOffset.UTC), "lms-identity", audience,
                Duration.ofMinutes(15));
    }

    private static int freePort() {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        } catch (IOException ex) {
            throw new UncheckedIOException(ex);
        }
    }
}
