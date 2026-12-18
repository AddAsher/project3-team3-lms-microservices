package com.syskan.lms.enrolment.infrastructure;

import com.syskan.lms.enrolment.application.EnrolmentService;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name = "lms.enrolment.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class EnrolmentSagaListener {
    private final EnrolmentService enrolments;
    private final ProcessedEventStore processedEvents;
    private final JsonMapper json;

    public EnrolmentSagaListener(EnrolmentService enrolments, ProcessedEventStore processedEvents, JsonMapper json) {
        this.enrolments = enrolments;
        this.processedEvents = processedEvents;
        this.json = json;
    }

    @KafkaListener(topics = "lms.saga.enrolment.replies", groupId = "enrolment-saga")
    @Transactional
    public void handle(String message) {
        JsonNode envelope = json.readTree(message);
        if (!envelope.path("schemaVersion").isIntegralNumber()
                || envelope.path("schemaVersion").asInt() != 1) {
            throw new IllegalArgumentException("Unsupported enrolment saga reply version");
        }
        UUID eventId = UUID.fromString(envelope.path("eventId").asText(""));
        String eventType = envelope.path("eventType").asText("");
        UUID enrolmentId = UUID.fromString(envelope.path("payload").path("enrolmentId").asText(""));
        if (!"CourseValidated".equals(eventType) && !"CourseRejected".equals(eventType)) {
            throw new IllegalArgumentException("Unsupported enrolment saga reply");
        }
        if (!processedEvents.markIfNew(eventId, eventType)) return;
        if ("CourseValidated".equals(eventType)) {
            enrolments.confirm(enrolmentId);
        } else {
            enrolments.reject(enrolmentId,
                    envelope.path("payload").path("reason").asText("COURSE_NOT_PUBLISHED"));
        }
    }
}
