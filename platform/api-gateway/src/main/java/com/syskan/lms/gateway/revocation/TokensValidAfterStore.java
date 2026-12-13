package com.syskan.lms.gateway.revocation;

import java.time.Duration;
import java.util.List;

import org.springframework.data.redis.core.ReactiveStringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import reactor.core.publisher.Mono;

/**
 * Per-user revocation markers in Redis: {@code lms:tokens-valid-after:{userId}} = epoch seconds. A token of
 * that user whose {@code iat} is earlier than the marker is revoked. Each marker lives for
 * {@code markerTtl} (20 minutes, longer than an access token's 15), after which every token it could
 * revoke has expired anyway.
 */
public class TokensValidAfterStore {

    static final String KEY_PREFIX = "lms:tokens-valid-after:";

    /**
     * Keeps the later of the stored and the new marker, in one step, so duplicate or out-of-order events
     * can never move a marker back. Returns the marker now stored.
     */
    private static final RedisScript<Long> KEEP_LATER = RedisScript.of("""
            local current = tonumber(redis.call('GET', KEYS[1]))
            local incoming = tonumber(ARGV[1])
            if current ~= nil and current >= incoming then
              return current
            end
            redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
            return incoming
            """, Long.class);

    private final ReactiveStringRedisTemplate redis;
    private final Duration markerTtl;

    public TokensValidAfterStore(ReactiveStringRedisTemplate redis, Duration markerTtl) {
        this.redis = redis;
        this.markerTtl = markerTtl;
    }

    /** Stores the marker unless a later one is already there; emits the marker now stored. */
    public Mono<Long> raise(String userId, long validAfterEpochSecond) {
        return redis.execute(KEEP_LATER, List.of(key(userId)),
                List.of(Long.toString(validAfterEpochSecond), Long.toString(markerTtl.toSeconds()))).next();
    }

    /** The user's marker in epoch seconds, or empty if there is none. */
    public Mono<Long> validAfter(String userId) {
        return redis.opsForValue().get(key(userId)).map(Long::parseLong);
    }

    static String key(String userId) {
        return KEY_PREFIX + userId;
    }
}
