package com.syskan.lms.gateway.revocation;

import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * The part of an identity event the gateway needs: whose tokens to revoke and from when. Only
 * {@code UserRolesChanged} and {@code UserStatusChanged} revoke tokens; every other event type is ignored.
 * Fields are read by name (identity stores the envelope as jsonb, which does not keep key order).
 *
 * @param userId the user whose older tokens stop working
 * @param occurredAt when identity changed the user's roles or status
 */
record RevocationEvent(String userId, Instant occurredAt) {

    static final Set<String> REVOKING_TYPES = Set.of("UserRolesChanged", "UserStatusChanged");

    private static final JsonMapper JSON = JsonMapper.builder().build();

    /**
     * Reads one record value of {@code lms.identity.events}.
     *
     * @return the event, or empty for an event type that doesn't revoke tokens
     * @throws IllegalArgumentException if the message is broken (not JSON, or a field is missing or wrong)
     */
    static Optional<RevocationEvent> parse(String message) {
        if (message == null || message.isBlank()) {
            throw new IllegalArgumentException("empty message");
        }
        JsonNode envelope;
        try {
            envelope = JSON.readTree(message);
        } catch (JacksonException e) {
            throw new IllegalArgumentException("not JSON");
        }
        JsonNode eventType = envelope.path("eventType");
        if (!eventType.isString()) {
            throw new IllegalArgumentException("no eventType");
        }
        if (!REVOKING_TYPES.contains(eventType.asString())) {
            return Optional.empty();
        }
        return Optional.of(new RevocationEvent(userId(envelope.path("payload").path("userId")),
                occurredAt(envelope.path("occurredAt"))));
    }

    private static String userId(JsonNode node) {
        if (!node.isString()) {
            throw new IllegalArgumentException("no payload.userId");
        }
        try {
            return UUID.fromString(node.asString()).toString();
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("payload.userId is not a UUID");
        }
    }

    /** ISO-8601 text (identity's format), or epoch seconds as a number. */
    private static Instant occurredAt(JsonNode node) {
        if (node.isNumber()) {
            return Instant.ofEpochSecond(node.decimalValue().longValue());
        }
        if (!node.isString()) {
            throw new IllegalArgumentException("no occurredAt");
        }
        try {
            return Instant.parse(node.asString());
        } catch (DateTimeParseException e) {
            throw new IllegalArgumentException("occurredAt is not an ISO-8601 instant");
        }
    }
}
