package com.syskan.lms.gateway.security;

import java.time.Clock;
import java.time.Duration;

import com.syskan.lms.gateway.GatewayErrorWriter;
import com.syskan.lms.gateway.revocation.TokenRevocationWebFilter;
import com.syskan.lms.gateway.revocation.TokensValidAfterStore;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.cloud.gateway.config.GlobalCorsProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.server.reactive.ServerHttpRequest;
import org.springframework.security.config.annotation.web.reactive.EnableWebFluxSecurity;
import org.springframework.security.config.web.server.SecurityWebFiltersOrder;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.oauth2.server.resource.authentication.ReactiveJwtAuthenticationConverterAdapter;
import org.springframework.security.web.server.SecurityWebFilterChain;
import org.springframework.security.web.server.context.NoOpServerSecurityContextRepository;
import org.springframework.security.web.server.savedrequest.NoOpServerRequestCache;
import org.springframework.security.web.server.util.matcher.OrServerWebExchangeMatcher;
import org.springframework.security.web.server.util.matcher.PathPatternParserServerWebExchangeMatcher;
import org.springframework.security.web.server.util.matcher.ServerWebExchangeMatcher;
import org.springframework.web.cors.reactive.CorsConfigurationSource;
import org.springframework.web.cors.reactive.CorsUtils;
import org.springframework.web.cors.reactive.UrlBasedCorsConfigurationSource;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.util.pattern.PathPatternParser;

/**
 * The gateway as security checkpoint (HLD §3.4, P3-GW-002/003). Two stateless filter chains:
 * <ol>
 * <li><b>public</b>: CORS preflight, the gateway's own health and info, and every path whose first RBAC
 *     rule is {@code public} (sign-up and sign-in). No token is read at all, so an old token a client
 *     sends along with {@code /auth/refresh} can't turn the refresh into a 401.</li>
 * <li><b>everything else</b>: a valid RS256 token is required (JWKS from identity-service, expiry,
 *     issuer, audience), it must not be revoked ({@link TokenRevocationWebFilter}), then the
 *     {@link AccessPolicy} decides by role. Unknown paths are included, so an
 *     anonymous caller gets 401 for them, never a 404 that would reveal which routes exist.</li>
 * </ol>
 * CORS runs inside both chains, so the gateway's own 401/403 carry the CORS headers too and the SPA can
 * read them. The services still validate the token themselves (defence in depth).
 */
@Configuration(proxyBeanMethods = false)
@EnableWebFluxSecurity
@EnableConfigurationProperties(RbacProperties.class)
public class SecurityConfig {

    /** The gateway's own actuator endpoints anyone may call (Docker health checks use readiness). */
    static final String[] PUBLIC_ACTUATOR_PATHS = {"/actuator/health/**", "/actuator/info"};

