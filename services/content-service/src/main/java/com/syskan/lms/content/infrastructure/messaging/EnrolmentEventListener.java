package com.syskan.lms.content.infrastructure.messaging;

import com.syskan.lms.content.application.EnrolmentChange;
import com.syskan.lms.content.application.EnrolmentSyncService;
import com.syskan.lms.content.domain.EnrolmentStatus;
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
 * Consumes lms.enrolment.events and updates the local enrolment copy through
 * {@link EnrolmentSyncService}.
 *
 * <p>Contract (HLD §4.7 and contracts/events/lms.enrolment.events): the record key
 * is the learnerId, the payload is {@code {enrolmentId, learnerId, courseId}} and the event type
 * says the new status.
 *
 * <ul>
 *   <li>EnrolmentRequested, EnrolmentConfirmed, EnrolmentRejected, EnrolmentCompleted and
 *       EnrolmentWithdrawn are applied; only CONFIRMED and COMPLETED give the learner access.
 *       Other event types are ignored.</li>
 *   <li>An event that doesn't match the contract throws {@link IllegalArgumentException} and goes
 *       to lms.enrolment.events.DLT (see {@link ContentKafkaConfig}).</li>
 * </ul>
 */
@Component
@ConditionalOnProperty(name = "lms.content.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class EnrolmentEventListener {

    public static final String TOPIC = "lms.enrolment.events";

    private static final Logger log = LoggerFactory.getLogger(EnrolmentEventListener.class);

    /** Event types this consumer applies, and the enrolment status each one sets. */
    private static final Map<String, EnrolmentStatus> HANDLED = Map.of(
            "EnrolmentRequested", EnrolmentStatus.PENDING,
            "EnrolmentConfirmed", EnrolmentStatus.CONFIRMED,
            "EnrolmentRejected", EnrolmentStatus.REJECTED,
            "EnrolmentCompleted", EnrolmentStatus.COMPLETED,
            "EnrolmentWithdrawn", EnrolmentStatus.WITHDRAWN);

    private final EnrolmentSyncService sync;
    private final JsonMapper json;

    public EnrolmentEventListener(EnrolmentSyncService sync, JsonMapper json) {
        this.sync = sync;
        this.json = json;
    }

    @KafkaListener(topics = TOPIC)
    public void handle(ConsumerRecord<String, String> record) {
        parse(record.key(), record.value()).ifPresent(sync::apply);
    }

    /**
     * Checks the event against its contract.
     *
     * @return the change, or empty for an event type this consumer doesn't handle
     * @throws IllegalArgumentException if the event is malformed
     */
    Optional<EnrolmentChange> parse(String key, String value) {
        EventEnvelope event = EventEnvelope.read(json, value);
        String eventType = event.eventType();
        EnrolmentStatus status = HANDLED.get(eventType);
        if (status == null) {
            log.debug("Ignoring {} on {}", eventType, TOPIC);
            return Optional.empty();
        }
        JsonNode payload = event.payloadV1();
        UUID learnerId = EventEnvelope.uuid(payload, "learnerId");
        if (!learnerId.toString().equals(key)) {
            throw new IllegalArgumentException(eventType + ": record key " + key + " is not the learnerId " + learnerId);
        }
        return Optional.of(new EnrolmentChange(event.eventId(), eventType, event.occurredAt(),
                EventEnvelope.uuid(payload, "enrolmentId"), learnerId, EventEnvelope.uuid(payload, "courseId"),
                status));
    }
}
