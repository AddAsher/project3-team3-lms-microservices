package com.syskan.lms.notification.security;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;

import java.nio.charset.StandardCharsets;
import java.util.Base64;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/**
 * A real bearer token while the identity service's keys (JWKS) can't be fetched: 503, not 500, so the gateway retries
 * a GET on another replica (ASSUMPTIONS D-18). Its own Spring context: the JWKS address is a closed port.
 */
@TestPropertySource(properties =
        "spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://127.0.0.1:9/.well-known/jwks.json")
class JwksUnavailableIntegrationTest extends AbstractIntegrationTest {

    private static final String INFO = "/api/v1/notification/info";

    /** A well-formed RS256 token with a key id. The keys are fetched before the signature is checked. */
    private static final String TOKEN = base64Url("{\"alg\":\"RS256\",\"kid\":\"test-key\"}") + "."
            + base64Url("{\"sub\":\"someone\"}") + "." + base64Url("not-a-real-signature");

    @Test
    void aTokenThatCantBeCheckedBecauseTheKeysAreUnavailableGives503() throws Exception {
        mockMvc.perform(get(INFO).header("Authorization", "Bearer " + TOKEN))
                .andExpect(errorResponse(503, "SERVICE_UNAVAILABLE", INFO))
                .andExpect(header().string("Retry-After", "1"))
                .andExpect(header().string("Connection", "close"));
    }

    @Test
    void aMalformedTokenIsStill401() throws Exception {
        mockMvc.perform(get(INFO).header("Authorization", "Bearer not-a-jwt"))
                .andExpect(errorResponse(401, "UNAUTHORIZED", INFO))
                .andExpect(header().string("WWW-Authenticate", "Bearer"));
    }

    private static String base64Url(String text) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(text.getBytes(StandardCharsets.UTF_8));
    }
}
