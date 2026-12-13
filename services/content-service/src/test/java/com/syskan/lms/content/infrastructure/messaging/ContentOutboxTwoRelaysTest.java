package com.syskan.lms.content.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.syskan.lms.content.ContentIntegrationTest;
import com.syskan.lms.content.domain.ContentEvents;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HA mode runs two content-service replicas, so two outbox relays run at the same time (P3-HA-001,
 * D-18). They must never publish the same row: the relay claims the outbox with a transaction-scoped
 * advisory lock, and marks a row sent in the same transaction. Each relay runs in its own transaction
 * here, as {@code @Transactional} does in the app.
 */
class ContentOutboxTwoRelaysTest extends ContentIntegrationTest {

    @Autowired
    PlatformTransactionManager transactions;

    List<String> givenOutboxRows(int count) {
        List<String> keys = new ArrayList<>();
        Instant start = Instant.now().minusSeconds(count);
        for (int i = 0; i < count; i++) {
            String key = UUID.randomUUID().toString();
            jdbc.update("""
                    INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, payload, occurred_at)
                    VALUES (?, 'LessonProgress', ?, 'LessonCompleted', ?, ?::jsonb, ?)""",
                    UUID.randomUUID(), UUID.randomUUID(), key, "{\"learner\":\"" + key + "\"}",
                    Timestamp.from(start.plusSeconds(i)));
            keys.add(key);
        }
        return keys;
    }

    /** A fake KafkaTemplate that counts sends per record key and runs {@code duringSend} inside each send. */
    @SuppressWarnings("unchecked")
    static KafkaTemplate<String, String> kafka(Map<String, AtomicInteger> sent, Runnable duringSend) {
        KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);
        when(kafka.send(eq(ContentEvents.TOPIC), anyString(), anyString())).thenAnswer(invocation -> {
            sent.computeIfAbsent(invocation.getArgument(1), key -> new AtomicInteger()).incrementAndGet();
            duringSend.run();
            return CompletableFuture.completedFuture((SendResult<String, String>) null);
        });
        return kafka;
    }

    int inTransaction(ContentOutboxRelay relay) {
        Integer published = new TransactionTemplate(transactions).execute(status -> relay.publishPending());
        return published == null ? 0 : published;
    }

    void assertEachRowPublishedOnce(List<String> keys, Map<String, AtomicInteger> sent) {
        assertThat(sent.keySet()).containsExactlyInAnyOrderElementsOf(keys);
        assertThat(sent.values()).allSatisfy(times -> assertThat(times.get()).as("sends of one row").isEqualTo(1));
        assertThat(jdbc.queryForObject("SELECT count(*) FROM outbox WHERE published_at IS NULL", Integer.class))
                .isZero();
    }

    static void awaitQuietly(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    @Test
    void whileOneRelayPublishesTheOtherPublishesNothing() throws Exception {
        List<String> keys = givenOutboxRows(3);
        CountDownLatch firstSendStarted = new CountDownLatch(1);
        CountDownLatch secondRelayDone = new CountDownLatch(1);
        Map<String, AtomicInteger> sent = new ConcurrentHashMap<>();
        ContentOutboxRelay replicaA = new ContentOutboxRelay(jdbc, kafka(sent, () -> {
            firstSendStarted.countDown();
            awaitQuietly(secondRelayDone);
        }), 50);
        ContentOutboxRelay replicaB = new ContentOutboxRelay(jdbc, kafka(sent, () -> { }), 50);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<Integer> a = pool.submit(() -> inTransaction(replicaA));
            assertThat(firstSendStarted.await(10, TimeUnit.SECONDS)).isTrue();

            // A holds the claim and is in the middle of sending: B's run must find nothing to do.
            int publishedByB = inTransaction(replicaB);
            secondRelayDone.countDown();

            assertThat(publishedByB).isZero();
            assertThat(a.get(10, TimeUnit.SECONDS)).isEqualTo(keys.size());
        } finally {
            secondRelayDone.countDown();
            pool.shutdownNow();
        }
        // After A committed, B finds every row already sent.
        assertThat(inTransaction(replicaB)).isZero();
        assertEachRowPublishedOnce(keys, sent);
    }

    @Test
    void twoRelaysRacingOverManyRowsPublishEachRowOnce() throws Exception {
        List<String> keys = givenOutboxRows(40);
        Map<String, AtomicInteger> sent = new ConcurrentHashMap<>();
        // Small batches, so the work is split over many runs of both relays.
        ContentOutboxRelay replicaA = new ContentOutboxRelay(jdbc, kafka(sent, Thread::yield), 5);
        ContentOutboxRelay replicaB = new ContentOutboxRelay(jdbc, kafka(sent, Thread::yield), 5);
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Integer>> runs = new ArrayList<>();
            for (ContentOutboxRelay relay : List.of(replicaA, replicaB)) {
                runs.add(pool.submit(() -> {
                    start.await();
                    int total = 0;
                    for (int round = 0; round < 40; round++) {
                        total += inTransaction(relay);
                    }
                    return total;
                }));
            }
            start.countDown();
            int published = 0;
            for (Future<Integer> run : runs) {
                published += run.get(60, TimeUnit.SECONDS);
            }
            assertThat(published).isEqualTo(keys.size());
        } finally {
            pool.shutdownNow();
        }
        assertEachRowPublishedOnce(keys, sent);
    }
}
