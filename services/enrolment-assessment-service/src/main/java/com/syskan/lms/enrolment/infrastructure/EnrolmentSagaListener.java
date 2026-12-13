package com.syskan.lms.enrolment.infrastructure;

import com.syskan.lms.enrolment.application.EnrolmentService;
import java.util.Map;
import java.util.UUID;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

@Component
@ConditionalOnProperty(name = "lms.enrolment.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class EnrolmentSagaListener {
    private final EnrolmentService enrolments;
    private final JsonMapper json;

    public EnrolmentSagaListener(EnrolmentService enrolments, JsonMapper json) {
        this.enrolments = enrolments;
        this.json = json;
    }

    @KafkaListener(topics = "lms.saga.enrolment.replies", groupId = "enrolment-saga")
    public void handle(String message) {
        Map envelope = json.readValue(message, Map.class);
        Object payloadValue = envelope.get("payload");
        Map payload = payloadValue instanceof Map value ? value : Map.of();
        Object key = payload.get("enrolmentId");
        if (key == null) {
            key = envelope.get("key");
        }
        if (key == null) {
            return;
        }
        UUID enrolmentId = UUID.fromString(String.valueOf(key));
        String eventType = String.valueOf(envelope.get("eventType"));
        if ("CourseValidated".equals(eventType)) {
            enrolments.confirm(enrolmentId);
        } else if ("CourseRejected".equals(eventType)) {
            enrolments.reject(enrolmentId,
                    String.valueOf(payload.getOrDefault("reason", "COURSE_NOT_PUBLISHED")));
        }
    }
}
