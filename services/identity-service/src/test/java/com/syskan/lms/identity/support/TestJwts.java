package com.syskan.lms.identity.support;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;

import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.security.SecurityConfig;
import com.syskan.lms.identity.security.TokenService;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

/**
 * identity-service test tokens. Unlike the template's {@code jwtWithRoles}, these carry a real user id
 * in {@code sub} (and optionally a session id in {@code sid}), which the user and admin endpoints need.
 */
public final class TestJwts {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    private TestJwts() {
    }

    public static RequestPostProcessor jwtFor(UUID userId, String... roles) {
        return jwt()
                .jwt(token -> token.subject(userId.toString()).claim(SecurityConfig.ROLES_CLAIM, List.of(roles)))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    public static RequestPostProcessor jwtFor(UUID userId, UUID sessionId, String... roles) {
        return jwt()
                .jwt(token -> token.subject(userId.toString()).claim(SecurityConfig.ROLES_CLAIM, List.of(roles))
                        .claim(TokenService.SESSION_CLAIM, sessionId.toString()))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    /** The claims of a compact JWT, read without checking the signature (tests only). */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> claims(String token) {
        return JSON.readValue(Base64.getUrlDecoder().decode(token.split("\\.")[1]), Map.class);
    }

    /** The header of a compact JWT. */
    @SuppressWarnings("unchecked")
    public static Map<String, Object> header(String token) {
        return JSON.readValue(Base64.getUrlDecoder().decode(token.split("\\.")[0]), Map.class);
    }
}
