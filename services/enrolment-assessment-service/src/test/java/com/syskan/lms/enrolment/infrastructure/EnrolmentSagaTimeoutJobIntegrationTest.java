package com.syskan.lms.enrolment.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import com.syskan.lms.enrolment.support.AbstractIntegrationTest;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HA mode runs two replicas of this service (D-18), so two timeout jobs run against one database.
 * These tests check that a saga is handled by one replica only and that a replica never waits on
 * a row the other one holds. The scheduler also runs the job in the background during tests; it
 * acts like one more replica, so the assertions hold whichever run gets a row first.
 */
class EnrolmentSagaTimeoutJobIntegrationTest extends AbstractIntegrationTest {
    @Autowired private EnrolmentSagaTimeoutJob job;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private PlatformTransactionManager transactions;

    @Test
    void skipsAnEnrolmentLockedByAnotherTransactionInsteadOfWaiting() throws Exception {
        // Not eligible yet (saga already COMPLETED), so no background run can take it before the lock.
        UUID enrolmentId = insertTimedOutEnrolment("COMPLETED");
        CountDownLatch locked = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        ExecutorService otherReplica = Executors.newSingleThreadExecutor();
        try {
            Future<?> holder = otherReplica.submit(() -> new TransactionTemplate(transactions).executeWithoutResult(
                    status -> {
                        jdbc.queryForObject("SELECT id FROM enrolments WHERE id = ? FOR UPDATE", UUID.class,
                                enrolmentId);
                        locked.countDown();
                        await(release);
                    }));
            assertThat(locked.await(10, TimeUnit.SECONDS)).isTrue();
            // saga_state is not locked: make the locked enrolment eligible while the lock is held.
            jdbc.update("UPDATE saga_state SET status = 'STARTED' WHERE enrolment_id = ?", enrolmentId);

            assertTimeoutPreemptively(Duration.ofSeconds(5), () -> job.rejectTimedOut());
            assertThat(statusOf(enrolmentId)).isEqualTo("PENDING");
            assertThat(rejectedEvents(enrolmentId)).isZero();

            release.countDown();
            holder.get(10, TimeUnit.SECONDS);
        } finally {
            release.countDown();
            otherReplica.shutdownNow();
        }

        job.rejectTimedOut();
        assertThat(statusOf(enrolmentId)).isEqualTo("REJECTED");
        assertThat(rejectedEvents(enrolmentId)).isEqualTo(1);
        job.rejectTimedOut();
        assertThat(rejectedEvents(enrolmentId)).isEqualTo(1);
    }

    @Test
    void twoReplicasRunningAtOnceRejectEachSagaExactlyOnce() throws Exception {
        List<UUID> enrolmentIds = new ArrayList<>();
        for (int i = 0; i < 20; i++) {
            enrolmentIds.add(insertTimedOutEnrolment("STARTED"));
        }
        CountDownLatch start = new CountDownLatch(1);
        ExecutorService replicas = Executors.newFixedThreadPool(2);
        try {
            List<Future<Integer>> runs = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                runs.add(replicas.submit(() -> {
                    await(start);
                    return job.rejectTimedOut();
                }));
            }
            start.countDown();
            for (Future<Integer> run : runs) {
                assertThat(run.get(20, TimeUnit.SECONDS)).isNotNegative();
            }
        } finally {
            replicas.shutdownNow();
        }

        for (UUID enrolmentId : enrolmentIds) {
            assertThat(statusOf(enrolmentId)).isEqualTo("REJECTED");
            assertThat(rejectedEvents(enrolmentId)).isEqualTo(1);
            assertThat(jdbc.queryForObject("SELECT status FROM saga_state WHERE enrolment_id = ?", String.class,
                    enrolmentId)).isEqualTo("FAILED");
        }
    }

    private UUID insertTimedOutEnrolment(String sagaStatus) {
        UUID enrolmentId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO enrolments (id, learner_id, course_id, status, requested_at)
                VALUES (?, ?, ?, 'PENDING', now() - interval '1 hour')
                """, enrolmentId, UUID.randomUUID(), UUID.randomUUID());
        jdbc.update("""
                INSERT INTO saga_state (saga_id, enrolment_id, step, status)
                VALUES (?, ?, 'VALIDATE_COURSE', ?)
                """, UUID.randomUUID(), enrolmentId, sagaStatus);
        return enrolmentId;
    }

    private String statusOf(UUID enrolmentId) {
        return jdbc.queryForObject("SELECT status FROM enrolments WHERE id = ?", String.class, enrolmentId);
    }

    private int rejectedEvents(UUID enrolmentId) {
        return jdbc.queryForObject("""
                SELECT count(*) FROM outbox_event
                WHERE aggregate_id = ? AND event_type = 'EnrolmentRejected'
                """, Integer.class, enrolmentId);
    }

    private static void await(CountDownLatch latch) {
        try {
            if (!latch.await(10, TimeUnit.SECONDS)) {
                throw new IllegalStateException("latch timed out");
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException(ex);
        }
    }
}
