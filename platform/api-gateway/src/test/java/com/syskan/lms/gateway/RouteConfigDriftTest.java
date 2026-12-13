package com.syskan.lms.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;

import org.junit.jupiter.api.Test;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.EnumerablePropertySource;
import org.springframework.core.env.PropertySource;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;

/**
 * The routes, CORS, timeouts, RBAC rules, JWKS cache, rate limits and the Swagger UI list live in two places:
 * config-repo/api-gateway.yml (what runs in the stack) and the gateway's own application.yml (what runs
 * without config-server, and in these tests). This test fails if they drift apart, so a route or rule
 * added in one place is never missing from the other.
 */
class RouteConfigDriftTest {

    private static final String[] PREFIXES = {"spring.cloud.gateway.", "lms.gateway.", "springdoc."};

    /** The six services in the aggregated Swagger UI (P3-API-001), in dropdown order. */
    private static final List<String> SERVICES = List.of("identity-service", "course-service", "content-service",
            "enrolment-assessment-service", "review-service", "notification-reporting-service");

    @Test
    void configRepoAndLocalDefaultsDefineTheSameGatewaySettings() throws IOException {
        Map<String, String> configRepo = gatewaySettings(
                new FileSystemResource(Path.of("..", "..", "config-repo", "api-gateway.yml")));
        Map<String, String> local = gatewaySettings(new ClassPathResource("application.yml"));

        assertThat(configRepo).isNotEmpty()
                .containsKey("spring.cloud.gateway.server.webflux.routes[0].id")
                .containsKey("lms.gateway.rbac.rules[0].path");
        assertThat(configRepo).isEqualTo(local);
    }

    @Test
    void theSwaggerDropdownListsEveryServiceAndEachHasAnApiDocsRoute() throws IOException {
        Map<String, String> settings = gatewaySettings(
                new FileSystemResource(Path.of("..", "..", "config-repo", "api-gateway.yml")));

        List<String> names = new ArrayList<>();
        for (int i = 0; settings.containsKey("springdoc.swagger-ui.urls[" + i + "].name"); i++) {
            String name = settings.get("springdoc.swagger-ui.urls[" + i + "].name");
            names.add(name);
            assertThat(settings.get("springdoc.swagger-ui.urls[" + i + "].url")).isEqualTo("/v3/api-docs/" + name);
            int route = routeIndex(settings, "api-docs-" + name);
            assertThat(route).as("route api-docs-%s", name).isNotNegative();
            String prefix = "spring.cloud.gateway.server.webflux.routes[" + route + "].";
            assertThat(settings.get(prefix + "predicates[0]")).isEqualTo("Path=/v3/api-docs/" + name);
            assertThat(settings.get(prefix + "filters[0]")).isEqualTo("SetPath=/v3/api-docs");
            assertThat(settings.get(prefix + "enabled")).isEqualTo("${lms.gateway.api-docs.enabled:true}");
        }
        assertThat(names).containsExactlyElementsOf(SERVICES);
        // The gateway has no API of its own: it must not publish /v3/api-docs itself.
        assertThat(settings.get("springdoc.enable-default-api-docs")).isEqualTo("false");
    }

    @Test
    void prodTurnsTheSwaggerUiAndTheApiDocsRoutesOff() throws IOException {
        Map<String, String> prod = gatewaySettings(
                new FileSystemResource(Path.of("..", "..", "config-repo", "api-gateway-prod.yml")));

        assertThat(prod).containsEntry("lms.gateway.api-docs.enabled", "false")
                .containsEntry("springdoc.api-docs.enabled", "false")
                .containsEntry("springdoc.swagger-ui.enabled", "false");
    }

    private static int routeIndex(Map<String, String> settings, String id) {
        for (int i = 0; settings.containsKey("spring.cloud.gateway.server.webflux.routes[" + i + "].id"); i++) {
            if (id.equals(settings.get("spring.cloud.gateway.server.webflux.routes[" + i + "].id"))) {
                return i;
            }
        }
        return -1;
    }

    private static Map<String, String> gatewaySettings(Resource yaml) throws IOException {
        Map<String, String> settings = new TreeMap<>();
        for (PropertySource<?> source : new YamlPropertySourceLoader().load(yaml.getFilename(), yaml)) {
            EnumerablePropertySource<?> enumerable = (EnumerablePropertySource<?>) source;
            for (String name : enumerable.getPropertyNames()) {
                for (String prefix : PREFIXES) {
                    if (name.startsWith(prefix)) {
                        settings.put(name, String.valueOf(enumerable.getProperty(name)));
                    }
                }
            }
        }
        return settings;
    }
}
