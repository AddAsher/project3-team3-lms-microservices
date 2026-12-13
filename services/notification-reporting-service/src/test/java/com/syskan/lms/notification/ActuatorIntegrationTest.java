package com.syskan.lms.notification;

import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;

/** Health and prometheus are public (no token) and report healthy; nothing else of the actuator is exposed. */
class ActuatorIntegrationTest extends AbstractIntegrationTest {

    @Test
    void readinessIsUpWithoutAToken() throws Exception {
        mockMvc.perform(get("/actuator/health/readiness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void livenessIsUpWithoutAToken() throws Exception {
        mockMvc.perform(get("/actuator/health/liveness"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"));
    }

    @Test
    void prometheusMetricsArePublic() throws Exception {
        mockMvc.perform(get("/actuator/prometheus"))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("jvm_memory_used_bytes")));
    }

    /** P3-SEC-001: only health and prometheus. Any other actuator path is an unknown path (401, then 404). */
    @Test
    void infoAndEveryOtherEndpointAreNotExposed() throws Exception {
        for (String path : new String[] {"/actuator/info", "/actuator/env", "/actuator/beans", "/actuator/loggers"}) {
            mockMvc.perform(get(path)).andExpect(errorResponse(401, "UNAUTHORIZED", path));
            mockMvc.perform(get(path).with(jwtWithRoles("ADMIN"))).andExpect(errorResponse(404, "NOT_FOUND", path));
        }
    }
}
