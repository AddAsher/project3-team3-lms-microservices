package com.syskan.lms.content.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

class JwtRolesConverterTest {

    final SecurityConfig config = new SecurityConfig();

    static Jwt.Builder token() {
        return Jwt.withTokenValue("t").header("alg", "RS256").subject("u")
                .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(60));
    }

    // Spring Security 7 also adds FACTOR_BEARER to every bearer token; only ROLE_* matter here.
    static java.util.List<String> roles(org.springframework.security.core.Authentication auth) {
        return auth.getAuthorities().stream().map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_")).toList();
    }

    @Test
    void rolesClaimBecomesRoleAuthorities() {
        var auth = config.jwtAuthenticationConverter().convert(token().claim("roles", List.of("ADMIN", "TRAINER")).build());
        assertThat(roles(auth)).containsExactlyInAnyOrder("ROLE_ADMIN", "ROLE_TRAINER");
    }

    @Test
    void missingRolesClaimGivesNoAuthorities() {
        var auth = config.jwtAuthenticationConverter().convert(token().claim("email", "a@b.c").build());
        assertThat(roles(auth)).isEmpty();
    }
}
