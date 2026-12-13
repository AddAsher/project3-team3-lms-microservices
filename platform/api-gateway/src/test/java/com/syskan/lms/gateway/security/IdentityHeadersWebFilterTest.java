package com.syskan.lms.gateway.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.Optional;

import com.syskan.lms.gateway.GatewayHeaders;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ServerWebExchange;

/** Header handling for tokens without a roles claim (identity always sends one; others might not). */
class IdentityHeadersWebFilterTest {

    @Test
    void tokenWithoutRolesClaimGetsAUserIdButNoRolesHeader() {
        Jwt jwt = Jwt.withTokenValue("t").header("alg", "RS256").subject("user-1")
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60)).build();
        MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get("/x")
                .header(GatewayHeaders.USER_ROLES, "ADMIN"));

        ServerWebExchange result = IdentityHeadersWebFilter.withIdentityHeaders(exchange, Optional.of(jwt));

        HttpHeaders headers = result.getRequest().getHeaders();
        assertThat(headers.getFirst(GatewayHeaders.USER_ID)).isEqualTo("user-1");
        assertThat(headers.containsHeader(GatewayHeaders.USER_ROLES)).isFalse();
    }
}
