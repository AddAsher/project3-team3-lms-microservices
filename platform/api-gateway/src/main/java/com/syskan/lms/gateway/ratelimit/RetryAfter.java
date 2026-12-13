package com.syskan.lms.gateway.ratelimit;

import org.springframework.http.HttpHeaders;

/**
 * {@code Retry-After} for a refused request: whole seconds until the bucket holds enough tokens for one
 * more request, at least 1. Worked out from the {@code X-RateLimit-*} headers the limiter adds
 * (tokens left, tokens per request, tokens added per second).
 */
public final class RetryAfter {

    static final String REMAINING = "X-RateLimit-Remaining";
    static final String REPLENISH_RATE = "X-RateLimit-Replenish-Rate";
    static final String REQUESTED_TOKENS = "X-RateLimit-Requested-Tokens";

    private RetryAfter() {
    }

    public static long seconds(HttpHeaders limiterHeaders) {
        long remaining = Math.max(0, number(limiterHeaders, REMAINING, 0));
        long requested = Math.max(1, number(limiterHeaders, REQUESTED_TOKENS, 1));
        long perSecond = Math.max(1, number(limiterHeaders, REPLENISH_RATE, 1));
        long missing = Math.max(0, requested - remaining);
        return Math.max(1, (missing + perSecond - 1) / perSecond);
    }

    private static long number(HttpHeaders headers, String name, long fallback) {
        String value = headers == null ? null : headers.getFirst(name);
        try {
            return value == null ? fallback : Long.parseLong(value.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }
}
