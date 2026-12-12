package com.syskan.lms.identity.infrastructure;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Transactional outbox (HLD §3.4), the same pattern as course-service's {@code OutboxWriter} (copied,
 * not shared: D-08). Writes the event row in the caller's transaction, so the event exists if and only
 * if the business change commits. {@link IdentityOutboxRelay} publishes unpublished rows to Kafka.
 *
 * <p>The row's {@code payload} holds the full envelope (HLD §4.7): eventId, eventType, schemaVersion,
 * occurredAt, traceId and payload, so the relay can send it unchanged.
 */
@Component
public class OutboxWriter {

    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public OutboxWriter(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    /**
     * Appends an event. Must run inside an existing transaction.
     *
     * @param key the Kafka record key (userId for lms.identity.events)
     * @return the new event id
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID append(String aggregateType, UUID aggregateId, String eventType, int schemaVersion, String key,
            Object payload) {
        UUID eventId = UUID.randomUUID();
        Instant occurredAt = Instant.now();
        Map<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("eventId", eventId);
        envelope.put("eventType", eventType);
        envelope.put("schemaVersion", schemaVersion);
        envelope.put("occurredAt", occurredAt);
        envelope.put("traceId", MDC.get("traceId"));
        envelope.put("payload", payload);

        jdbc.update("""
                INSERT INTO outbox_event (id, aggregate_type, aggregate_id, event_type, event_key, payload, occurred_at)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?)""",
                eventId, aggregateType, aggregateId, eventType, key, json.writeValueAsString(envelope),
                Timestamp.from(occurredAt));
        return eventId;
    }
}
