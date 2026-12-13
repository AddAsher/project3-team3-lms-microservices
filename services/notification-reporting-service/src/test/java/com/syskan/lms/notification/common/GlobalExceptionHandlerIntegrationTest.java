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
import org.springframework.test.web.servlet.ResultActions;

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
    void malformedJsonGives400WithoutParserDetails() throws Exception {
        malformed("/validation", "{not json", "Request body is not valid JSON")
                .andExpect(jsonPath("$.fieldErrors").isEmpty())
                .andExpect(content().string(not(containsString("line"))))
                .andExpect(content().string(not(containsString("column"))));
    }

    @Test
    void trailingCommaIsNotValidJson() throws Exception {
        malformed("/validation", "{\"name\":\"Ada\",}", "Request body is not valid JSON")
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    @Test
    void syntaxErrorInsideANestedValueIsNotValidJson() throws Exception {
        malformed("/body", "{\"items\":[{\"title\":\"a\",}]}", "Request body is not valid JSON")
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    @Test
    void missingBodyIsNamedAsMissing() throws Exception {
        malformed("/validation", "", "Request body is missing")
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    @Test
    void unknownFieldIsNamed() throws Exception {
        malformed("/validation", "{\"name\":\"Ada\",\"isAdmin\":true}", "Unknown field 'isAdmin'")
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("isAdmin"))
                .andExpect(jsonPath("$.fieldErrors[0].message").value("unknown field"));
    }

    @Test
    void unknownNestedFieldIsNamedWithItsPath() throws Exception {
        malformed("/body", "{\"items\":[{\"title\":\"a\",\"x\":1}]}", "Unknown field 'items[0].x'")
                .andExpect(jsonPath("$.fieldErrors[0].field").value("items[0].x"));
    }

    @Test
    void invalidEnumValueListsTheAllowedValues() throws Exception {
        malformed("/body", "{\"level\":\"TEST\"}", "Invalid value 'TEST' for 'level'")
                .andExpect(jsonPath("$.fieldErrors.length()").value(1))
                .andExpect(jsonPath("$.fieldErrors[0].field").value("level"))
                .andExpect(jsonPath("$.fieldErrors[0].message")
                        .value("must be one of BEGINNER, INTERMEDIATE, ADVANCED"));
    }

    @Test
    void wrongTypeNamesTheFieldWithoutJavaTypes() throws Exception {
        malformed("/body", "{\"count\":\"abc\"}", "Invalid value for 'count'")
                .andExpect(jsonPath("$.fieldErrors[0].field").value("count"))
                .andExpect(jsonPath("$.fieldErrors[0].message").value("invalid value"))
                .andExpect(content().string(not(containsString("Integer"))))
                .andExpect(content().string(not(containsString("java"))));
    }

    @Test
    void numberTooLargeNamesTheField() throws Exception {
        malformed("/body", "{\"count\":99999999999999999999}", "Invalid value for 'count'")
                .andExpect(jsonPath("$.fieldErrors[0].field").value("count"));
    }

    @Test
    void bodyOfTheWrongShapeSaysSo() throws Exception {
        malformed("/body", "\"just text\"", "Request body does not have the expected structure")
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    private ResultActions malformed(String path, String body,
            String expectedMessage) throws Exception {
        return mockMvc.perform(post(BASE + path).with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(errorResponse(400, "MALFORMED_REQUEST", BASE + path))
                .andExpect(jsonPath("$.message").value(expectedMessage))
                .andExpect(content().string(not(containsString("tools.jackson"))))
                .andExpect(content().string(not(containsString("Exception"))));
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
