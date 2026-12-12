package com.syskan.lms.identity.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.syskan.lms.identity.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;

/**
 * identity-service sets {@code lms.security.public-paths}: the auth endpoints and the JWKS need no
 * token. A path that does not exist there gives 404 (not 401), so the security layer let it through.
 */
class IdentityPublicPathsIntegrationTest extends AbstractIntegrationTest {

    @Test
    void authPathsNeedNoToken() throws Exception {
        mockMvc.perform(get("/api/v1/auth/no-such-endpoint"))
                .andExpect(errorResponse(404, "NOT_FOUND", "/api/v1/auth/no-such-endpoint"));
    }

    @Test
    void otherPathsStillNeedAToken() throws Exception {
        mockMvc.perform(get("/api/v1/users/no-such-endpoint"))
                .andExpect(errorResponse(401, "UNAUTHORIZED", "/api/v1/users/no-such-endpoint"));
    }
}
