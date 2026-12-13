package com.syskan.lms.gateway.ratelimit;

import java.security.Principal;
import java.util.List;

import io.lettuce.core.ClientOptions;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.data.redis.autoconfigure.LettuceClientOptionsBuilderCustomizer;
import org.springframework.cloud.gateway.filter.ratelimit.KeyResolver;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Primary;

/**
 * The two rate limits of NFR-009, used by Spring Cloud Gateway's {@code RequestRateLimiter} filter
 * (see {@code default-filters} and the {@code identity-auth} route in config):
 * <ul>
 * <li>{@code userRateLimiter} + {@code userKeyResolver}: every authenticated request, per user ({@code sub}),
 *     {@code LMS_RATE_LIMIT_USER_PER_MINUTE} (default 100). Requests without a user (public paths) are
 *     not counted here;</li>
 * <li>{@code authIpRateLimiter} + {@code clientIpKeyResolver}: {@code /api/v1/auth/**}, per client IP,
 *     {@code LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE} (default 20).</li>
 * </ul>
 * Over the limit: 429 {@code RATE_LIMITED} with {@code Retry-After} (see {@code GatewayErrorHandler}).
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(RateLimitConfig.RateLimitProperties.class)
public class RateLimitConfig {

    @Bean
    @Primary
    PerMinuteRedisRateLimiter userRateLimiter(RateLimitProperties properties) {
        return new PerMinuteRedisRateLimiter("user", properties.userPerMinute());
    }

    @Bean
    PerMinuteRedisRateLimiter authIpRateLimiter(RateLimitProperties properties) {
        return new PerMinuteRedisRateLimiter("auth-ip", properties.authIpPerMinute());
    }

    /** The token's {@code sub}; empty without a token, and an empty key is not counted (deny-empty-key: false). */
    @Bean
    @Primary
    KeyResolver userKeyResolver() {
        return exchange -> exchange.getPrincipal().map(Principal::getName);
    }

    @Bean
    KeyResolver clientIpKeyResolver(RateLimitProperties properties) {
        return new ClientIpKeyResolver(properties.trustedProxies());
    }

    /**
     * Fail fast while Redis is down: Lettuce's default queues commands until the connection is back, which
     * would make every request wait for the command timeout. Rejected commands fail at once, and the rate
     * limiter and revocation check then let the request through (fail open, D-17).
     */
    @Bean
    LettuceClientOptionsBuilderCustomizer rejectCommandsWhileRedisIsDown() {
        return options -> options.disconnectedBehavior(ClientOptions.DisconnectedBehavior.REJECT_COMMANDS);
    }

    /**
     * {@code lms.gateway.rate-limit} in config-repo/api-gateway.yml (env overrides in brackets).
     *
     * @param userPerMinute    requests per minute per authenticated user ({@code LMS_RATE_LIMIT_USER_PER_MINUTE})
     * @param authIpPerMinute  requests per minute per client IP on /api/v1/auth/**
     *                         ({@code LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE})
     * @param trustedProxies   addresses or IPv4 CIDR ranges whose X-Forwarded-For is believed
     *                         ({@code LMS_TRUSTED_PROXIES}, comma-separated; the edge network in HA mode, D-18)
     */
    @ConfigurationProperties("lms.gateway.rate-limit")
    public record RateLimitProperties(int userPerMinute, int authIpPerMinute, List<String> trustedProxies) {

        public RateLimitProperties {
            trustedProxies = trustedProxies == null ? List.of()
                    : trustedProxies.stream().map(String::trim).filter(proxy -> !proxy.isEmpty()).toList();
        }
    }
}
