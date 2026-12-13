package com.syskan.lms.gateway.revocation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import java.time.Instant;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.junit.jupiter.api.Test;

class RevocationEventTest {

    private static final String USER = "6f1c2a8e-3b7d-4c1e-9a0f-1d2e3f4a5b6c";

    @ParameterizedTest
    @ValueSource(strings = {"UserRolesChanged", "UserStatusChanged"})
    void rolesAndStatusChangesRevoke(String type) {
        // Fields in jsonb order (not the order identity writes them).
        String message = """
                {"payload": {"userId": "%s", "changedBy": "x"}, "traceId": "t", "eventId": "e",
                 "eventType": "%s", "occurredAt": "2026-12-12T10:15:30.700123Z", "schemaVersion": 1}
                """.formatted(USER, type);

        assertThat(RevocationEvent.parse(message))
                .contains(new RevocationEvent(USER, Instant.parse("2026-12-12T10:15:30.700123Z")));
    }

    @Test
    void occurredAtMayBeEpochSeconds() {
        String message = """
                {"eventType": "UserRolesChanged", "occurredAt": 1796904930.25, "payload": {"userId": "%s"}}
                """.formatted(USER.toUpperCase());

        assertThat(RevocationEvent.parse(message)).contains(new RevocationEvent(USER, Instant.ofEpochSecond(1796904930)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"UserRegistered", "SomethingNew"})
    void otherEventTypesAreIgnoredWithoutReadingTheRest(String type) {
        assertThat(RevocationEvent.parse("{\"eventType\": \"" + type + "\"}")).isEmpty();
    }

    @ParameterizedTest(name = "{1}")
    @CsvSource(delimiter = '|', textBlock = """
            ' '                                                                                  | empty message
            not json                                                                             | not JSON
            []                                                                                   | no eventType
            {"eventType": 5}                                                                     | no eventType
            {"eventType": "UserRolesChanged", "occurredAt": "2026-12-12T10:00:00Z"}              | no payload.userId
            {"eventType": "UserRolesChanged", "payload": {"userId": "nope"}}                     | payload.userId is not a UUID
            {"eventType": "UserRolesChanged", "payload": {"userId": "%s"}}                       | no occurredAt
            {"eventType": "UserRolesChanged", "occurredAt": "yesterday", "payload": {"userId": "%s"}} | occurredAt is not an ISO-8601 instant
            """)
    void brokenMessagesAreRejected(String message, String problem) {
        assertThatIllegalArgumentException().isThrownBy(() -> RevocationEvent.parse(message.formatted(USER, USER)))
                .withMessage(problem);
    }

    @Test
    void aMissingValueIsBroken() {
        assertThatIllegalArgumentException().isThrownBy(() -> RevocationEvent.parse(null)).withMessage("empty message");
    }
}
