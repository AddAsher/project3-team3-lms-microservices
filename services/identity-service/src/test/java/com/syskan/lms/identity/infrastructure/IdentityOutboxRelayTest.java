package com.syskan.lms.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;

import com.syskan.lms.identity.application.IdentityEvents;
import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.junit.jupiter.api.Test;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;

/**
 * The relay's database side with a stubbed KafkaTemplate (Kafka is off in the shared test context):
 * rows are marked sent only after a successful send, and a failed send leaves them for the next run.
 */
class IdentityOutboxRelayTest extends IdentityIntegrationTest {

    @SuppressWarnings("unchecked")
    private final KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);

    @Test
    void sentRowsAreMarkedAndCarryKeyAndTraceparent() throws Exception {
        UUID id = register(newEmail());
        List<ProducerRecord<String, String>> sent = new ArrayList<>();
        when(kafka.send(any(ProducerRecord.class))).thenAnswer(inv -> {
            sent.add(inv.getArgument(0));
            return CompletableFuture.completedFuture(new SendResult<>(inv.getArgument(0), null));
        });
        IdentityOutboxRelay relay = new IdentityOutboxRelay(jdbc, kafka);

        while (relay.publishPending() == IdentityOutboxRelay.BATCH_SIZE) {
            // drain everything earlier tests left unsent
        }

        ProducerRecord<String, String> record = sent.stream().filter(r -> id.toString().equals(r.key()))
                .findFirst().orElseThrow();
        assertThat(record.topic()).isEqualTo(IdentityEvents.TOPIC);
        assertThat(new String(record.headers().lastHeader("traceparent").value(), StandardCharsets.US_ASCII))
                .startsWith("00-");
        assertThat(count("SELECT count(*) FROM outbox_event WHERE aggregate_id = ? AND published_at IS NOT NULL",
                id)).isEqualTo(1);
    }

    @Test
    void aFailedSendLeavesTheRowUnsent() throws Exception {
        UUID id = register(newEmail());
        when(kafka.send(any(ProducerRecord.class)))
                .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("broker down")));
        IdentityOutboxRelay relay = new IdentityOutboxRelay(jdbc, kafka);

        assertThatThrownBy(relay::publishPending).isInstanceOf(ExecutionException.class);

        assertThat(count("SELECT count(*) FROM outbox_event WHERE aggregate_id = ? AND published_at IS NULL", id))
                .isEqualTo(1);
    }

    @Test
    void traceparentNeedsAW3cTraceId() {
        assertThat(IdentityOutboxRelay.traceparent(null)).isNull();
        assertThat(IdentityOutboxRelay.traceparent("not-a-trace")).isNull();
        assertThat(IdentityOutboxRelay.traceparent("4bf92f3577b34da6a3ce929d0e0e4736"))
                .matches("00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01");
    }
}
