package com.syskan.lms.enrolment.infrastructure;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@ConditionalOnProperty(name = "lms.enrolment.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class EnrolmentOutboxRelay {
    private final JdbcTemplate jdbc;
    private final KafkaTemplate<String, String> kafka;

    public EnrolmentOutboxRelay(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka) {
        this.jdbc = jdbc;
        this.kafka = kafka;
    }

    @Scheduled(fixedDelayString = "${lms.enrolment.kafka.relay-delay:1000}")
    @Transactional(rollbackFor = Exception.class)
    public int publishPending() throws ExecutionException, InterruptedException, TimeoutException {
        if (Boolean.FALSE.equals(jdbc.queryForObject(
                "SELECT pg_try_advisory_xact_lock(401, 1)", Boolean.class))) {
            return 0;
        }
        List<PendingEvent> events = jdbc.query("""
                SELECT id, event_key, event_type, payload::text AS envelope
                FROM outbox_event
                WHERE published_at IS NULL
                ORDER BY occurred_at, id LIMIT 100
                """, (row, index) -> new PendingEvent(
                        row.getObject("id", UUID.class),
                        row.getString("event_key"),
                        row.getString("event_type"),
                        row.getString("envelope")));
        for (PendingEvent event : events) {
            String topic;
            if ("EnrolmentRequested".equals(event.eventType())) {
                topic = "lms.enrolment.events";
            } else if ("ValidateCourse".equals(event.eventType())) {
                topic = "lms.saga.enrolment.commands";
            } else if ("AssessmentGraded".equals(event.eventType())) {
                topic = "lms.assessment.events";
            } else {
                topic = "lms.enrolment.events";
            }
            kafka.send(topic, event.key(), event.value())
                    .get(10, TimeUnit.SECONDS);
            if ("ValidateCourse".equals(event.eventType())) {
                jdbc.update("""
                        UPDATE saga_state SET status = 'VALIDATING', step = 'VALIDATING',
                                             updated_at = now(), version = version + 1
                        WHERE enrolment_id = ?
                        """, UUID.fromString(event.key()));
            }
            jdbc.update("UPDATE outbox_event SET published_at = now() WHERE id = ?", event.id());
        }
        return events.size();
    }

    private record PendingEvent(UUID id, String key, String eventType, String value) {}
}
