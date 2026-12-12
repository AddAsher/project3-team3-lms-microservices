package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

import java.time.Clock;
import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.domain.AuditAction;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.json.JsonMapper;

/** Details that look like secrets are refused before anything is written or logged. */
class AuditServiceTest {

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final AuditService audit = new AuditService(jdbc, JsonMapper.builder().build(), Clock.systemUTC());

    @ParameterizedTest
    @ValueSource(strings = {"password", "newPassword", "passwordHash", "refreshToken", "accessToken", "clientSecret"})
    void secretLookingKeysAreRefused(String key) {
        UUID id = UUID.randomUUID();
        assertThatThrownBy(() -> audit.record(AuditAction.LOGIN_FAILURE, id, AuditService.TARGET_USER, id,
                Map.of(key, "x")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining(key);
        verifyNoInteractions(jdbc);
    }

    @Test
    void emptyDetailsAreFine() {
        audit.record(AuditAction.LOGIN_SUCCESS, null, AuditService.TARGET_USER, null, Map.of());
    }
}
