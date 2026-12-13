package com.syskan.lms.notification.config;

import java.util.List;

import io.swagger.v3.oas.models.Components;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import io.swagger.v3.oas.models.security.SecurityRequirement;
import io.swagger.v3.oas.models.security.SecurityScheme;
import io.swagger.v3.oas.models.servers.Server;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * OpenAPI document with a {@code bearerAuth} JWT scheme, so Swagger UI shows an Authorize button.
 *
 * <p>The server URL is relative ({@code /} by default, {@code lms.openapi.server-url}) instead of the host
 * springdoc would fill in from the request. "Try it out" then calls the host the page was loaded from:
 * the gateway (8080) in the aggregated Swagger UI, or the service itself in its own UI (ASSUMPTIONS D-19).
 */
@Configuration
public class OpenApiConfig {

    public static final String BEARER_AUTH = "bearerAuth";

    @Bean
    OpenAPI serviceOpenApi(@Value("${spring.application.name}") String applicationName,
            @Value("${info.app.version:unknown}") String version,
            @Value("${lms.openapi.server-url:/}") String serverUrl) {
        return new OpenAPI()
                .info(new Info().title(applicationName).version(version))
                .servers(List.of(new Server().url(serverUrl)))
                .components(new Components().addSecuritySchemes(BEARER_AUTH, new SecurityScheme()
                        .type(SecurityScheme.Type.HTTP)
                        .scheme("bearer")
                        .bearerFormat("JWT")))
                .addSecurityItem(new SecurityRequirement().addList(BEARER_AUTH));
    }
}
