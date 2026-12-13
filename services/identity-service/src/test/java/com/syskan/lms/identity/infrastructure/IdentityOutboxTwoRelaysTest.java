package com.syskan.lms.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.support.SendResult;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HA mode runs two identity-service replicas, so two outbox relays run at the same time (P3-HA-001, D-18).
 * They must never publish the same row: the relay claims the outbox with a transaction-scoped Postgres
 * advisory lock, so while one replica publishes, the other's run does nothing, and a row is marked sent in
 * the same transaction. Each relay runs in its own transaction here, as {@code @Transactional} does in the app.
 */
class IdentityOutboxTwoRelaysTest extends IdentityIntegrationTest {

    @Autowired
    private PlatformTransactionManager transactionManager;

    @Test
    void whileOneRelayPublishesTheOtherPublishesNothing() throws Exception {
        drainEarlierRows();
        List<UUID> users = registerUsers(3);
        CountDownLatch firstSendStarted = new CountDownLatch(1);
        CountDownLatch secondRelayDone = new CountDownLatch(1);
        Map<String, AtomicInteger> sent = new ConcurrentHashMap<>();
        KafkaTemplate<String, String> slowKafka = kafka(sent, () -> {
            firstSendStarted.countDown();
            awaitQuietly(secondRelayDone);
        });
        IdentityOutboxRelay replicaA = new IdentityOutboxRelay(jdbc, slowKafka);
        IdentityOutboxRelay replicaB = new IdentityOutboxRelay(jdbc, kafka(sent, () -> { }));
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<Integer> a = pool.submit(() -> inTransaction(replicaA));
            assertThat(firstSendStarted.await(10, TimeUnit.SECONDS)).isTrue();

            // A holds the claim and is in the middle of sending: B's run must find nothing to do.
            int publishedByB = inTransaction(replicaB);
            secondRelayDone.countDown();

            assertThat(publishedByB).isZero();
            assertThat(a.get(10, TimeUnit.SECONDS)).isGreaterThanOrEqualTo(users.size());
        } finally {
            secondRelayDone.countDown();
            pool.shutdownNow();
        }
        // After A committed, B finds every row already sent.
        assertThat(inTransaction(replicaB)).isZero();
        assertEachUserPublishedOnce(users, sent);
    }

    @Test
    void twoRelaysRacingOverManyRowsPublishEachRowOnce() throws Exception {
        drainEarlierRows();
        List<UUID> users = registerUsers(20);
        Map<String, AtomicInteger> sent = new ConcurrentHashMap<>();
        IdentityOutboxRelay replicaA = new IdentityOutboxRelay(jdbc, kafka(sent, Thread::yield));
        IdentityOutboxRelay replicaB = new IdentityOutboxRelay(jdbc, kafka(sent, Thread::yield));
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            CountDownLatch start = new CountDownLatch(1);
            List<Future<Integer>> runs = new ArrayList<>();
            for (IdentityOutboxRelay relay : List.of(replicaA, replicaB)) {
                runs.add(pool.submit(() -> {
                    start.await();
                    int total = 0;
                    for (int round = 0; round < 30; round++) {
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
            assertThat(published).isEqualTo(users.size());
        } finally {
            pool.shutdownNow();
        }
        assertEachUserPublishedOnce(users, sent);
    }

    private void assertEachUserPublishedOnce(List<UUID> users, Map<String, AtomicInteger> sent) {
        assertThat(sent.values()).allSatisfy(times -> assertThat(times.get()).as("sends of one row").isEqualTo(1));
        Set<String> keys = sent.keySet();
        for (UUID user : users) {
            assertThat(keys.stream().filter(value -> value.contains(user.toString()))).as("events of %s", user)
                    .hasSize(1);
            assertThat(count("SELECT count(*) FROM outbox_event WHERE aggregate_id = ? AND published_at IS NULL",
                    user)).isZero();
        }
    }

    /** A stubbed KafkaTemplate that counts each record (by its envelope, which holds a unique eventId). */
    @SuppressWarnings("unchecked")
    private static KafkaTemplate<String, String> kafka(Map<String, AtomicInteger> sent, Runnable duringSend) {
        KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);
        when(kafka.send(any(ProducerRecord.class))).thenAnswer(invocation -> {
            ProducerRecord<String, String> record = invocation.getArgument(0);
            sent.computeIfAbsent(record.value(), value -> new AtomicInteger()).incrementAndGet();
            duringSend.run();
            return CompletableFuture.completedFuture(new SendResult<>(record, null));
        });
        return kafka;
    }

    private int inTransaction(IdentityOutboxRelay relay) {
        Integer published = new TransactionTemplate(transactionManager).execute(status -> {
            try {
                return relay.publishPending();
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        });
        return published == null ? 0 : published;
    }

    /** Rows other tests left unsent would make the counts above wrong. */
    private void drainEarlierRows() {
        IdentityOutboxRelay drain = new IdentityOutboxRelay(jdbc, kafka(new ConcurrentHashMap<>(), () -> { }));
        while (inTransaction(drain) > 0) {
            // keep going until nothing is pending
        }
    }

    private List<UUID> registerUsers(int count) throws Exception {
        List<UUID> users = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            users.add(register(newEmail()));
        }
        return users;
    }

    private static void awaitQuietly(CountDownLatch latch) {
        try {
            latch.await(10, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
