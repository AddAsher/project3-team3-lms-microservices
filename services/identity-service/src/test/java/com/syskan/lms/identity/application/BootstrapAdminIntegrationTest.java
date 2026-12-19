package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.application.BootstrapAdminService.Outcome;
import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.transaction.annotation.Transactional;

/**
 * The bootstrap admin on a real database: with every seed admin made inactive (inside this test's transaction,
 * rolled back afterwards) it is created once, with an audit row whose actor is the system, and a second call
 * (a restart, the other replica) finds it and does nothing.
 */
@Transactional
class BootstrapAdminIntegrationTest extends IdentityIntegrationTest {

    @Autowired
    private BootstrapAdminService service;

    @Test
    void createsTheAdminOnceAndAuditsItAsTheSystem() {
        jdbc.update("UPDATE users SET status = 'INACTIVE' WHERE status = 'ACTIVE' AND id IN "
                + "(SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = 'ADMIN')");
        String email = newEmail();

        assertThat(service.ensureAdmin(email, "Bootstrap-Pass-42", true)).isEqualTo(Outcome.CREATED);
        assertThat(service.ensureAdmin(email, "Bootstrap-Pass-42", true)).isEqualTo(Outcome.ADMIN_EXISTS);

        UUID id = jdbc.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, email);
        assertThat(jdbc.queryForList("SELECT r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id "
                + "WHERE ur.user_id = ?", String.class, id)).containsExactly("ADMIN");
        Map<String, Object> audit = jdbc.queryForMap(
                "SELECT actor_id, details->>'actor' AS actor FROM audit_log WHERE action = 'USER_REGISTERED' "
                        + "AND target_id = ?", id);
        assertThat(audit.get("actor_id")).isNull();
        assertThat(audit.get("actor")).isEqualTo("system");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox_event WHERE aggregate_id = ? "
                + "AND event_type = 'UserRegistered'", Long.class, id)).isEqualTo(1L);
    }
}
