package com.syskan.lms.notification.security;

import static org.hamcrest.Matchers.hasItem;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;

/** MockMvc security tests with spring-security-test's jwt(): no real token or JWKS needed. */
class SecurityIntegrationTest extends AbstractIntegrationTest {

    private static final String INFO = "/api/v1/notification/info";

    @Test
    void noTokenGives401Json() throws Exception {
        mockMvc.perform(get(INFO))
                .andExpect(errorResponse(401, "UNAUTHORIZED", INFO))
                .andExpect(header().string("WWW-Authenticate", "Bearer"));
    }

    @Test
    void learnerTokenCanReadInfo() throws Exception {
        mockMvc.perform(get(INFO).with(jwtWithRoles("LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.service").value("notification-reporting-service"))
                .andExpect(jsonPath("$.version").isNotEmpty())
                .andExpect(jsonPath("$.instance").isNotEmpty())
                .andExpect(jsonPath("$.profiles").value(hasItem("test")));
    }

    @Test
    void learnerGets403JsonOnAdminOnlyEndpoint() throws Exception {
        mockMvc.perform(get("/test/admin-only").with(jwtWithRoles("LEARNER")))
                .andExpect(errorResponse(403, "FORBIDDEN", "/test/admin-only"));
    }

    @Test
    void adminCanCallAdminOnlyEndpoint() throws Exception {
        mockMvc.perform(get("/test/admin-only").with(jwtWithRoles("ADMIN")))
                .andExpect(status().isOk());
    }

    @Test
    void unknownPathWithoutTokenIsDeniedByDefault() throws Exception {
        mockMvc.perform(get("/api/v1/anything-else"))
                .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/anything-else"));
    }

    @Test
    void requestIdIsEchoedEvenOnA401() throws Exception {
        mockMvc.perform(get(INFO).header("X-Request-Id", "abc-123"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("X-Request-Id", "abc-123"));
    }

    @Test
    void openApiDocsArePublicAndDeclareBearerAuth() throws Exception {
        mockMvc.perform(get("/v3/api-docs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.info.title").value("notification-reporting-service"))
                // Relative server URL: "Try it out" calls the host the page came from (gateway or service).
                .andExpect(jsonPath("$.servers[0].url").value("/"))
                .andExpect(jsonPath("$.components.securitySchemes.bearerAuth.scheme").value("bearer"));
    }

    @Test
    void swaggerUiIsPublic() throws Exception {
        mockMvc.perform(get("/swagger-ui.html"))
                .andExpect(status().is3xxRedirection());
    }
}
