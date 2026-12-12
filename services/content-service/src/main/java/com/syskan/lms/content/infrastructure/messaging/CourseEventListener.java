package com.syskan.lms.content.infrastructure.messaging;

import com.syskan.lms.content.application.CourseChange;
import com.syskan.lms.content.application.CourseSyncService;
import com.syskan.lms.content.domain.CourseStatus;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Consumes lms.course.events (contracts/events/lms.course.events/) and updates the local course
 * copy through {@link CourseSyncService}.
 *
 * <ul>
 *   <li>CoursePublished and CourseArchived are applied. Other event types are ignored, so
 *       course-service can add new ones without breaking this consumer.</li>
 *   <li>An event that doesn't match its schema throws {@link IllegalArgumentException} and goes
 *       to lms.course.events.DLT (see {@link ContentKafkaConfig}).</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(name = "lms.content.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class CourseEventListener {

    public static final String TOPIC = "lms.course.events";

    private static final Logger log = LoggerFactory.getLogger(CourseEventListener.class);

    /** Event types this consumer applies, and the course status each one must carry. */
    private static final Map<String, CourseStatus> HANDLED = Map.of(
            "CoursePublished", CourseStatus.PUBLISHED,
            "CourseArchived", CourseStatus.ARCHIVED);

    private final CourseSyncService sync;
    private final JsonMapper json;

    public CourseEventListener(CourseSyncService sync, JsonMapper json) {
        this.sync = sync;
        this.json = json;
    }

    @KafkaListener(topics = TOPIC)
    public void handle(ConsumerRecord<String, String> record) {
        parse(record.key(), record.value()).ifPresent(sync::apply);
    }

    /**
     * Checks the event against its schema.
     *
     * @return the change, or empty for an event type this consumer doesn't handle
     * @throws IllegalArgumentException if the event is malformed
     */
    Optional<CourseChange> parse(String key, String value) {
        JsonNode event = readTree(value);
        String eventType = text(event, "eventType");
        CourseStatus expected = HANDLED.get(eventType);
        if (expected == null) {
            log.debug("Ignoring {} on {}", eventType, TOPIC);
            return Optional.empty();
        }
        JsonNode version = event.get("schemaVersion");
        if (version == null || !version.isInt() || version.intValue() != 1) {
            throw new IllegalArgumentException(eventType + ": unsupported schemaVersion " + version);
        }
        JsonNode payload = event.get("payload");
        if (payload == null || !payload.isObject()) {
            throw new IllegalArgumentException(eventType + ": payload is missing");
        }
        UUID courseId = uuid(payload, "courseId");
        if (!courseId.toString().equals(key)) {
            throw new IllegalArgumentException(eventType + ": record key " + key + " is not the courseId " + courseId);
        }
        String status = text(payload, "status");
        if (!expected.name().equals(status)) {
            throw new IllegalArgumentException(eventType + ": status must be " + expected + ", was " + status);
        }
        return Optional.of(new CourseChange(uuid(event, "eventId"), eventType, instant(event, "occurredAt"),
                courseId, uuid(payload, "trainerId"), expected));
    }

    private JsonNode readTree(String value) {
        try {
            JsonNode node = json.readTree(value == null ? "" : value);
            if (!node.isObject()) {
                throw new IllegalArgumentException("event is not a JSON object");
            }
            return node;
        } catch (JacksonException e) {
            throw new IllegalArgumentException("event is not valid JSON", e);
        }
    }

    private static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || !value.isString()) {
            throw new IllegalArgumentException(field + " is missing or not a string");
        }
        return value.stringValue();
    }

    private static UUID uuid(JsonNode node, String field) {
        try {
            return UUID.fromString(text(node, field));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(field + " is not a UUID", e);
        }
    }

    private static Instant instant(JsonNode node, String field) {
        try {
            return Instant.parse(text(node, field));
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException(field + " is not an ISO-8601 instant", e);
        }
    }
}
