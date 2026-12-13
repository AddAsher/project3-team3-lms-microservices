package com.syskan.lms.gateway.revocation;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.data.redis.RedisConnectionFailureException;
import reactor.core.publisher.Mono;

@ExtendWith(OutputCaptureExtension.class)
class IdentityEventsListenerTest {

    private static final String USER = "6f1c2a8e-3b7d-4c1e-9a0f-1d2e3f4a5b6c";
    private static final Instant NOW = Instant.parse("2026-12-12T10:00:00Z");

    private final TokensValidAfterStore store = mock(TokensValidAfterStore.class);
    private final IdentityEventsListener listener =
            new IdentityEventsListener(store, Duration.ofMinutes(20), Clock.fixed(NOW, ZoneOffset.UTC));

    @Test
    void aRoleChangeStoresItsSecondAsTheMarker(CapturedOutput output) {
        when(store.raise(USER, NOW.getEpochSecond() - 5)).thenReturn(Mono.just(NOW.getEpochSecond() - 5));

        listener.onEvent(record(event("UserRolesChanged", NOW.minusMillis(4_300))));

        verify(store).raise(USER, NOW.getEpochSecond() - 5);
        assertThat(output.getOut()).contains("Tokens of user " + USER + " issued before 2026-12-12T09:59:55Z are revoked");
    }

    @Test
    void otherEventsAndOldEventsChangeNothing() {
        listener.onEvent(record(event("UserRegistered", NOW)));
        listener.onEvent(record(event("UserStatusChanged", NOW.minus(Duration.ofMinutes(21)))));

        verifyNoInteractions(store);
    }

    @Test
    void aBrokenMessageIsLoggedAndSkipped(CapturedOutput output) {
        listener.onEvent(record("{oops"));

        verifyNoInteractions(store);
        assertThat(output.getOut()).contains("WARN").contains("Skipped a broken message on lms.identity.events "
                + "(partition 0, offset 7): not JSON");
    }

    @Test
    void redisDownIsLoggedNotThrown(CapturedOutput output) {
        when(store.raise(anyString(), anyLong()))
                .thenReturn(Mono.error(new RedisConnectionFailureException("Unable to connect")));

        listener.onEvent(record(event("UserStatusChanged", NOW)));

        assertThat(output.getOut()).contains("WARN")
                .contains("Redis unavailable: could not revoke the older tokens of user " + USER);
    }

    private static String event(String type, Instant occurredAt) {
        return """
                {"eventType": "%s", "occurredAt": "%s", "payload": {"userId": "%s"}}
                """.formatted(type, occurredAt, USER);
    }

    private static ConsumerRecord<String, String> record(String value) {
        return new ConsumerRecord<>("lms.identity.events", 0, 7, USER, value);
    }
}
