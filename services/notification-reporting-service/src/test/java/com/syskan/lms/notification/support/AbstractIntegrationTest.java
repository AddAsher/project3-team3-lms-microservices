package com.syskan.lms.notification.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.LinkedHashMap;
import java.util.List;

import com.syskan.lms.notification.security.SecurityConfig;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultMatcher;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import tools.jackson.databind.json.JsonMapper;

/**
 * Base class for integration tests: full Spring context, "test" profile, real Postgres
 * (Testcontainers) and MockMvc. The config-server client is switched off here: it has to be set
 * before config files load, so application-test.yml alone is too late. All subclasses share one
 * Spring context, so keep the annotations here and avoid {@code @MockitoBean} in subclasses unless you need it.
 */
@SpringBootTest(properties = "spring.cloud.config.enabled=false")
@AutoConfigureMockMvc
@AutoConfigureMetrics
@AutoConfigureTracing
@ActiveProfiles("test")
@Import(PostgresTestcontainer.class)
public abstract class AbstractIntegrationTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    protected MockMvc mockMvc;

    /** A fake, already-validated JWT with a {@code roles} claim, mapped the same way as production. */
    protected static RequestPostProcessor jwtWithRoles(String... roles) {
        return jwt()
                .jwt(token -> token.claim(SecurityConfig.ROLES_CLAIM, List.of(roles)))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    /** Asserts an {@code ErrorResponse} body: status, code, path, and every field in the agreed order. */
    protected static ResultMatcher errorResponse(int expectedStatus, String expectedCode, String expectedPath) {
        return allOf(
                status().is(expectedStatus),
                content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON),
                jsonPath("$.status").value(expectedStatus),
                jsonPath("$.code").value(expectedCode),
                jsonPath("$.path").value(expectedPath),
                jsonPath("$.traceId").hasJsonPath(),
                result -> assertThat(JSON.readValue(result.getResponse().getContentAsString(), LinkedHashMap.class)
                        .keySet())
                        .containsExactly("timestamp", "status", "code", "message", "path", "traceId", "fieldErrors"));
    }

    private static ResultMatcher allOf(ResultMatcher... matchers) {
        return result -> {
            for (ResultMatcher matcher : matchers) {
                matcher.match(result);
            }
        };
    }
}
