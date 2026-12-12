package com.syskan.lms.notification.security;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.mock.env.MockEnvironment;

/** Unit test: {@code lms.security.public-paths} adds to the built-in public paths, and is empty by default. */
class SecurityPublicPathsTest {

    @Test
    void propertyNotSetGivesOnlyTheBuiltInPublicPaths() {
        assertThat(SecurityConfig.publicPaths(new MockEnvironment()))
                .containsExactly(SecurityConfig.PUBLIC_PATHS);
    }

    @Test
    void emptyPropertyGivesOnlyTheBuiltInPublicPaths() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty(SecurityConfig.PUBLIC_PATHS_PROPERTY, "");

        assertThat(SecurityConfig.publicPaths(environment)).containsExactly(SecurityConfig.PUBLIC_PATHS);
    }

    @Test
    void yamlListIsAddedAfterTheBuiltInPublicPaths() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty(SecurityConfig.PUBLIC_PATHS_PROPERTY + "[0]", "/api/v1/auth/**")
                .withProperty(SecurityConfig.PUBLIC_PATHS_PROPERTY + "[1]", "/.well-known/jwks.json");

        assertThat(SecurityConfig.publicPaths(environment))
                .startsWith(SecurityConfig.PUBLIC_PATHS)
                .endsWith("/api/v1/auth/**", "/.well-known/jwks.json")
                .hasSize(SecurityConfig.PUBLIC_PATHS.length + 2);
    }

    @Test
    void commaSeparatedValueIsTrimmedAndBlankEntriesAreIgnored() {
        MockEnvironment environment = new MockEnvironment()
                .withProperty(SecurityConfig.PUBLIC_PATHS_PROPERTY, " /public/a , ,/public/b ");

        assertThat(SecurityConfig.publicPaths(environment))
                .endsWith("/public/a", "/public/b")
                .hasSize(SecurityConfig.PUBLIC_PATHS.length + 2);
    }
}
