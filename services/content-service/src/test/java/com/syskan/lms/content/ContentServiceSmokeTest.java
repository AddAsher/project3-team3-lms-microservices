package com.syskan.lms.content;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.test.web.servlet.MockMvc;

/** Starts the full context on a real Postgres: Flyway baseline applies and security is wired. */
@SpringBootTest(properties = {
    "spring.cloud.config.enabled=false",
    "management.tracing.sampling.probability=0"
})
@AutoConfigureMockMvc
@AutoConfigureMetrics
@Import(TestcontainersConfiguration.class)
class ContentServiceSmokeTest {

    @Autowired
    MockMvc mvc;

    @Test
    void healthIsPublicAndUp() throws Exception {
        mvc.perform(get("/actuator/health"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void prometheusIsPublic() throws Exception {
        mvc.perform(get("/actuator/prometheus")).andExpect(status().isOk());
    }

    @Test
    void apiRequiresToken() throws Exception {
        mvc.perform(get("/api/v1/courses/00000000-0000-0000-0000-000000000001/content"))
            .andExpect(status().isUnauthorized());
    }

    @Test
    void apiAcceptsValidToken() throws Exception {
        // No controllers yet, so an authenticated request reaches MVC and gets 404, not 401.
        mvc.perform(get("/api/v1/courses/00000000-0000-0000-0000-000000000001/content")
                .with(jwt().jwt(j -> j.claim("roles", java.util.List.of("LEARNER")))))
            .andExpect(status().isNotFound());
    }
}
