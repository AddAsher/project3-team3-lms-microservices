package com.syskan.lms.review.infrastructure;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name = "lms.review.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class ReviewMessaging {
    private static final Logger log = LoggerFactory.getLogger(ReviewMessaging.class);
    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final KafkaTemplate<String, String> kafka;

    public ReviewMessaging(JdbcTemplate jdbc, JsonMapper json, KafkaTemplate<String, String> kafka) {
        this.jdbc = jdbc;
        this.json = json;
        this.kafka = kafka;
    }

    @KafkaListener(topics = "lms.enrolment.events")
    public void onEnrolmentEvent(String message) {
        JsonNode event = json.readTree(message);
        if (!"EnrolmentCompleted".equals(event.path("eventType").asString())) {
            return;
        }
        if (event.path("schemaVersion").asInt() != 1) {
            throw new IllegalArgumentException("Unsupported EnrolmentCompleted schema version");
        }
        JsonNode payload = event.path("payload");
        jdbc.update("""
                INSERT INTO eligibility_projection (enrolment_id, learner_id, course_id, completed_at)
                VALUES (?, ?, ?, ?) ON CONFLICT (enrolment_id) DO NOTHING
                """, uuid(payload, "enrolmentId"), uuid(payload, "learnerId"), uuid(payload, "courseId"),
                Timestamp.from(Instant.parse(event.path("occurredAt").asString())));
    }

    private static UUID uuid(JsonNode payload, String field) {
        return UUID.fromString(payload.path(field).asString());
    }

    @Scheduled(fixedDelayString = "${lms.review.kafka.relay-delay:1000}")
    @Transactional
    public void publishPending() {
        var events = jdbc.query("""
                SELECT id, course_id, body::text AS body FROM review_outbox
                ORDER BY created_at, id LIMIT 20 FOR UPDATE SKIP LOCKED
                """, (row, index) -> new PendingEvent(row.getObject("id", UUID.class),
                        row.getString("course_id"), row.getString("body")));
        for (PendingEvent event : events) {
            try {
                kafka.send("lms.review.events", event.courseId(), event.body()).get(10, TimeUnit.SECONDS);
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return;
            } catch (ExecutionException | TimeoutException ex) {
                log.warn("Review event {} will be retried", event.id(), ex);
                return;
            }
            jdbc.update("DELETE FROM review_outbox WHERE id = ?", event.id());
        }
    }

    private record PendingEvent(UUID id, String courseId, String body) {}
}
