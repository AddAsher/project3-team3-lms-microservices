package com.syskan.lms.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.nio.file.Path;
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
 * The routes, CORS and timeouts live in two places: config-repo/api-gateway.yml (what runs in the
 * stack) and the gateway's own application.yml (what runs without config-server, and in these tests).
 * This test fails if they drift apart, so a route added in one place is never missing from the other.
 */
class RouteConfigDriftTest {

    private static final String PREFIX = "spring.cloud.gateway.";

    @Test
    void configRepoAndLocalDefaultsDefineTheSameGatewaySettings() throws IOException {
        Map<String, String> configRepo = gatewaySettings(
                new FileSystemResource(Path.of("..", "..", "config-repo", "api-gateway.yml")));
        Map<String, String> local = gatewaySettings(new ClassPathResource("application.yml"));

        assertThat(configRepo).isNotEmpty().containsKey(PREFIX + "server.webflux.routes[0].id");
        assertThat(configRepo).isEqualTo(local);
    }

    private static Map<String, String> gatewaySettings(Resource yaml) throws IOException {
        Map<String, String> settings = new TreeMap<>();
        for (PropertySource<?> source : new YamlPropertySourceLoader().load(yaml.getFilename(), yaml)) {
            EnumerablePropertySource<?> enumerable = (EnumerablePropertySource<?>) source;
            for (String name : enumerable.getPropertyNames()) {
                if (name.startsWith(PREFIX)) {
                    settings.put(name, String.valueOf(enumerable.getProperty(name)));
                }
            }
        }
        return settings;
    }
}
