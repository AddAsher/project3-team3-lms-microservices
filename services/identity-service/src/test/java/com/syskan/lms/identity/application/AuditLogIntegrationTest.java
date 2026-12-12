package com.syskan.lms.identity.application;

import static com.syskan.lms.identity.support.TestJwts.jwtFor;
import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.support.IdentityIntegrationTest;
import com.syskan.lms.identity.support.TestJwts;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;

/**
 * Task 6: the audit trail of a whole session (register, login, refresh, change password) is in the
 * {@code audit_log} table and on the AUDIT logger, and no log line contains a password, a password
 * hash, an access token or a refresh token.
 */
@ExtendWith(OutputCaptureExtension.class)
class AuditLogIntegrationTest extends IdentityIntegrationTest {

    private static final String NEW_PASSWORD = "AnotherSecret789";

    @Test
    void aWholeSessionIsAuditedAndNoSecretIsLogged(CapturedOutput output) throws Exception {
        String email = newEmail();
        UUID id = register(email);
        String oldHash = jdbc.queryForObject("SELECT password_hash FROM users WHERE id = ?", String.class, id);
        Map<String, Object> login = login(email, PASSWORD);
        String accessToken = (String) login.get("accessToken");
        String firstRefresh = (String) login.get("refreshToken");
        String refreshed = postJson("/api/v1/auth/refresh", Map.of("refreshToken", firstRefresh))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String secondAccess = (String) readMap(refreshed).get("accessToken");
        String secondRefresh = (String) readMap(refreshed).get("refreshToken");
        UUID sid = UUID.fromString((String) TestJwts.claims(accessToken).get("sid"));
        mockMvc.perform(put("/api/v1/users/me/password").with(jwtFor(id, sid, "LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body(Map.of("currentPassword", PASSWORD, "newPassword", NEW_PASSWORD))))
                .andExpect(status().isNoContent());
        String newHash = jdbc.queryForObject("SELECT password_hash FROM users WHERE id = ?", String.class, id);

        assertThat(jdbc.queryForList("SELECT action FROM audit_log WHERE target_id = ? ORDER BY created_at",
                String.class, id)).containsExactly("USER_REGISTERED", "LOGIN_SUCCESS", "PASSWORD_CHANGED");
        assertThat(count("SELECT count(*) FROM audit_log WHERE target_id = ? AND trace_id IS NOT NULL", id))
                .isEqualTo(3);
        assertThat(output.getAll())
                .contains("AUDIT", "action=USER_REGISTERED", "action=LOGIN_SUCCESS", "action=PASSWORD_CHANGED")
                .contains(id.toString())
                .doesNotContain(PASSWORD, NEW_PASSWORD, oldHash, newHash, "$2a$")
                .doesNotContain(accessToken, secondAccess, firstRefresh, secondRefresh)
                // Parts of a token are as bad as the whole: check the signature and the payload too.
                .doesNotContain(accessToken.split("\\.")[1], accessToken.split("\\.")[2]);
        // The stored refresh-token hashes are not logged either.
        jdbc.queryForList("SELECT token_hash FROM refresh_tokens WHERE user_id = ?", String.class, id)
                .forEach(hash -> assertThat(output.getAll()).doesNotContain(hash));
    }
}
