package com.syskan.lms.notification;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

/** Integration test example: the context starts against real Postgres and Flyway ran. */
class ApplicationStartupIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Test
    void contextLoadsAndFlywayAppliedBaseline() {
        List<String> applied = jdbcTemplate.queryForList(
                "select version from flyway_schema_history where success order by installed_rank", String.class);

        // V1 is the template baseline; the service's own migrations (V2, V3, ...) follow it.
        assertThat(applied).startsWith("1");
    }
}
