package com.syskan.lms.config;

import static org.hamcrest.Matchers.endsWith;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Serves a small test copy of the config repo (src/test/resources/test-config-repo) and checks
 * the precedence order a service sees (first wins). Spring Boot ranks every profile-specific file
 * above every plain file, so the order is: service-profile, application-profile, service, application.
 * A value that must beat application-dev.yml therefore goes in {@code <service>-dev.yml}, not {@code <service>.yml}.
 */
@SpringBootTest(properties = "spring.cloud.config.server.native.search-locations=classpath:/test-config-repo/")
@AutoConfigureMockMvc
@AutoConfigureMetrics
class ConfigServerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Test
    void servicePropertiesComeInPrecedenceOrder() throws Exception {
        mockMvc.perform(get("/identity-service/dev"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("identity-service"))
                .andExpect(jsonPath("$.profiles[0]").value("dev"))
                .andExpect(jsonPath("$.propertySources", hasSize(4)))
                .andExpect(jsonPath("$.propertySources[0].name", endsWith("identity-service-dev.yml")))
                .andExpect(jsonPath("$.propertySources[0].source.source").value("identity-service-dev"))
                .andExpect(jsonPath("$.propertySources[1].name", endsWith("application-dev.yml")))
                .andExpect(jsonPath("$.propertySources[2].name", endsWith("identity-service.yml")))
                .andExpect(jsonPath("$.propertySources[3].name", endsWith("application.yml")))
                .andExpect(jsonPath("$.propertySources[3].source['shared.only-in-application']")
                        .value("from-application"));
    }

    @Test
    void anotherServiceDoesNotSeeIdentityFiles() throws Exception {
        mockMvc.perform(get("/course-service/dev"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.propertySources", hasSize(3)))
                .andExpect(jsonPath("$.propertySources[0].name", endsWith("application-dev.yml")))
                .andExpect(jsonPath("$.propertySources[1].name", endsWith("course-service.yml")))
                .andExpect(jsonPath("$.propertySources[2].name", endsWith("application.yml")));
    }

    @Test
    void profileWithoutFilesFallsBackToSharedDefaults() throws Exception {
        mockMvc.perform(get("/review-service/prod"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.propertySources", hasSize(1)))
                .andExpect(jsonPath("$.propertySources[0].name", endsWith("application.yml")));
    }

    @Test
    void readinessIsUp() throws Exception {
        mockMvc.perform(get("/actuator/health/readiness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void prometheusMetricsAreExposed() throws Exception {
        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk());
    }

    /**
     * P3-SEC-001: only health and prometheus are exposed. Every other /actuator path is 404, and is not
     * answered by the config endpoint as an application called "actuator" (UnexposedActuatorPathFilter).
     */
    @Test
    void infoAndEveryOtherActuatorEndpointAreNotExposed() throws Exception {
        for (String path : new String[] {"/actuator/info", "/actuator/env", "/actuator/beans", "/actuator/configprops",
                "/actuator/info/default", "/actuator/env/dev/main"}) {
            mockMvc.perform(get(path)).andExpect(status().isNotFound());
        }
    }

    @Test
    void theActuatorIndexListsOnlyHealthAndPrometheus() throws Exception {
        mockMvc.perform(get("/actuator"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$._links.health").exists())
                .andExpect(jsonPath("$._links.prometheus").exists())
                .andExpect(jsonPath("$._links.info").doesNotExist())
                .andExpect(jsonPath("$._links.env").doesNotExist());
    }

    @Test
    void anApplicationWhoseNameOnlyStartsWithActuatorIsServedNormally() throws Exception {
        mockMvc.perform(get("/actuatorx/default"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("actuatorx"));
    }
}
