package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import java.time.Instant;
import java.sql.Timestamp;
import java.util.UUID;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class EnrolmentService {
    private final JdbcTemplate jdbc;
    private final OutboxWriter outbox;

    public EnrolmentService(JdbcTemplate jdbc, OutboxWriter outbox) {
        this.jdbc = jdbc;
        this.outbox = outbox;
    }

    @Transactional
    public EnrolmentResponse request(UUID courseId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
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
