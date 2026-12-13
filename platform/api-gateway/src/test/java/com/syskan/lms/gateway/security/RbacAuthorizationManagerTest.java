package com.syskan.lms.gateway.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.authorization.AuthorizationResult;
import org.springframework.security.core.Authentication;
import org.springframework.security.web.server.authorization.AuthorizationContext;
import reactor.core.publisher.Mono;

/** Branches of the RBAC decision that the integration tests can't reach (public rule, unauthenticated token). */
class RbacAuthorizationManagerTest {

    private final RbacAuthorizationManager manager = new RbacAuthorizationManager(AccessPolicy.of(List.of(
            new RbacProperties.Rule("POST", "/open", "public"),
            new RbacProperties.Rule("GET", "/admin", "ADMIN"))));

    @Test
    void publicRuleIsGrantedWithoutAnyAuthentication() {
        assertThat(decide(MockServerHttpRequest.post("/open"), Mono.empty())).isTrue();
    }

    @Test
    void noAuthenticationIsDenied() {
        assertThat(decide(MockServerHttpRequest.get("/admin"), Mono.empty())).isFalse();
    }

    @Test
    void authenticationThatIsNotAuthenticatedIsDenied() {
        TestingAuthenticationToken notYet = new TestingAuthenticationToken("u", null, "ROLE_ADMIN");
        notYet.setAuthenticated(false);

        assertThat(decide(MockServerHttpRequest.get("/admin"), Mono.just(notYet))).isFalse();
    }

    @Test
    void roleComesFromTheRolePrefixedAuthorityOnly() {
        Authentication scopeOnly = new TestingAuthenticationToken("u", null, "SCOPE_ADMIN", "ADMIN");
        Authentication admin = new TestingAuthenticationToken("u", null, "SCOPE_x", "ROLE_ADMIN");

        assertThat(decide(MockServerHttpRequest.get("/admin"), Mono.just(scopeOnly))).isFalse();
        assertThat(decide(MockServerHttpRequest.get("/admin"), Mono.just(admin))).isTrue();
    }

    private boolean decide(MockServerHttpRequest.BaseBuilder<?> request, Mono<Authentication> authentication) {
        AuthorizationContext context = new AuthorizationContext(MockServerWebExchange.from(request));
        AuthorizationResult result = manager.authorize(authentication, context).block();
        return result != null && result.isGranted();
    }
}
