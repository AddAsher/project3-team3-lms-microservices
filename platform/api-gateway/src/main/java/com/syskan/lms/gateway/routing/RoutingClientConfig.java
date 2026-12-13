package com.syskan.lms.gateway.routing;

import org.springframework.cloud.gateway.config.HttpClientCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * The HTTP client the gateway uses to call the services: new connections take the replicas in turn
 * ({@link ReplicaRotatingResolverGroup}). Timeouts and the connection pool are in config
 * ({@code spring.cloud.gateway.server.webflux.httpclient}); retries are the {@code Retry} default filter.
 */
@Configuration(proxyBeanMethods = false)
public class RoutingClientConfig {

    @Bean
    HttpClientCustomizer replicaRotatingResolver() {
        ReplicaRotatingResolverGroup resolver = new ReplicaRotatingResolverGroup();
        return httpClient -> httpClient.resolver(resolver);
    }
}
