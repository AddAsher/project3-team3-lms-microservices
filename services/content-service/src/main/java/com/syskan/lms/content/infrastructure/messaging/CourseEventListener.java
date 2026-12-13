package com.syskan.lms.content.infrastructure.messaging;

import com.syskan.lms.content.application.CourseChange;
import com.syskan.lms.content.application.CourseSyncService;
import com.syskan.lms.content.domain.CourseStatus;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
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
        EventEnvelope event = EventEnvelope.read(json, value);
        String eventType = event.eventType();
        CourseStatus expected = HANDLED.get(eventType);
        if (expected == null) {
            log.debug("Ignoring {} on {}", eventType, TOPIC);
            return Optional.empty();
        }
        JsonNode payload = event.payloadV1();
        UUID courseId = EventEnvelope.uuid(payload, "courseId");
        if (!courseId.toString().equals(key)) {
            throw new IllegalArgumentException(eventType + ": record key " + key + " is not the courseId " + courseId);
        }
        String status = EventEnvelope.text(payload, "status");
        if (!expected.name().equals(status)) {
            throw new IllegalArgumentException(eventType + ": status must be " + expected + ", was " + status);
        }
        return Optional.of(new CourseChange(event.eventId(), eventType, event.occurredAt(), courseId,
                EventEnvelope.uuid(payload, "trainerId"), expected));
    }
}
