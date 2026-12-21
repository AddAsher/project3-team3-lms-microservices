package com.syskan.lms.notification.infrastructure.messaging;

import com.syskan.lms.notification.application.EventNotificationService;
import com.syskan.lms.notification.application.SourceEvent;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Consumes the domain events that notify somebody (HLD §4.7; schemas in contracts/events) and hands them to
 * {@link EventNotificationService}. Other event types on the same topics are ignored. An event that doesn't
 * match its contract throws {@link IllegalArgumentException} and goes to {@code <topic>.DLT}
 * (see {@link com.syskan.lms.notification.config.NotificationKafkaConfig}).
 */
@Component
@ConditionalOnProperty(name = "lms.notification.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class NotificationEventListener {
    public static final String COURSE_EVENTS = "lms.course.events";
    public static final String ENROLMENT_EVENTS = "lms.enrolment.events";
    public static final String ASSESSMENT_EVENTS = "lms.assessment.events";
    public static final String REVIEW_EVENTS = "lms.review.events";
    public static final String IDENTITY_EVENTS = "lms.identity.events";

    private static final Logger log = LoggerFactory.getLogger(NotificationEventListener.class);

    private final EventNotificationService notifications;
    private final JsonMapper json;

    public NotificationEventListener(EventNotificationService notifications, JsonMapper json) {
        this.notifications = notifications;
        this.json = json;
    }

    /** Its own consumer, so a review waiting for its course's trainer doesn't hold up the event that names them. */
    @KafkaListener(topics = COURSE_EVENTS)
    public void onCourseEvent(String message) {
        handle(message);
    }

    @KafkaListener(topics = {ENROLMENT_EVENTS, ASSESSMENT_EVENTS, REVIEW_EVENTS, IDENTITY_EVENTS})
    public void onEvent(String message) {
        handle(message);
    }

    void handle(String message) {
        EventEnvelope event = EventEnvelope.read(json, message);
        String type = event.eventType();
        switch (type) {
            case "EnrolmentConfirmed" -> {
                JsonNode payload = event.payloadV1();
                notifications.enrolmentConfirmed(source(event), learner(payload), course(payload));
            }
            case "EnrolmentRejected" -> {
                JsonNode payload = event.payloadV1();
                notifications.enrolmentRejected(source(event), learner(payload), course(payload),
                        EventEnvelope.text(payload, "reason"));
            }
            case "EnrolmentCompleted" -> {
                JsonNode payload = event.payloadV1();
                notifications.enrolmentCompleted(source(event), learner(payload), course(payload));
            }
            case "EnrolmentWithdrawn" -> {
                JsonNode payload = event.payloadV1();
                notifications.enrolmentWithdrawn(source(event), learner(payload), course(payload));
            }
            case "AssessmentGraded" -> {
                JsonNode payload = event.payloadV1();
                // courseId is optional: older events don't have it.
                notifications.assessmentGraded(source(event), learner(payload),
                        payload.hasNonNull("courseId") ? course(payload) : null,
                        integer(payload, "score"), integer(payload, "maximumScore"), bool(payload, "passed"));
            }
            case "CoursePublished" -> {
                JsonNode payload = event.payloadV1();
                notifications.coursePublished(source(event), course(payload),
                        EventEnvelope.uuid(payload, "trainerId"),
                        title(payload));
            }
            case "CourseArchived" -> {
                JsonNode payload = event.payloadV1();
                notifications.courseArchived(source(event), course(payload), title(payload));
            }
            case "ReviewCreated" -> {
                JsonNode payload = event.payloadV1();
                notifications.reviewCreated(source(event), course(payload), integer(payload, "rating"));
            }
            case "UserRolesChanged" -> {
                JsonNode payload = event.payloadV1();
                notifications.rolesChanged(source(event), user(payload), texts(payload, "oldRoles"),
                        texts(payload, "newRoles"));
            }
            case "UserStatusChanged" -> {
                JsonNode payload = event.payloadV1();
                notifications.statusChanged(source(event), user(payload),
                        "ACTIVE".equals(EventEnvelope.text(payload, "newStatus")));
            }
            default -> log.debug("Ignoring {}", type);
        }
    }

    private static SourceEvent source(EventEnvelope event) {
        return new SourceEvent(event.eventId(), event.eventType(), event.occurredAt());
    }

    private static UUID learner(JsonNode payload) {
        return EventEnvelope.uuid(payload, "learnerId");
    }

    private static UUID course(JsonNode payload) {
        return EventEnvelope.uuid(payload, "courseId");
    }

    private static UUID user(JsonNode payload) {
        return EventEnvelope.uuid(payload, "userId");
    }

    /** Optional in the course events: older ones don't have it. */
    private static String title(JsonNode payload) {
        return payload.hasNonNull("title") ? EventEnvelope.text(payload, "title") : null;
    }

    private static int integer(JsonNode payload, String field) {
        if (!payload.path(field).isInt()) {
            throw new IllegalArgumentException(field + " is missing or not an integer");
        }
        return payload.path(field).intValue();
    }

    private static boolean bool(JsonNode payload, String field) {
        if (!payload.path(field).isBoolean()) {
            throw new IllegalArgumentException(field + " is missing or not a boolean");
        }
        return payload.path(field).booleanValue();
    }

    private static List<String> texts(JsonNode payload, String field) {
        List<String> values = new ArrayList<>();
        payload.path(field).forEach(value -> values.add(value.asString()));
        if (values.isEmpty()) {
            throw new IllegalArgumentException(field + " is missing or empty");
        }
        return values;
    }
}
