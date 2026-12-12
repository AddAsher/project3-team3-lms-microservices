package com.syskan.lms.identity.api;

import static com.syskan.lms.identity.support.TestJwts.jwtFor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.support.IdentityIntegrationTest;
import com.syskan.lms.identity.support.TestJwts;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

/** GET/PATCH /users/me and PUT /users/me/password. */
class UserControllerIntegrationTest extends IdentityIntegrationTest {

    private static final String ME = "/api/v1/users/me";
    private static final String PASSWORD_PATH = "/api/v1/users/me/password";

    @Test
    void meReturnsTheCallersAccount() throws Exception {
        mockMvc.perform(get(ME).with(jwtFor(LEARNER1, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(LEARNER1.toString()))
                .andExpect(jsonPath("$.email").value("learner1@lms.test"))
                .andExpect(jsonPath("$.roles", contains("LEARNER")));
    }

    @Test
    void meForAnUnknownUserIs404AndANonUuidSubjectIs401() throws Exception {
        mockMvc.perform(get(ME).with(jwtFor(UUID.randomUUID(), "LEARNER")))
                .andExpect(errorResponse(404, "NOT_FOUND", ME));
        mockMvc.perform(get(ME).with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(401, "UNAUTHORIZED", ME));
    }

    @Test
    void patchMeRenames() throws Exception {
        UUID id = register(newEmail());

        mockMvc.perform(patch(ME).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("firstName", "  Grace ", "lastName", "Hopper"))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.firstName").value("Grace"))
                .andExpect(jsonPath("$.lastName").value("Hopper"));

        assertThat(jdbc.queryForObject("SELECT first_name FROM users WHERE id = ?", String.class, id))
                .isEqualTo("Grace");
        mockMvc.perform(patch(ME).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("firstName", "", "lastName", "H"))))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", ME));
    }

    @Test
    void changePasswordKeepsThisSessionAndSignsOutTheOthers() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        Map<String, Object> thisSession = login(email, PASSWORD);
        Map<String, Object> otherSession = login(email, PASSWORD);
        UUID sid = UUID.fromString((String) TestJwts.claims((String) thisSession.get("accessToken")).get("sid"));

        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, sid, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", "NewPassword456"))))
                .andExpect(status().isNoContent());

        postJson("/api/v1/auth/refresh", Map.of("refreshToken", otherSession.get("refreshToken")))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
        postJson("/api/v1/auth/refresh", Map.of("refreshToken", thisSession.get("refreshToken")))
                .andExpect(status().isOk());
        postJson("/api/v1/auth/login", Map.of("email", email, "password", PASSWORD))
                .andExpect(errorResponse(401, "INVALID_CREDENTIALS", "/api/v1/auth/login"));
        login(email, "NewPassword456");
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'PASSWORD_CHANGED' AND target_id = ? "
                + "AND (details->>'revokedSessions')::int = 1", id)).isEqualTo(1);
    }

    @Test
    void changePasswordWithoutASessionClaimSignsOutEverySession() throws Exception {
        String email = newEmail();
        UUID id = register(email);
        Map<String, Object> session = login(email, PASSWORD);

        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", "NewPassword456"))))
                .andExpect(status().isNoContent());

        postJson("/api/v1/auth/refresh", Map.of("refreshToken", session.get("refreshToken")))
                .andExpect(errorResponse(401, "INVALID_REFRESH_TOKEN", "/api/v1/auth/refresh"));
    }

    @Test
    void changePasswordErrors() throws Exception {
        UUID id = register(newEmail());

        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", "wrong-pass1", "newPassword", "NewPassword456"))))
                .andExpect(errorResponse(400, "INVALID_CURRENT_PASSWORD", PASSWORD_PATH))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("currentPassword"));
        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", PASSWORD))))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", PASSWORD_PATH))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("newPassword"))
                .andExpect(jsonPath("$.fieldErrors[0].message")
                        .value("New password must be different from the current one"));
        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", "é".repeat(40) + "a1"))))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", PASSWORD_PATH))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("newPassword"));
        mockMvc.perform(put(PASSWORD_PATH).with(jwtFor(id, "LEARNER")).contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", "weak"))))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", PASSWORD_PATH));
        assertThat(count("SELECT count(*) FROM audit_log WHERE action = 'PASSWORD_CHANGED' AND target_id = ?", id))
                .isZero();
    }
}
