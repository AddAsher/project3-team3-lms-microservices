package com.syskan.lms.gateway.ratelimit;

import com.syskan.lms.gateway.FailOpenWarning;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cloud.gateway.filter.ratelimit.RedisRateLimiter;
import reactor.core.publisher.Mono;

/**
 * Spring Cloud Gateway's {@link RedisRateLimiter} (a token bucket in Redis), set up for "N requests per
 * minute" (NFR-009). The limiter itself counts per <em>second</em>, so:
 * <ul>
 * <li>each request costs {@value #TOKENS_PER_REQUEST} tokens ({@code requestedTokens});</li>
 * <li>the bucket refills N tokens per second ({@code replenishRate}), i.e. N requests per minute;</li>
 * <li>the bucket holds 60 x N tokens ({@code burstCapacity}), i.e. N requests at once.</li>
 * </ul>
 * For 100/min: replenish 100, burst 6,000, 60 per request. A full bucket allows 100 requests in a row, the
 * 101st is refused, and one more is allowed every 0.6 s after that.
 *
 * <p>Two changes from the plain limiter:
 * <ul>
 * <li>One bucket per caller for every route: the plain limiter adds the route id to the Redis key, which
 *     would give a user 100/min <em>per service</em>. Here the key is {@code bucket} + the caller.</li>
 * <li>When Redis can't be reached the plain limiter lets the request through (fail open); this one also
 *     logs a WARN (at most every 30 s).</li>
 * </ul>
 */
public class PerMinuteRedisRateLimiter extends RedisRateLimiter {

    static final int TOKENS_PER_REQUEST = 60;

    /**
     * Not this class's own name: Spring's limiter logs a stack trace per request under that name (getClass())
     * while Redis is down, and that logger is turned off in application.yml.
     */
    private static final Logger log = LoggerFactory.getLogger(RateLimitConfig.class);

    private final String bucket;
    private final FailOpenWarning failOpen;

    /**
     * @param bucket           names the limit in the Redis key, e.g. {@code user} or {@code auth-ip}
     * @param requestsPerMinute the limit, at least 1
     */
    public PerMinuteRedisRateLimiter(String bucket, int requestsPerMinute) {
        super(requestsPerMinute, (long) requestsPerMinute * TOKENS_PER_REQUEST, TOKENS_PER_REQUEST);
        if (requestsPerMinute < 1) {
            throw new IllegalArgumentException("Rate limit for " + bucket + " must be at least 1 per minute");
        }
        this.bucket = bucket;
        this.failOpen = new FailOpenWarning(log, bucket + " rate limit");
    }

    @Override
    public Mono<Response> isAllowed(String routeId, String id) {
        return super.isAllowed(bucket, id).doOnNext(response -> {
            // The plain limiter answers "allowed, -1 tokens left" when the Redis call failed.
            if ("-1".equals(response.getHeaders().get(getRemainingHeader()))) {
                failOpen.skipped("request allowed without counting");
            }
        });
    }
}
