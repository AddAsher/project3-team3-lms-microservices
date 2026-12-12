package com.syskan.lms.content.common;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.support.AbstractIntegrationTest;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class GlobalExceptionHandlerTest extends AbstractIntegrationTest {

    static final UUID USER = UUID.randomUUID();

    @Test
    void apiExceptionKeepsItsStatusAndCode() throws Exception {
        mvc.perform(get("/test/errors/bad-request").with(as(USER, "LEARNER")))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.status").value(400))
            .andExpect(jsonPath("$.code").value("SOMETHING_INVALID"))
            .andExpect(jsonPath("$.message").value("bad"))
            .andExpect(jsonPath("$.path").value("/test/errors/bad-request"))
            .andExpect(jsonPath("$.timestamp").isNotEmpty())
            .andExpect(jsonPath("$.traceId").hasJsonPath())
            .andExpect(jsonPath("$.fieldErrors").isArray());
    }

    @Test
    void unauthorizedExceptionIs401() throws Exception {
        mvc.perform(get("/test/errors/unauthorized").with(as(USER, "LEARNER")))
            .andExpect(status().isUnauthorized())
            .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    @Test
    void integrityViolationIs409WithoutSql() throws Exception {
        mvc.perform(get("/test/errors/integrity").with(as(USER, "LEARNER")))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONFLICT"))
            .andExpect(content().string(not(containsString("uq_x"))));
    }

    @Test
    void optimisticLockIs409ConcurrentModification() throws Exception {
        mvc.perform(get("/test/errors/optimistic").with(as(USER, "LEARNER")))
            .andExpect(status().isConflict())
            .andExpect(jsonPath("$.code").value("CONCURRENT_MODIFICATION"));
    }

    @Test
    void unexpectedErrorIs500WithoutDetails() throws Exception {
        mvc.perform(get("/test/errors/boom").with(as(USER, "LEARNER")))
            .andExpect(status().isInternalServerError())
            .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
            .andExpect(content().string(not(containsString("secret"))))
            .andExpect(content().string(not(containsString("IllegalStateException"))));
    }

    @Test
    void methodSecurityDenialIs403() throws Exception {
        mvc.perform(get("/test/errors/admin-only").with(as(USER, "LEARNER")))
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("FORBIDDEN"));
    }

    @Test
    void unknownPathIs404() throws Exception {
        mvc.perform(get("/api/v1/nothing-here").with(as(USER, "LEARNER")))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("NOT_FOUND"));
    }

    @Test
    void wrongMethodIs405() throws Exception {
        mvc.perform(delete("/test/errors/boom").with(as(USER, "LEARNER")))
            .andExpect(status().isMethodNotAllowed())
            .andExpect(jsonPath("$.code").value("METHOD_NOT_ALLOWED"));
    }
}
