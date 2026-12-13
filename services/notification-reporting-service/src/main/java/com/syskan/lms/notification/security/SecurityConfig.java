package com.syskan.lms.notification.security;

import java.util.List;
import java.util.stream.Stream;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.Environment;
import org.springframework.security.config.ObjectPostProcessor;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.core.DelegatingOAuth2TokenValidator;
import org.springframework.security.oauth2.core.OAuth2TokenValidator;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtAudienceValidator;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;

/**
 * Stateless JWT resource server (HLD §4.9). Default-deny: only the paths in {@link #PUBLIC_PATHS},
 * plus the service's own {@value #PUBLIC_PATHS_PROPERTY}, are open; everything else needs a valid
 * bearer token. Use {@code @PreAuthorize("hasRole('ADMIN')")} on controller methods for role checks.
 */
@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    /** The token claim that holds the user's roles, e.g. {@code ["ADMIN"]}. */
    public static final String ROLES_CLAIM = "roles";

    /**
     * Extra public paths for one service: a list, empty by default. Only the identity service sets it
     * (login, register, refresh, logout and JWKS); the other services leave it unset.
     */
    public static final String PUBLIC_PATHS_PROPERTY = "lms.security.public-paths";

    static final String[] PUBLIC_PATHS = {
        "/actuator/health/**",
        "/actuator/info",
        "/actuator/prometheus",
        "/swagger-ui.html",
        "/swagger-ui/**",
        "/v3/api-docs/**",
        "/error",
    };

    @Bean
    SecurityFilterChain securityFilterChain(HttpSecurity http, JwtAuthenticationConverter jwtAuthenticationConverter,
            RestAuthenticationEntryPoint authenticationEntryPoint, RestAccessDeniedHandler accessDeniedHandler,
            RestAuthenticationFailureHandler authenticationFailureHandler, Environment environment) throws Exception {
        String[] publicPaths = publicPaths(environment);
        http
                // Bearer tokens only, no cookies: CSRF protection is not needed.
                .csrf(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .logout(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(publicPaths).permitAll()
                        .anyRequest().authenticated())
                .oauth2ResourceServer(oauth2 -> oauth2
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthenticationConverter))
                        .authenticationEntryPoint(authenticationEntryPoint)
                        .accessDeniedHandler(accessDeniedHandler)
                        // A token that can't be checked because the keys are unavailable is a 503, not a 500.
                        .withObjectPostProcessor(new ObjectPostProcessor<BearerTokenAuthenticationFilter>() {
                            @Override
                            public <O extends BearerTokenAuthenticationFilter> O postProcess(O filter) {
                                filter.setAuthenticationFailureHandler(authenticationFailureHandler);
                                return filter;
                            }
                        }))
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(authenticationEntryPoint)
                        .accessDeniedHandler(accessDeniedHandler));
        return http.build();
    }

    /**
     * {@link #PUBLIC_PATHS} followed by the paths in {@value #PUBLIC_PATHS_PROPERTY}
     * (a YAML list or a comma-separated value; blank entries are ignored).
     */
    public static String[] publicPaths(Environment environment) {
        List<String> extra = Binder.get(environment)
                .bind(PUBLIC_PATHS_PROPERTY, Bindable.listOf(String.class))
                .orElse(List.of());
        return Stream.concat(Stream.of(PUBLIC_PATHS),
                        extra.stream().map(String::trim).filter(path -> !path.isEmpty()))
                .toArray(String[]::new);
    }

    /**
     * Decodes bearer tokens with notification-reporting-service's public keys (JWKS, fetched on first use) and
     * accepts a token only if its signature and expiry are valid, {@code iss} is the expected issuer
     * and {@code aud} contains the expected audience (HLD §4.9, ASSUMPTIONS D-14). Built here instead
     * of with {@code issuer-uri}, which would need a discovery endpoint notification-reporting-service does not have.
     */
    @Bean
    JwtDecoder jwtDecoder(@Value("${spring.security.oauth2.resourceserver.jwt.jwk-set-uri}") String jwkSetUri,
            @Value("${lms.security.jwt.issuer}") String issuer,
            @Value("${lms.security.jwt.audience}") String audience) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(jwkSetUri).build();
        decoder.setJwtValidator(tokenValidator(issuer, audience));
        return decoder;
    }

    /** Default checks (expiry, not-before) plus issuer and audience. Shared with the decoder tests. */
    public static OAuth2TokenValidator<Jwt> tokenValidator(String issuer, String audience) {
        return new DelegatingOAuth2TokenValidator<>(
                JwtValidators.createDefaultWithIssuer(issuer),
                new JwtAudienceValidator(audience));
    }

    /** Maps the {@code roles} claim to authorities: {@code ["ADMIN"]} becomes {@code ROLE_ADMIN}. */
    @Bean
    JwtAuthenticationConverter jwtAuthenticationConverter() {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(rolesAuthoritiesConverter());
        return converter;
    }

    /** The claim-to-authority part on its own; tests pass it to {@code jwt().authorities(...)}. */
    public static JwtGrantedAuthoritiesConverter rolesAuthoritiesConverter() {
        JwtGrantedAuthoritiesConverter authorities = new JwtGrantedAuthoritiesConverter();
        authorities.setAuthoritiesClaimName(ROLES_CLAIM);
        authorities.setAuthorityPrefix("ROLE_");
        return authorities;
    }
}
