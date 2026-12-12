package com.syskan.lms.identity.api;

import static com.syskan.lms.identity.support.TestJwts.jwtFor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/** ADMIN user list, read, role and status changes. Changes are made on fresh users, never on seed users. */
class AdminUserControllerIntegrationTest extends IdentityIntegrationTest {

    private static final String USERS = "/api/v1/admin/users";

    private ResultActions patchAsAdmin(String path, Object body) throws Exception {
        return mockMvc.perform(patch(path).with(jwtFor(ADMIN1, "ADMIN")).contentType(MediaType.APPLICATION_JSON)
                .content(body(body)));
    }

    @Test
    void listIsPagedOldestFirst() throws Exception {
        mockMvc.perform(get(USERS).with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.page").value(0))
                .andExpect(jsonPath("$.size").value(10))
                .andExpect(jsonPath("$.content.length()").value(10))
                .andExpect(jsonPath("$.content[0].id").value(ADMIN1.toString()))
                .andExpect(jsonPath("$.totalElements").value(greaterThanOrEqualTo(27)))
                .andExpect(jsonPath("$.totalPages").value(greaterThanOrEqualTo(3)));
        String body = mockMvc.perform(get(USERS).param("page", "1").param("size", "5").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertThat(readMap(body).keySet()).containsExactly("content", "page", "size", "totalElements", "totalPages");
        assertThat(json.readTree(body).get("content").get(0).get("id").asString()).isEqualTo(seedId(6).toString());
    }

    @Test
    void listFilters() throws Exception {
        mockMvc.perform(get(USERS).param("search", "@lms.test").param("role", "TRAINER").param("size", "100")
                        .with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(jsonPath("$.totalElements").value(5))
                .andExpect(jsonPath("$.content[0].email").value("trainer1@lms.test"));
        mockMvc.perform(get(USERS).param("search", "@LMS.test").param("status", "INACTIVE")
                        .with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(jsonPath("$.totalElements").value(2));
        mockMvc.perform(get(USERS).param("search", "learner1@").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(jsonPath("$.totalElements").value(1))
                .andExpect(jsonPath("$.content[0].id").value(LEARNER1.toString()));
        // % and _ are plain text in a search, not wildcards.
        mockMvc.perform(get(USERS).param("search", "%").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(jsonPath("$.totalElements").value(0));
        mockMvc.perform(get(USERS).param("search", " ").param("size", "1").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(jsonPath("$.totalElements").value(greaterThanOrEqualTo(27)));
    }

    @Test
    void listRejectsBadParameters() throws Exception {
        mockMvc.perform(get(USERS).param("size", "101").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(400, "BAD_REQUEST", USERS));
        mockMvc.perform(get(USERS).param("size", "0").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(400, "BAD_REQUEST", USERS));
        mockMvc.perform(get(USERS).param("page", "-1").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(400, "BAD_REQUEST", USERS));
        mockMvc.perform(get(USERS).param("role", "BOSS").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(400, "INVALID_PARAMETER", USERS));
    }

    @Test
    void getOneUser() throws Exception {
        mockMvc.perform(get(USERS + "/" + TRAINER1).with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.email").value("trainer1@lms.test"))
                .andExpect(jsonPath("$.roles", contains("TRAINER")));
        UUID missing = UUID.randomUUID();
        mockMvc.perform(get(USERS + "/" + missing).with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(404, "NOT_FOUND", USERS + "/" + missing));
        mockMvc.perform(get(USERS + "/not-a-uuid").with(jwtFor(ADMIN1, "ADMIN")))
                .andExpect(errorResponse(400, "INVALID_PARAMETER", USERS + "/not-a-uuid"));
    }

    @Test
    void replaceRolesSignsTheUserOutAndRecordsIt() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String refresh = (String) login(email, PASSWORD).get("refreshToken");
        long version = jdbc.queryForObject("SELECT version FROM users WHERE id = ?", Long.class, id);

        patchAsAdmin(USERS + "/" + id + "/roles", Map.of("roles", List.of("LEARNER", "TRAINER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.roles", contains("TRAINER", "LEARNER")));

        assertThat(jdbc.queryForObject("SELECT version FROM users WHERE id = ?", Long.class, id)).isGreaterThan(version);
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", refresh))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        assertThat(jdbc.queryForObject("SELECT details::text FROM audit_log WHERE action = 'ROLES_CHANGED' "
                + "AND target_id = ?", String.class, id))
                .contains("\"newRoles\": [\"TRAINER\", \"LEARNER\"]").contains("\"oldRoles\": [\"LEARNER\"]");
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'ROLES_CHANGED' AND actor_id = ? "
                + "AND target_id = ?", ADMIN1, id)).isEqualTo(1);
        assertThat(count("SELECT count(*) FROM outbox_event WHERE event_type = 'UserRolesChanged' "
                + "AND aggregate_id = ?", id)).isEqualTo(1);
        // A new login carries the new roles.
        Map<String, Object> again = login(email, PASSWORD);
        assertThat(com.syskan.lms.identity.support.TestJwts.claims((String) again.get("accessToken")))
                .containsEntry("roles", List.of("TRAINER", "LEARNER"));
    }

    @Test
    void sameRolesChangeNothing() throws Exception {
        UUID id = register(newEmail());

        patchAsAdmin(USERS + "/" + id + "/roles", Map.of("roles", List.of("LEARNER"))).andExpect(status().isOk());

        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'ROLES_CHANGED' AND target_id = ?", id))
                .isZero();
        assertThat(count("SELECT count(*) FROM outbox_event WHERE event_type = 'UserRolesChanged' "
                + "AND aggregate_id = ?", id)).isZero();
    }

    @Test
    void roleChangeErrors() throws Exception {
        UUID id = register(newEmail());
        patchAsAdmin(USERS + "/" + ADMIN1 + "/roles", Map.of("roles", List.of("LEARNER")))
                .andExpect(errorResponse(400, "CANNOT_MODIFY_SELF", USERS + "/" + ADMIN1 + "/roles"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("roles"));
        patchAsAdmin(USERS + "/" + id + "/roles", Map.of("roles", List.of()))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", USERS + "/" + id + "/roles"));
        patchAsAdmin(USERS + "/" + id + "/roles", Map.of("roles", List.of("BOSS")))
                .andExpect(errorResponse(400, "MALFORMED_REQUEST", USERS + "/" + id + "/roles"));
        UUID missing = UUID.randomUUID();
        patchAsAdmin(USERS + "/" + missing + "/roles", Map.of("roles", List.of("TRAINER")))
                .andExpect(errorResponse(404, "NOT_FOUND", USERS + "/" + missing + "/roles"));
    }

    @Test
    void deactivateAndReactivate() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String refresh = (String) login(email, PASSWORD).get("refreshToken");

        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "INACTIVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("INACTIVE"));

        postJson("/api/v1/auth/refresh", Map.of("refreshToken", refresh))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        postJson("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .andExpect(errorResponse(403, "ACCOUNT_INACTIVE", "/api/v1/auth/login"));
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'USER_DEACTIVATED' AND target_id = ?", id))
                .isEqualTo(1);
        assertThat(count("SELECT count(*) FROM outbox_event WHERE event_type = 'UserStatusChanged' "
                + "AND aggregate_id = ? AND payload->'payload'->>'newStatus' = 'INACTIVE'", id)).isEqualTo(1);

        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "ACTIVE"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ACTIVE"));
        login(email, PASSWORD);
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'USER_ACTIVATED' AND target_id = ?", id))
                .isEqualTo(1);
    }

    @Test
    void reactivatingClearsALockout() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        for (int i = 0; i < 5; i++) {
            postJson("/api/v1/auth/login", Map.of("email", email, "password", "wrong-pass1"));
        }
        postJson("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .andExpect(status().isLocked());

        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "INACTIVE")).andExpect(status().isOk());
        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "ACTIVE")).andExpect(status().isOk());

        login(email, PASSWORD);
    }

    @Test
    void statusChangeErrorsAndNoOp() throws Exception {
        UUID id = register(newEmail());
        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "ACTIVE")).andExpect(status().isOk());
        assertThat(count("SELECT count(*) FROM outbox_event WHERE event_type = 'UserStatusChanged' "
                + "AND aggregate_id = ?", id)).isZero();

        patchAsAdmin(USERS + "/" + ADMIN1 + "/status", Map.of("status", "INACTIVE"))
                .andExpect(errorResponse(400, "CANNOT_MODIFY_SELF", USERS + "/" + ADMIN1 + "/status"));
        patchAsAdmin(USERS + "/" + id + "/status", Map.of())
                .andExpect(errorResponse(400, "VALIDATION_FAILED", USERS + "/" + id + "/status"));
        patchAsAdmin(USERS + "/" + id + "/status", Map.of("status", "DELETED"))
                .andExpect(errorResponse(400, "MALFORMED_REQUEST", USERS + "/" + id + "/status"));
    }
}
