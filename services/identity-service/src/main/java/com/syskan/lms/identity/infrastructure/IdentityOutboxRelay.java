package com.syskan.lms.identity.infrastructure;

import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.regex.Pattern;

import com.syskan.lms.identity.application.IdentityEvents;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * Publishes unsent {@code outbox_event} rows to {@code lms.identity.events}, oldest first, and marks
 * them sent (HLD §3.4). Same approach as course-service's {@code CourseOutboxRelay}, copied (D-08):
 * <ul>
 *   <li>a Postgres advisory lock lets only one replica publish at a time;</li>
 *   <li>each send waits for the broker's ack before the row is marked, so a crash can repeat an event
 *       but never lose one (at-least-once: consumers dedupe on {@code eventId});</li>
 *   <li>a failed send throws, the transaction rolls back and the next run tries again.</li>
 * </ul>
 * Each record carries a W3C {@code traceparent} header with the trace id of the request that caused the
 * event, so a consumer's trace joins it. Off when {@code lms.identity.kafka.enabled=false} (tests).
 */
@Component
@ConditionalOnProperty(name = "lms.identity.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class IdentityOutboxRelay {

    public static final String TRACEPARENT = "traceparent";
    static final int BATCH_SIZE = 100;
    /** Advisory lock key (class, object): identity-service's outbox relay. */
    private static final int LOCK_CLASS = 101;
    private static final int LOCK_OBJECT = 1;
    private static final Pattern TRACE_ID = Pattern.compile("[0-9a-f]{32}");
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate jdbc;
    private final KafkaTemplate<String, String> kafka;

    public IdentityOutboxRelay(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka) {
        this.jdbc = jdbc;
        this.kafka = kafka;
    }

    /** @return how many events were published */
    @Scheduled(fixedDelayString = "${lms.identity.kafka.relay-delay:1000}")
    @Transactional(rollbackFor = Exception.class)
    public int publishPending() throws ExecutionException, InterruptedException, TimeoutException {
        if (Boolean.FALSE.equals(jdbc.queryForObject("SELECT pg_try_advisory_xact_lock(?, ?)", Boolean.class,
                LOCK_CLASS, LOCK_OBJECT))) {
            return 0;
        }
        List<PendingEvent> events = jdbc.query("""
                SELECT id, event_key, payload::text AS envelope, payload->>'traceId' AS trace_id FROM outbox_event
                WHERE published_at IS NULL ORDER BY occurred_at, id LIMIT ?
                """, (row, index) -> new PendingEvent(row.getObject("id", UUID.class), row.getString("event_key"),
                row.getString("envelope"), row.getString("trace_id")), BATCH_SIZE);
        for (PendingEvent event : events) {
            ProducerRecord<String, String> record = new ProducerRecord<>(IdentityEvents.TOPIC, event.key(),
                    event.envelope());
            String traceparent = traceparent(event.traceId());
            if (traceparent != null) {
                record.headers().add(TRACEPARENT, traceparent.getBytes(StandardCharsets.US_ASCII));
            }
            kafka.send(record).get(10, TimeUnit.SECONDS);
            jdbc.update("""
                    UPDATE outbox_event SET published_at = now(), updated_at = now(), version = version + 1
                    WHERE id = ?""", event.id());
        }
        return events.size();
    }

    /**
     * {@code 00-<trace id>-<new span id>-01}, or null when the event has no valid W3C trace id
     * (e.g. it was written outside a request).
     */
    static String traceparent(String traceId) {
        if (traceId == null || !TRACE_ID.matcher(traceId).matches()) {
            return null;
        }
        byte[] spanId = new byte[8];
        RANDOM.nextBytes(spanId);
        return "00-" + traceId + "-" + HexFormat.of().formatHex(spanId) + "-01";
    }

    private record PendingEvent(UUID id, String key, String envelope, String traceId) {
    }
}
