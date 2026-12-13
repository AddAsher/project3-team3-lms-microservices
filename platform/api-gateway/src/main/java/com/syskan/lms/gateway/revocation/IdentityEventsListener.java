package com.syskan.lms.gateway.revocation;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.kafka.annotation.KafkaListener;

/**
 * Listens to {@code lms.identity.events} (consumer group {@code api-gateway}) and turns
 * {@code UserRolesChanged} and {@code UserStatusChanged} into a revocation marker: the user's tokens
 * issued before the change stop working at the gateway (D-17).
 * <p>
 * It never throws, so nothing is retried and there is no dead-letter topic: a broken message is logged
 * and skipped, and so is a marker that can't be stored because Redis is down (the user's older tokens
 * then keep working until they expire, at most 15 minutes). Duplicates and out-of-order events are
 * harmless, as the store keeps the later marker. Events older than the marker lifetime are skipped: every
 * token they could revoke has expired.
 */
public class IdentityEventsListener {

    static final String GROUP_ID = "api-gateway";

    private static final Logger log = LoggerFactory.getLogger(IdentityEventsListener.class);
    private static final Duration REDIS_WAIT = Duration.ofSeconds(2);

    private final TokensValidAfterStore store;
    private final Duration markerTtl;
    private final Clock clock;

    public IdentityEventsListener(TokensValidAfterStore store, Duration markerTtl, Clock clock) {
        this.store = store;
        this.markerTtl = markerTtl;
        this.clock = clock;
    }

    @KafkaListener(topics = "${lms.gateway.revocation.topic}", groupId = GROUP_ID)
    public void onEvent(ConsumerRecord<String, String> record) {
        Optional<RevocationEvent> parsed;
        try {
            parsed = RevocationEvent.parse(record.value());
        } catch (IllegalArgumentException e) {
            log.warn("Skipped a broken message on {} (partition {}, offset {}): {}", record.topic(),
                    record.partition(), record.offset(), e.getMessage());
            return;
        }
        if (parsed.isEmpty()) {
            return;
        }
        RevocationEvent event = parsed.get();
        if (event.occurredAt().isBefore(clock.instant().minus(markerTtl))) {
            log.debug("Skipped an old event for user {} from {}", event.userId(), event.occurredAt());
            return;
        }
        try {
            Long stored = store.raise(event.userId(), event.occurredAt().getEpochSecond()).block(REDIS_WAIT);
            log.info("Tokens of user {} issued before {} are revoked", event.userId(),
                    Instant.ofEpochSecond(stored));
        } catch (RuntimeException e) {
            log.warn("Redis unavailable: could not revoke the older tokens of user {} (they stay valid until "
                    + "they expire): {}", event.userId(), e.toString());
        }
    }
}
