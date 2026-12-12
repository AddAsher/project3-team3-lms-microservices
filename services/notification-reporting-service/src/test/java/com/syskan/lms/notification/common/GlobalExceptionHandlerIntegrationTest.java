package com.syskan.lms.notification.common;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

/** One test per exception mapping, using the test-only TestErrorController. */
class GlobalExceptionHandlerIntegrationTest extends AbstractIntegrationTest {

    private static final String BASE = "/test/errors";

    @Test
    void apiExceptionUsesItsOwnStatusAndCode() throws Exception {
        mockMvc.perform(get(BASE + "/api-exception").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(404, "USER_NOT_FOUND", BASE + "/api-exception"))
                .andExpect(jsonPath("$.message").value("User not found"))
                .andExpect(jsonPath("$.traceId").isString())
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    @Test
    void apiExceptionCarriesItsFieldErrorsAndHeaders() throws Exception {
        mockMvc.perform(get(BASE + "/api-exception-details").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(423, "LOCKED_THING", BASE + "/api-exception-details"))
                .andExpect(header().string("Retry-After", "30"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("thing"))
                .andExpect(jsonPath("$.fieldErrors[0].message").value("is locked"));
    }

    @Test
    void invalidBodyGivesValidationFailedWithFieldErrors() throws Exception {
        mockMvc.perform(post(BASE + "/validation").with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"\"}"))
                .andExpect(errorResponse(400, "VALIDATION_FAILED", BASE + "/validation"))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("name"))
                .andExpect(jsonPath("$.fieldErrors[0].message").isNotEmpty());
    }

    @Test
    void malformedJsonGives400() throws Exception {
        mockMvc.perform(post(BASE + "/validation").with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{not json"))
                .andExpect(errorResponse(400, "MALFORMED_REQUEST", BASE + "/validation"));
    }

    @Test
    void wrongParameterTypeGives400() throws Exception {
        mockMvc.perform(get(BASE + "/type-mismatch/abc").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(400, "INVALID_PARAMETER", BASE + "/type-mismatch/abc"))
                .andExpect(jsonPath("$.message").value("Parameter 'id' has an invalid value"));
    }

    @Test
    void unknownPathGives404() throws Exception {
        mockMvc.perform(get(BASE + "/no-such-thing").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(404, "NOT_FOUND", BASE + "/no-such-thing"));
    }

    @Test
    void wrongMethodGives405() throws Exception {
        mockMvc.perform(delete(BASE + "/api-exception").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(405, "METHOD_NOT_ALLOWED", BASE + "/api-exception"));
    }

    @Test
    void dataIntegrityViolationGives409WithoutSqlDetails() throws Exception {
        mockMvc.perform(get(BASE + "/data-integrity").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(409, "CONFLICT", BASE + "/data-integrity"))
                .andExpect(content().string(not(containsString("users_email_key"))));
    }

    @Test
    void springOptimisticLockFailureGives409ConcurrentModification() throws Exception {
        mockMvc.perform(get(BASE + "/optimistic-lock").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(409, "CONCURRENT_MODIFICATION", BASE + "/optimistic-lock"))
                .andExpect(content().string(not(containsString("Course"))));
    }

    @Test
    void jpaOptimisticLockExceptionGives409ConcurrentModification() throws Exception {
        mockMvc.perform(get(BASE + "/jpa-optimistic-lock").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(409, "CONCURRENT_MODIFICATION", BASE + "/jpa-optimistic-lock"))
                .andExpect(content().string(not(containsString("another transaction"))));
    }

    @Test
    void unknownJsonFieldGives400MalformedRequest() throws Exception {
        mockMvc.perform(post(BASE + "/validation").with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Ada\",\"isAdmin\":true}"))
                .andExpect(errorResponse(400, "MALFORMED_REQUEST", BASE + "/validation"))
                .andExpect(content().string(not(containsString("isAdmin"))));
    }

    @Test
    void knownJsonFieldsAreAccepted() throws Exception {
        mockMvc.perform(post(BASE + "/validation").with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Ada\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void accessDeniedGives403() throws Exception {
        mockMvc.perform(get(BASE + "/access-denied").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(403, "FORBIDDEN", BASE + "/access-denied"))
                .andExpect(content().string(not(containsString("internal detail"))));
    }

    @Test
    void authenticationExceptionGives401() throws Exception {
        mockMvc.perform(get(BASE + "/authentication").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(401, "UNAUTHORIZED", BASE + "/authentication"));
    }

    @Test
    void springClientErrorKeepsItsStatusWithAGenericMessage() throws Exception {
        mockMvc.perform(get(BASE + "/missing-param").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(400, "BAD_REQUEST", BASE + "/missing-param"));
    }

    @Test
    void springServerErrorGives500() throws Exception {
        mockMvc.perform(get(BASE + "/spring-server-error").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(500, "INTERNAL_ERROR", BASE + "/spring-server-error"));
    }

    @Test
    void unexpectedErrorGives500WithoutLeakingDetails() throws Exception {
        mockMvc.perform(get(BASE + "/unexpected").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(500, "INTERNAL_ERROR", BASE + "/unexpected"))
                .andExpect(jsonPath("$.message").value("An unexpected error occurred"))
                .andExpect(content().string(not(containsString("IllegalStateException"))))
                .andExpect(content().string(not(containsString("select"))));
    }
}
