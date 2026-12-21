package com.syskan.lms.enrolment.infrastructure;

import com.syskan.lms.enrolment.application.EnrolmentService;
import java.time.Instant;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name = "lms.enrolment.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class EnrolmentDomainEventListener {
    private final EnrolmentService enrolments;
    private final ProcessedEventStore processedEvents;
    private final JsonMapper json;

    public EnrolmentDomainEventListener(EnrolmentService enrolments, ProcessedEventStore processedEvents,
            JsonMapper json) {
        this.enrolments = enrolments;
        this.processedEvents = processedEvents;
        this.json = json;
    }

    @KafkaListener(topics = {"lms.course.events", "lms.content.events"}, groupId = "enrolment-projections")
    @Transactional
    public void handle(String message) {
        JsonNode envelope = json.readTree(message);
        if (!envelope.path("schemaVersion").isIntegralNumber()
                || envelope.path("schemaVersion").asInt() != 1) {
            throw new IllegalArgumentException("Unsupported enrolment domain event version");
        }
        UUID eventId = UUID.fromString(envelope.path("eventId").asText(""));
        String eventType = envelope.path("eventType").asText("");
        if (!"CourseArchived".equals(eventType)
                && !"LessonCompleted".equals(eventType)
                && !"CourseCompleted".equals(eventType)) {
            return;
        }
        JsonNode payload = envelope.path("payload");
        UUID courseId = UUID.fromString(payload.path("courseId").asText(""));
        if ("CourseCompleted".equals(eventType)) {
            UUID learnerId = UUID.fromString(payload.path("learnerId").asText(""));
            if (!payload.path("requiredLessons").canConvertToInt()
                    || payload.path("requiredLessons").asInt() < 1) {
                throw new IllegalArgumentException("CourseCompleted requires a positive requiredLessons count");
            }
            if (!processedEvents.markIfNew(eventId, eventType)) return;
            Instant completedAt = Instant.parse(envelope.path("occurredAt").asText(""));
            enrolments.completeCourse(learnerId, courseId, completedAt);
        } else if ("CourseArchived".equals(eventType)) {
            if (!"ARCHIVED".equals(payload.path("status").asText())) {
                throw new IllegalArgumentException("CourseArchived must have ARCHIVED status");
            }
            if (!processedEvents.markIfNew(eventId, eventType)) return;
            enrolments.markCourseArchived(courseId);
        } else {
            UUID.fromString(payload.path("learnerId").asText(""));
            UUID.fromString(payload.path("lessonId").asText(""));
            processedEvents.markIfNew(eventId, eventType);
        }
    }
}
