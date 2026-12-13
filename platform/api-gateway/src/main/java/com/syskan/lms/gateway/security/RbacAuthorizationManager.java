package com.syskan.lms.gateway.security;

import java.util.Set;
import java.util.stream.Collectors;

import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.security.authorization.AuthorizationDecision;
import org.springframework.security.authorization.AuthorizationResult;
import org.springframework.security.authorization.ReactiveAuthorizationManager;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.web.server.authorization.AuthorizationContext;
import reactor.core.publisher.Mono;

/**
 * Route-level RBAC (P3-GW-003): grants a request if the caller is authenticated and has one of the roles
 * the {@link AccessPolicy} asks for. A denied authenticated caller gets 403 {@code FORBIDDEN}; a caller
 * without a token gets 401 (Spring Security's exception translation decides which).
 */
public class RbacAuthorizationManager implements ReactiveAuthorizationManager<AuthorizationContext> {

    private static final String ROLE_PREFIX = "ROLE_";

    private final AccessPolicy policy;

    public RbacAuthorizationManager(AccessPolicy policy) {
        this.policy = policy;
    }

    @Override
    public Mono<AuthorizationResult> authorize(Mono<Authentication> authentication, AuthorizationContext context) {
        ServerHttpRequest request = context.getExchange().getRequest();
        AccessPolicy.Requirement requirement =
                policy.requirementFor(request.getMethod(), request.getPath().pathWithinApplication().value());
        if (requirement.kind() == AccessPolicy.Kind.PUBLIC) {
            return Mono.just(new AuthorizationDecision(true));
        }
        return authentication
                .filter(Authentication::isAuthenticated)
                .<AuthorizationResult>map(caller -> new AuthorizationDecision(requirement.allows(roles(caller))))
                .defaultIfEmpty(new AuthorizationDecision(false));
    }

    /** {@code ROLE_ADMIN} becomes {@code ADMIN}; authorities without the prefix are ignored. */
    static Set<String> roles(Authentication caller) {
        return caller.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(authority -> authority != null && authority.startsWith(ROLE_PREFIX))
                .map(authority -> authority.substring(ROLE_PREFIX.length()))
                .collect(Collectors.toUnmodifiableSet());
    }
}
