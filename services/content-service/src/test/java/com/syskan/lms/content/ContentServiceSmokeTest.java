package com.syskan.lms.content;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;

/** The service starts on real Postgres, migrations apply, and only public endpoints skip auth. */
@AutoConfigureMetrics
class ContentServiceSmokeTest extends AbstractIntegrationTest {

    @Test
    void flywayAppliedAllMigrations() {
        Integer applied = jdbc.queryForObject(
                "SELECT count(*) FROM flyway_schema_history WHERE success AND version IN ('1', '2', '3')", Integer.class);
        assertThat(applied).isEqualTo(3);
    }

    @Test
    void readinessIsPublicAndUp() throws Exception {
        mvc.perform(get("/actuator/health/readiness"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void prometheusIsPublic() throws Exception {
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isOk());
    }

    @Test
    void apiDocsArePublicAndDeclareBearerAuth() throws Exception {
        mvc.perform(get("/v3/api-docs"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"));
    }

    @Test
    void apiWithoutTokenIs401Json() throws Exception {
        mvc.perform(get("/api/v1/courses/00000000-0000-0000-0000-000000000001/content"))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"))
            .andExpect(jsonPath("$.path").value("/api/v1/courses/00000000-0000-0000-0000-000000000001/content"))
            .andExpect(jsonPath("$.traceId").hasJsonPath());
    }
}
