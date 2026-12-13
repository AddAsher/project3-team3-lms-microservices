package com.syskan.lms.content.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.syskan.lms.content.ContentIntegrationTest;
import com.syskan.lms.content.domain.ContentEvents;
import java.sql.Connection;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeoutException;
import javax.sql.DataSource;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;
import org.mockito.Mockito;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** The outbox relay against the real database, with a fake Kafka sender. */
class ContentOutboxRelayTest extends ContentIntegrationTest {

    @Autowired
    PlatformTransactionManager transactions;

    @Autowired
    DataSource dataSource;

    @SuppressWarnings("unchecked")
    final KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);

    static final CompletableFuture<SendResult<String, String>> OK = CompletableFuture.completedFuture(null);

    /** Inserts an unpublished outbox row and returns its id; the payload is the row's key in quotes. */
    UUID givenOutboxRow(String key, Instant occurredAt) {
        UUID id = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, payload, occurred_at)
                VALUES (?, 'LessonProgress', ?, 'LessonCompleted', ?, ?::jsonb, ?)""",
                id, UUID.randomUUID(), key, "{\"event\":\"" + key + "\"}", Timestamp.from(occurredAt));
        return id;
    }

    static String value(String key) {
        return "{\"event\": \"" + key + "\"}";
    }

    int run(ContentOutboxRelay relay) {
        return new TransactionTemplate(transactions).execute(status -> relay.publishPending());
    }

    List<String> unpublished() {
        return jdbc.queryForList("SELECT event_key FROM outbox WHERE published_at IS NULL ORDER BY occurred_at",
                String.class);
    }

    @Test
    void publishesOldestFirstAndMarksEachRowPublished() {
        Instant now = Instant.now();
        givenOutboxRow("b", now.minusSeconds(10));
        givenOutboxRow("a", now.minusSeconds(20));
        when(kafka.send(eq(ContentEvents.TOPIC), anyString(), anyString())).thenReturn(OK);

        assertThat(run(new ContentOutboxRelay(jdbc, kafka, 50))).isEqualTo(2);

        InOrder order = Mockito.inOrder(kafka);
        order.verify(kafka).send(ContentEvents.TOPIC, "a", value("a"));
        order.verify(kafka).send(ContentEvents.TOPIC, "b", value("b"));
        assertThat(unpublished()).isEmpty();
        assertThat(run(new ContentOutboxRelay(jdbc, kafka, 50))).isZero();
    }

    @Test
    void aFailedSendStopsTheRunAndIsRetriedNextTime() {
        Instant now = Instant.now();
        givenOutboxRow("a", now.minusSeconds(30));
        givenOutboxRow("b", now.minusSeconds(20));
        givenOutboxRow("c", now.minusSeconds(10));
        when(kafka.send(ContentEvents.TOPIC, "a", value("a"))).thenReturn(OK);
        when(kafka.send(ContentEvents.TOPIC, "b", value("b")))
                .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("Broker unavailable")))
                .thenReturn(OK);
        when(kafka.send(ContentEvents.TOPIC, "c", value("c"))).thenReturn(OK);
        ContentOutboxRelay relay = new ContentOutboxRelay(jdbc, kafka, 50);

        assertThat(run(relay)).isEqualTo(1);
        assertThat(unpublished()).containsExactly("b", "c");
        verify(kafka, never()).send(ContentEvents.TOPIC, "c", value("c"));

        assertThat(run(relay)).isEqualTo(2);
        assertThat(unpublished()).isEmpty();
    }

    @Test
    void aSlowBrokerCountsAsAFailedSend() {
        givenOutboxRow("a", Instant.now());
        when(kafka.send(ContentEvents.TOPIC, "a", value("a")))
                .thenReturn(CompletableFuture.failedFuture(new TimeoutException("no answer")));
        assertThat(run(new ContentOutboxRelay(jdbc, kafka, 50))).isZero();
        assertThat(unpublished()).containsExactly("a");
    }

    @Test
    void anInterruptStopsTheRunAndKeepsTheInterruptFlag() {
        givenOutboxRow("a", Instant.now());
        // The thread is interrupted while waiting for Kafka's answer.
        when(kafka.send(ContentEvents.TOPIC, "a", value("a"))).thenAnswer(invocation -> {
            Thread.currentThread().interrupt();
            return new CompletableFuture<SendResult<String, String>>();
        });
        try {
            assertThat(run(new ContentOutboxRelay(jdbc, kafka, 50))).isZero();
            assertThat(Thread.currentThread().isInterrupted()).isTrue();
        } finally {
            Thread.interrupted();
        }
        assertThat(unpublished()).containsExactly("a");
    }

    @Test
    void sendsAtMostOneBatchPerRun() {
        Instant now = Instant.now();
        givenOutboxRow("a", now.minusSeconds(30));
        givenOutboxRow("b", now.minusSeconds(20));
        givenOutboxRow("c", now.minusSeconds(10));
        when(kafka.send(eq(ContentEvents.TOPIC), anyString(), anyString())).thenReturn(OK);

        assertThat(run(new ContentOutboxRelay(jdbc, kafka, 2))).isEqualTo(2);
        assertThat(unpublished()).containsExactly("c");
    }

    @Test
    void onlyOneRelayRunsAtATime() throws Exception {
        givenOutboxRow("a", Instant.now());
        try (Connection other = dataSource.getConnection(); Statement statement = other.createStatement()) {
            other.setAutoCommit(false);
            statement.execute("SELECT pg_advisory_xact_lock(" + ContentOutboxRelay.LOCK_CLASS + ", 1)");

            assertThat(run(new ContentOutboxRelay(jdbc, kafka, 50))).isZero();
            verify(kafka, never()).send(anyString(), anyString(), anyString());

            other.rollback();
        }
    }
}
