package com.syskan.lms.notification.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * Unit test: the {@code roles} claim becomes {@code ROLE_*} authorities.
 * (Spring Security 7 also adds a {@code FACTOR_BEARER} authority to every bearer token;
 * it is not a role, so these tests only look at {@code ROLE_*}.)
 */
class JwtRolesMappingTest {

    private final SecurityConfig securityConfig = new SecurityConfig();

    @Test
    void rolesClaimIsMappedToRoleAuthorities() {
        Jwt jwt = jwtBuilder().claim("roles", List.of("ADMIN", "TRAINER")).build();

        AbstractAuthenticationToken authentication = securityConfig.jwtAuthenticationConverter().convert(jwt);

        assertThat(roles(authentication)).containsExactlyInAnyOrder("ROLE_ADMIN", "ROLE_TRAINER");
        assertThat(authentication.getName()).isEqualTo("user-1");
    }

    @Test
    void missingRolesClaimGivesNoRoleAuthorities() {
        Jwt jwt = jwtBuilder().claim("scope", "read write").build();

        AbstractAuthenticationToken authentication = securityConfig.jwtAuthenticationConverter().convert(jwt);

        assertThat(roles(authentication)).isEmpty();
        assertThat(SecurityConfig.rolesAuthoritiesConverter().convert(jwt)).isEmpty();
    }

    private static List<String> roles(AbstractAuthenticationToken authentication) {
        return authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(authority -> authority.startsWith("ROLE_"))
                .toList();
    }

    private static Jwt.Builder jwtBuilder() {
        return Jwt.withTokenValue("token").header("alg", "RS256").subject("user-1");
    }
}
