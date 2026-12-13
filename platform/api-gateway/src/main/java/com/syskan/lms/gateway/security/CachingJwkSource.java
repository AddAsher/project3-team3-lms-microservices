package com.syskan.lms.gateway.security;

import java.text.ParseException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Function;

import com.nimbusds.jose.jwk.JWK;
import com.nimbusds.jose.jwk.JWKMatcher;
import com.nimbusds.jose.jwk.JWKSelector;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jwt.SignedJWT;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.reactive.function.client.WebClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;

/**
 * identity-service's public keys (JWKS), cached (HLD §3.4, §4.9).
 * <ul>
 * <li>The key set is kept for {@code cacheTtl} (5 minutes), then fetched again on the next request.</li>
 * <li>A token whose {@code kid} is not in the cached set triggers one early refetch (identity has rotated
 *     its key), but at most once per {@code refetchCooldown}: tokens with made-up kids can't make the
 *     gateway call identity on every request.</li>
 * <li>A failed fetch (identity down, error status, unparsable body, slower than {@code fetchTimeout}) is
 *     an error, not an empty key list, so the caller answers 503 instead of "invalid token". An expired
 *     cache is never used as a fallback.</li>
 * </ul>
 */
public class CachingJwkSource implements Function<SignedJWT, Flux<JWK>> {

    private static final Logger log = LoggerFactory.getLogger(CachingJwkSource.class);

    private final WebClient webClient;
    private final String jwksUri;
    private final Duration cacheTtl;
    private final Duration refetchCooldown;
    private final Duration fetchTimeout;
    private final Clock clock;
    private final AtomicReference<Snapshot> snapshot = new AtomicReference<>();

    public CachingJwkSource(WebClient webClient, String jwksUri, Duration cacheTtl, Duration refetchCooldown,
            Duration fetchTimeout, Clock clock) {
        this.webClient = webClient;
        this.jwksUri = jwksUri;
        this.cacheTtl = cacheTtl;
        this.refetchCooldown = refetchCooldown;
        this.fetchTimeout = fetchTimeout;
        this.clock = clock;
    }

    /** The keys that match the token's header (kid, key type, algorithm); empty if none does. */
    @Override
    public Flux<JWK> apply(SignedJWT jwt) {
        JWKSelector selector = new JWKSelector(JWKMatcher.forJWSHeader(jwt.getHeader()));
        return current().flatMapMany(cached -> {
            List<JWK> keys = selector.select(cached.keys());
            if (!keys.isEmpty() || !mayRefetch(cached)) {
                return Flux.fromIterable(keys);
            }
            log.debug("Unknown key id {}: fetching the JWKS again", jwt.getHeader().getKeyID());
            return fetch().flatMapIterable(fresh -> selector.select(fresh.keys()));
        });
    }

    private Mono<Snapshot> current() {
        Snapshot cached = snapshot.get();
        if (cached != null && clock.instant().isBefore(cached.fetchedAt().plus(cacheTtl))) {
            return Mono.just(cached);
        }
        return fetch();
    }

    private boolean mayRefetch(Snapshot cached) {
        return !clock.instant().isBefore(cached.fetchedAt().plus(refetchCooldown));
    }

    private Mono<Snapshot> fetch() {
        return webClient.get().uri(jwksUri).retrieve().bodyToMono(String.class)
                .timeout(fetchTimeout)
                .map(this::parse)
                .doOnNext(snapshot::set);
    }

    private Snapshot parse(String body) {
        try {
            return new Snapshot(JWKSet.parse(body), clock.instant());
        } catch (ParseException e) {
            throw new IllegalStateException("The JWKS from " + jwksUri + " could not be parsed", e);
        }
    }

    private record Snapshot(JWKSet keys, Instant fetchedAt) {
    }
}
