package com.syskan.lms.notification.infrastructure.messaging;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.UUID;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * Reads the shared event envelope (HLD §4.7: eventId, eventType, schemaVersion, occurredAt,
 * traceId, payload). Every check that fails throws {@link IllegalArgumentException}, which
 * {@link com.syskan.lms.notification.config.NotificationKafkaConfig} sends straight to the dead-letter topic.
 */
final class EventEnvelope {

    private final JsonNode event;

    private EventEnvelope(JsonNode event) {
        this.event = event;
    }

    /** Parses a record value, which must be a JSON object. */
    static EventEnvelope read(JsonMapper json, String value) {
        try {
            JsonNode node = json.readTree(value == null ? "" : value);
            if (!node.isObject()) {
                throw new IllegalArgumentException("event is not a JSON object");
            }
            return new EventEnvelope(node);
        } catch (JacksonException e) {
            throw new IllegalArgumentException("event is not valid JSON", e);
        }
    }

    String eventType() {
        return text(event, "eventType");
    }

    UUID eventId() {
        return uuid(event, "eventId");
    }

    Instant occurredAt() {
        return instant(event, "occurredAt");
    }

    /** The payload of a version 1 event. */
    JsonNode payloadV1() {
        String eventType = eventType();
        JsonNode version = event.get("schemaVersion");
        if (version == null || !version.isInt() || version.intValue() != 1) {
            throw new IllegalArgumentException(eventType + ": unsupported schemaVersion " + version);
        }
        JsonNode payload = event.get("payload");
        if (payload == null || !payload.isObject()) {
            throw new IllegalArgumentException(eventType + ": payload is missing");
        }
        return payload;
    }

    static String text(JsonNode node, String field) {
        JsonNode value = node.get(field);
        if (value == null || !value.isString()) {
            throw new IllegalArgumentException(field + " is missing or not a string");
        }
        return value.stringValue();
    }

    static UUID uuid(JsonNode node, String field) {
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