    @Bean
    AccessPolicy accessPolicy(RbacProperties properties) {
        return AccessPolicy.of(properties.rules());
    }

    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE)
    SecurityWebFilterChain publicChain(ServerHttpSecurity http, AccessPolicy policy, CorsConfigurationSource cors) {
        return stateless(http, cors)
                .securityMatcher(publicRequests(policy))
                .authorizeExchange(exchanges -> exchanges.anyExchange().permitAll())
                .build();
    }

    @Bean
    @Order(Ordered.HIGHEST_PRECEDENCE + 1)
    SecurityWebFilterChain protectedChain(ServerHttpSecurity http, ReactiveJwtDecoder jwtDecoder, AccessPolicy policy,
            SecurityErrorHandler errors, CorsConfigurationSource cors, TokensValidAfterStore revocations,
            GatewayErrorWriter errorWriter) {
        return stateless(http, cors)
                .oauth2ResourceServer(oauth2 -> oauth2
                        .jwt(jwt -> jwt.jwtDecoder(jwtDecoder).jwtAuthenticationConverter(
                                new ReactiveJwtAuthenticationConverterAdapter(jwtAuthenticationConverter())))
                        .authenticationEntryPoint(errors)
                        .authenticationFailureHandler(errors)
                        .accessDeniedHandler(errors))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(errors)
                        .accessDeniedHandler(errors))
                // Between token validation and the role check: tokens issued before a role or status change.
                .addFilterAfter(new TokenRevocationWebFilter(revocations, errorWriter),
                        SecurityWebFiltersOrder.AUTHENTICATION)
                .authorizeExchange(exchanges -> exchanges.anyExchange().access(new RbacAuthorizationManager(policy)))
                .build();
    }

    /** No sessions, no saved requests, no login forms or CSRF: bearer tokens only. */
    private static ServerHttpSecurity stateless(ServerHttpSecurity http, CorsConfigurationSource cors) {
        return http
                .cors(spec -> spec.configurationSource(cors))
                .csrf(ServerHttpSecurity.CsrfSpec::disable)
                .httpBasic(ServerHttpSecurity.HttpBasicSpec::disable)
                .formLogin(ServerHttpSecurity.FormLoginSpec::disable)
                .logout(ServerHttpSecurity.LogoutSpec::disable)
                .requestCache(cache -> cache.requestCache(NoOpServerRequestCache.getInstance()))
                .securityContextRepository(NoOpServerSecurityContextRepository.getInstance());
    }

    /** Requests that need no token: CORS preflight, public actuator paths and public RBAC rules. */
    static ServerWebExchangeMatcher publicRequests(AccessPolicy policy) {
        ServerWebExchangeMatcher preflight = exchange -> CorsUtils.isPreFlightRequest(exchange.getRequest())
                ? ServerWebExchangeMatcher.MatchResult.match()
                : ServerWebExchangeMatcher.MatchResult.notMatch();
        ServerWebExchangeMatcher publicRule = exchange -> {
            ServerHttpRequest request = exchange.getRequest();
            AccessPolicy.Requirement requirement =
                    policy.requirementFor(request.getMethod(), request.getPath().pathWithinApplication().value());
            return requirement.kind() == AccessPolicy.Kind.PUBLIC
                    ? ServerWebExchangeMatcher.MatchResult.match()
                    : ServerWebExchangeMatcher.MatchResult.notMatch();
        };
        return new OrServerWebExchangeMatcher(preflight,
                new PathPatternParserServerWebExchangeMatcher(PUBLIC_ACTUATOR_PATHS[0]),
                new PathPatternParserServerWebExchangeMatcher(PUBLIC_ACTUATOR_PATHS[1]),
                publicRule);
    }

    /** The {@code roles} claim as authorities: {@code ["ADMIN"]} becomes {@code ROLE_ADMIN}, as in the services. */
    static JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtGrantedAuthoritiesConverter authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName(IdentityHeadersWebFilter.ROLES_CLAIM);
        authorities.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(authorities);
        return converter;
    }

    @Bean
    CachingJwkSource jwkSource(ObjectProvider<WebClient.Builder> webClients,
            @Value("${spring.security.oauth2.resourceserver.jwt.jwk-set-uri}") String jwksUri,
            @Value("${lms.gateway.jwks.cache-ttl}") Duration cacheTtl,
            @Value("${lms.gateway.jwks.refetch-cooldown}") Duration refetchCooldown,
            @Value("${lms.gateway.jwks.fetch-timeout}") Duration fetchTimeout) {
        return new CachingJwkSource(webClients.getIfAvailable(WebClient::builder).build(), jwksUri, cacheTtl,
                refetchCooldown, fetchTimeout, Clock.systemUTC());
    }

    @Bean
    ReactiveJwtDecoder jwtDecoder(CachingJwkSource jwkSource,
            @Value("${lms.security.jwt.issuer}") String issuer,
            @Value("${lms.security.jwt.audience}") String audience) {
        return new GatewayJwtDecoder(jwkSource, issuer, audience);
    }

    /** The gateway's CORS settings ({@code globalcors} in config), applied inside the security chains. */
    @Bean
    CorsConfigurationSource corsConfigurationSource(GlobalCorsProperties properties) {
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource(new PathPatternParser());
        properties.getCorsConfigurations().forEach(source::registerCorsConfiguration);
        return source;
    }
}
