package com.syskan.lms.content.infrastructure.messaging;

import com.syskan.lms.content.domain.ContentEvents;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Publishes the outbox to lms.content.events (HLD §3.4), the second half of the transactional
 * outbox: {@code OutboxWriter} stores each event with the change that caused it, and this relay
 * sends it afterwards.
 *
 * <ul>
 *   <li>A row is marked published only after Kafka confirms it, so no event is lost. If the
 *       service stops between the two, the event is sent again; consumers skip it by eventId.</li>
 *   <li>Rows go out oldest first. A failed send stops the run; the rows already confirmed stay
 *       published and the rest are retried on the next run.</li>
 *   <li>A Postgres advisory lock lets only one replica relay at a time, keeping the order.</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(name = "lms.content.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class ContentOutboxRelay {

    /** Advisory lock key for the content outbox relay (any number unique within content_db). */
    static final int LOCK_CLASS = 303;

    private static final Logger log = LoggerFactory.getLogger(ContentOutboxRelay.class);

    private final JdbcTemplate jdbc;
    private final KafkaTemplate<String, String> kafka;
    private final int batchSize;

    public ContentOutboxRelay(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka,
            @Value("${lms.content.kafka.relay-batch-size:50}") int batchSize) {
        this.jdbc = jdbc;
        this.kafka = kafka;
        this.batchSize = batchSize;
    }

    /** @return how many events were published in this run */
    @Scheduled(fixedDelayString = "${lms.content.kafka.relay-delay:1000}")
    @Transactional
    public int publishPending() {
        if (!Boolean.TRUE.equals(jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(?, 1)", Boolean.class,
                LOCK_CLASS))) {
            return 0;
        }
        List<PendingEvent> events = jdbc.query("""
                SELECT id, event_key, payload::text AS payload FROM outbox
                WHERE published_at IS NULL ORDER BY occurred_at, id LIMIT ?""",
                (row, index) -> new PendingEvent(row.getObject("id", UUID.class), row.getString("event_key"),
                        row.getString("payload")),
                batchSize);
        int published = 0;
        for (PendingEvent event : events) {
            if (!send(event)) {
                break;
            }
            jdbc.update("UPDATE outbox SET published_at = now() WHERE id = ?", event.id());
            published++;
        }
        return published;
    }

    private boolean send(PendingEvent event) {
        try {
            kafka.send(ContentEvents.TOPIC, event.key(), event.value()).get(10, TimeUnit.SECONDS);
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (ExecutionException | TimeoutException e) {
            log.warn("Could not publish outbox event {}; will retry on the next run", event.id(), e);
            return false;
        }
    }

    private record PendingEvent(UUID id, String key, String value) {
    }
}
