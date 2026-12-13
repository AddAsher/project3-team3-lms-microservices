package com.syskan.lms.gateway.revocation;

import java.time.Clock;
import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.kafka.listener.CommonErrorHandler;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.FixedBackOff;

/**
 * Token revocation on role or status change (D-17): identity's events become per-user markers in Redis,
 * which {@link TokenRevocationWebFilter} checks on every request with a token.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(RevocationConfig.RevocationProperties.class)
public class RevocationConfig {

    @Bean
    TokensValidAfterStore tokensValidAfterStore(ReactiveStringRedisTemplate redis, RevocationProperties properties) {
        return new TokensValidAfterStore(redis, properties.markerTtl());
    }

    @Bean
    IdentityEventsListener identityEventsListener(TokensValidAfterStore store, RevocationProperties properties) {
        return new IdentityEventsListener(store, properties.markerTtl(), Clock.systemUTC());
    }

    /**
     * No retries and no dead-letter topic: a failed record is logged and skipped. The listener already
     * catches its own errors; this covers anything that fails before it is called.
     */
    @Bean
    CommonErrorHandler kafkaErrorHandler() {
        return new DefaultErrorHandler(new FixedBackOff(0L, 0L));
    }

    /**
     * {@code lms.gateway.revocation.*}.
     *
     * @param topic identity's event topic
     * @param markerTtl how long a marker lives; longer than an access token's lifetime
     */
    @ConfigurationProperties("lms.gateway.revocation")
    public record RevocationProperties(String topic, Duration markerTtl) {
    }
}
