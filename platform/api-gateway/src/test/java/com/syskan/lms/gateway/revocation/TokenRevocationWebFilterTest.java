package com.syskan.lms.gateway.revocation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicBoolean;

import com.syskan.lms.gateway.GatewayErrorWriter;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.data.redis.RedisConnectionFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import reactor.core.publisher.Mono;
import tools.jackson.databind.json.JsonMapper;

/** The branches the integration test doesn't reach easily; TokenRevocationTest covers the real flow. */
@ExtendWith(OutputCaptureExtension.class)
class TokenRevocationWebFilterTest {

    private static final String USER = "6f1c2a8e-3b7d-4c1e-9a0f-1d2e3f4a5b6c";
    private static final long MARKER = 1_796_904_930L;

    private final TokensValidAfterStore store = mock(TokensValidAfterStore.class);
    private final TokenRevocationWebFilter filter =
            new TokenRevocationWebFilter(store, new GatewayErrorWriter(JsonMapper.builder().build()));
    private final MockServerWebExchange exchange = MockServerWebExchange.from(MockServerHttpRequest.get("/x"));
    private final AtomicBoolean passed = new AtomicBoolean();

    @Test
    void withoutATokenNothingIsChecked() {
        run(null);
        assertThat(passed).isTrue();

        run(new TestingAuthenticationToken("user", "password"));
        assertThat(passed).isTrue();
    }

    @Test
    void noMarkerPasses() {
        when(store.validAfter(USER)).thenReturn(Mono.empty());

        run(token(Instant.ofEpochSecond(1)));

        assertThat(passed).isTrue();
    }

    @Test
    void aTokenFromTheSameSecondPassesAndAnOlderOneIsRevoked() {
        when(store.validAfter(USER)).thenReturn(Mono.just(MARKER));

        run(token(Instant.ofEpochSecond(MARKER, 999_000_000)));
        assertThat(passed).isTrue();

        passed.set(false);
        run(token(Instant.ofEpochSecond(MARKER - 1, 999_000_000)));
        assertThat(passed).isFalse();
        assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(exchange.getResponse().getHeaders().getFirst(HttpHeaders.WWW_AUTHENTICATE))
                .isEqualTo(TokenRevocationWebFilter.CHALLENGE);
        assertThat(exchange.getResponse().getBodyAsString().block()).contains("\"code\":\"TOKEN_REVOKED\"")
                .contains("Your access was changed. Please sign in again.");
    }

    @Test
    void aTokenWithoutIatCountsAsOlderThanAMarker() {
        when(store.validAfter(USER)).thenReturn(Mono.just(MARKER));

        run(token(null));

        assertThat(passed).isFalse();
        assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void redisDownLetsTheRequestThroughWithAWarning(CapturedOutput output) {
        when(store.validAfter(USER)).thenReturn(Mono.error(new RedisConnectionFailureException("Unable to connect")));

        run(token(Instant.ofEpochSecond(1)));

        assertThat(passed).isTrue();
        assertThat(output.getOut()).contains("WARN")
                .contains("Redis unavailable: token revocation check skipped (fail open)");
    }

    private void run(Authentication authentication) {
        Mono<Void> result = filter.filter(exchange, ignored -> Mono.fromRunnable(() -> passed.set(true)));
        if (authentication != null) {
            result = result.contextWrite(ReactiveSecurityContextHolder.withAuthentication(authentication));
        }
        result.block();
    }

    private static JwtAuthenticationToken token(Instant issuedAt) {
        Jwt.Builder jwt = Jwt.withTokenValue("t").header("alg", "RS256").subject(USER);
        if (issuedAt != null) {
            jwt.issuedAt(issuedAt);
        }
        return new JwtAuthenticationToken(jwt.build());
    }
}
