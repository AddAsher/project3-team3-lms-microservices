package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import java.time.Duration;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.List;
import java.util.UUID;
import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrolmentService {
    private static final Logger AUDIT = LoggerFactory.getLogger("AUDIT");

    private final JdbcTemplate jdbc;
    private final OutboxWriter outbox;
    private final MeterRegistry meters;

    public EnrolmentService(JdbcTemplate jdbc, OutboxWriter outbox, MeterRegistry meters) {
        this.jdbc = jdbc;
        this.outbox = outbox;
        this.meters = meters;
    }

    @Transactional
    public EnrolmentResponse request(UUID courseId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        if (Boolean.TRUE.equals(jdbc.queryForObject(
                "SELECT exists(SELECT 1 FROM archived_course WHERE course_id = ?)", Boolean.class, courseId))) {
            throw new ConflictException("The course is archived and cannot accept new enrolments");
        }
        if (Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT exists(SELECT 1 FROM enrolments
                              WHERE learner_id = ? AND course_id = ?
                                AND status IN ('PENDING','CONFIRMED','COMPLETED'))
                """, Boolean.class, learnerId, courseId))) {
            throw new ConflictException("The learner already has an enrolment for this course");
        }
        UUID enrolmentId = UUID.randomUUID();
        UUID sagaId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO enrolments (id, learner_id, course_id, status, requested_at)
                VALUES (?, ?, ?, 'PENDING', ?)
                """, enrolmentId, learnerId, courseId, Timestamp.from(Instant.now()));
        jdbc.update("""
                INSERT INTO saga_state (saga_id, enrolment_id, step, status, updated_at)
                VALUES (?, ?, 'VALIDATE_COURSE', 'STARTED', ?)
                """, sagaId, enrolmentId, Timestamp.from(Instant.now()));
        outbox.append("Enrolment", enrolmentId, "EnrolmentRequested", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId));
        outbox.append("Enrolment", enrolmentId, "ValidateCourse", 1, enrolmentId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId));
        return getOwned(enrolmentId, learnerId, false);
    }

    @Transactional(readOnly = true)
    public EnrolmentResponse get(UUID enrolmentId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        boolean admin = caller.getAuthorities().stream().anyMatch(a -> a.getAuthority().equals("ROLE_ADMIN"));
        return getOwned(enrolmentId, learnerId, admin);
    }

    @Transactional(readOnly = true)
    public List<EnrolmentResponse> listMine(JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        return jdbc.query("""
                SELECT id, learner_id, course_id, status, rejection_reason,
                       requested_at, decided_at, completed_at
                FROM enrolments WHERE learner_id = ? ORDER BY requested_at DESC
                """, (row, index) -> new EnrolmentResponse(
                        row.getObject("id", UUID.class),
                        row.getObject("learner_id", UUID.class),
                        row.getObject("course_id", UUID.class),
                        row.getString("status"),
                        row.getString("rejection_reason"),
                        instant(row.getTimestamp("requested_at")),
                        instant(row.getTimestamp("decided_at")),
                        instant(row.getTimestamp("completed_at"))),
                learnerId);
    }

    @Transactional(readOnly = true)
    public EnrolmentResponse getForCourse(UUID courseId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        try {
            UUID enrolmentId = jdbc.queryForObject("""
                    SELECT id FROM enrolments
                    WHERE learner_id = ? AND course_id = ?
                    ORDER BY requested_at DESC
                    LIMIT 1
                    """, UUID.class, learnerId, courseId);
            return getOwned(enrolmentId, learnerId, false);
        } catch (EmptyResultDataAccessException ex) {
            throw new NotFoundException("Enrolment not found for this course");
        }
    }

    @Transactional
    public EnrolmentResponse withdraw(UUID enrolmentId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        EnrolmentResponse current = getOwned(enrolmentId, learnerId, false);
        if (!"CONFIRMED".equals(current.status())) {
            throw new ConflictException("Only a confirmed enrolment can be withdrawn");
        }
        int updated = jdbc.update("""
                UPDATE enrolments SET status = 'WITHDRAWN', decided_at = now(), version = version + 1
                WHERE id = ? AND learner_id = ? AND status = 'CONFIRMED'
                """, enrolmentId, learnerId);
        if (updated == 0) throw new ConflictException("The enrolment is no longer active");
        outbox.append("Enrolment", enrolmentId, "EnrolmentWithdrawn", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId",
                        current.courseId()));
        AUDIT.info("enrolment_withdrawn enrolmentId={} learnerId={} courseId={}",
                enrolmentId, learnerId, current.courseId());
        return getOwned(enrolmentId, learnerId, false);
    }

    private EnrolmentResponse getOwned(UUID enrolmentId, UUID learnerId, boolean admin) {
        try {
            EnrolmentResponse response = jdbc.queryForObject("""
                    SELECT id, learner_id, course_id, status, rejection_reason,
                           requested_at, decided_at, completed_at
                    FROM enrolments WHERE id = ?
                    """, (row, index) -> new EnrolmentResponse(
                            row.getObject("id", UUID.class),
                            row.getObject("learner_id", UUID.class),
                            row.getObject("course_id", UUID.class),
                            row.getString("status"),
                            row.getString("rejection_reason"),
                            instant(row.getTimestamp("requested_at")),
                            instant(row.getTimestamp("decided_at")),
                            instant(row.getTimestamp("completed_at"))),
                    enrolmentId);
            if (!admin && !learnerId.equals(response.learnerId())) {
                throw new ForbiddenException("You can only view your own enrolment");
            }
            return response;
        } catch (EmptyResultDataAccessException ex) {
            throw new NotFoundException("Enrolment not found");
        }
    }

    @Transactional
    public void confirm(UUID enrolmentId) {
        int updated = jdbc.update("""
                UPDATE enrolments SET status = 'CONFIRMED', decided_at = now(), version = version + 1
                WHERE id = ? AND status = 'PENDING'
                """, enrolmentId);
        if (updated == 0) return;
        jdbc.update("""
                UPDATE saga_state SET status = 'COMPLETED', step = 'CONFIRMED', updated_at = now(), version = version + 1
                WHERE enrolment_id = ? AND status IN ('STARTED','VALIDATING')
                """, enrolmentId);
        UUID learnerId = jdbc.queryForObject("SELECT learner_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        UUID courseId = jdbc.queryForObject("SELECT course_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        outbox.append("Enrolment", enrolmentId, "EnrolmentConfirmed", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId));
        recordSagaOutcome(enrolmentId, "CONFIRMED");
        AUDIT.info("enrolment_confirmed enrolmentId={} learnerId={} courseId={}", enrolmentId, learnerId, courseId);
    }

    @Transactional
    public void reject(UUID enrolmentId, String reason) {
        int updated = jdbc.update("""
                UPDATE enrolments SET status = 'REJECTED', rejection_reason = ?, decided_at = now(), version = version + 1
                WHERE id = ? AND status = 'PENDING'
                """, reason, enrolmentId);
        if (updated == 0) return;
        jdbc.update("""
                UPDATE saga_state SET status = 'COMPENSATED', step = 'REJECTED', updated_at = now(), version = version + 1
                WHERE enrolment_id = ? AND status IN ('STARTED','VALIDATING','COMPENSATING')
                """, enrolmentId);
        UUID learnerId = jdbc.queryForObject("SELECT learner_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        UUID courseId = jdbc.queryForObject("SELECT course_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        outbox.append("Enrolment", enrolmentId, "EnrolmentRejected", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId,
                        "reason", reason));
        recordSagaOutcome(enrolmentId, "REJECTED");
        AUDIT.info("enrolment_rejected enrolmentId={} learnerId={} courseId={} reason={}",
                enrolmentId, learnerId, courseId, reason);
    }

    @Transactional
    public void rejectTimedOut(UUID enrolmentId) {
        int updated = jdbc.update("""
                UPDATE enrolments SET status = 'REJECTED', rejection_reason = 'VALIDATION_TIMEOUT',
                                      decided_at = now(), version = version + 1
                WHERE id = ? AND status = 'PENDING'
                """, enrolmentId);
        if (updated == 0) return;
        jdbc.update("""
                UPDATE saga_state SET status = 'FAILED', step = 'VALIDATING', updated_at = now(), version = version + 1
                WHERE enrolment_id = ?
                """, enrolmentId);
        UUID learnerId = jdbc.queryForObject("SELECT learner_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        UUID courseId = jdbc.queryForObject("SELECT course_id FROM enrolments WHERE id = ?", UUID.class, enrolmentId);
        outbox.append("Enrolment", enrolmentId, "EnrolmentRejected", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId,
                        "reason", "VALIDATION_TIMEOUT"));
        recordSagaOutcome(enrolmentId, "REJECTED");
        AUDIT.info("enrolment_rejected enrolmentId={} learnerId={} courseId={} reason=VALIDATION_TIMEOUT",
                enrolmentId, learnerId, courseId);
    }

    @Transactional
    public void markCourseArchived(UUID courseId) {
        jdbc.update("""
                INSERT INTO archived_course (course_id) VALUES (?)
                ON CONFLICT (course_id) DO NOTHING
                """, courseId);
    }

    @Transactional
    public void completeCourse(UUID learnerId, UUID courseId, Instant completedAt) {
        int updated = jdbc.update("""
                UPDATE enrolments
                SET status = 'COMPLETED', completed_at = now(), version = version + 1
                WHERE learner_id = ? AND course_id = ? AND status = 'CONFIRMED' AND requested_at <= ?
                """, learnerId, courseId, Timestamp.from(completedAt));
        if (updated == 0) return;
        UUID enrolmentId = jdbc.queryForObject("""
                SELECT id FROM enrolments WHERE learner_id = ? AND course_id = ? AND status = 'COMPLETED'
                ORDER BY requested_at DESC LIMIT 1
                """, UUID.class, learnerId, courseId);
        outbox.append("Enrolment", enrolmentId, "EnrolmentCompleted", 1, learnerId.toString(),
                java.util.Map.of("enrolmentId", enrolmentId, "learnerId", learnerId, "courseId", courseId));
    }

    private void recordSagaOutcome(UUID enrolmentId, String outcome) {
        Timestamp requestedAt = jdbc.queryForObject(
                "SELECT requested_at FROM enrolments WHERE id = ?", Timestamp.class, enrolmentId);
        Timer.builder("lms_enrolment_saga_duration_seconds")
                .tag("outcome", outcome)
                .register(meters)
                .record(Duration.between(requestedAt.toInstant(), Instant.now()));
        meters.counter("lms_enrolment_saga_outcome_total", "outcome", outcome).increment();
    }

    private static UUID subject(JwtAuthenticationToken caller) {
        try {
            return UUID.fromString(caller.getToken().getSubject());
        } catch (RuntimeException ex) {
            throw new BadRequestException("The token subject must be a UUID");
        }
    }

    private static Instant instant(Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant();
    }
}
