package com.syskan.lms.notification.application;

import com.syskan.lms.notification.common.NotFoundException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * In-app notifications and the admin dashboard summary (FR-018, FR-019).
 *
 * <p>Notifications are addressed by recipient user id (the JWT subject). They are created from other
 * services' events by {@link EventNotificationService}; dev and stage also load seed data.
 */
@Service
public class NotificationService {
    private final JdbcTemplate jdbc;

    public NotificationService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    /** The caller's notifications, newest first. */
    @Transactional(readOnly = true)
    public List<NotificationView> listFor(UUID recipientId) {
        return jdbc.query("""
                SELECT id, recipient_id, type, message, created_at, read_at
                FROM notifications WHERE recipient_id = ?
                ORDER BY created_at DESC, id
                """, (row, index) -> view(row.getObject("id", UUID.class),
                row.getObject("recipient_id", UUID.class), row.getString("type"),
                row.getString("message"), row.getTimestamp("created_at"),
                row.getTimestamp("read_at")), recipientId);
    }

    /** Marks one of the caller's notifications read. Idempotent; 404 if it is not theirs. */
    @Transactional
    public NotificationView markRead(UUID notificationId, UUID recipientId) {
        jdbc.update("""
                UPDATE notifications SET read_at = COALESCE(read_at, ?)
                WHERE id = ? AND recipient_id = ?
                """, Timestamp.from(Instant.now()), notificationId, recipientId);
        return jdbc.query("""
                SELECT id, recipient_id, type, message, created_at, read_at
                FROM notifications WHERE id = ? AND recipient_id = ?
                """, (row, index) -> view(row.getObject("id", UUID.class),
                row.getObject("recipient_id", UUID.class), row.getString("type"),
                row.getString("message"), row.getTimestamp("created_at"),
                row.getTimestamp("read_at")), notificationId, recipientId)
                .stream().findFirst()
                .orElseThrow(() -> new NotFoundException("Notification not found"));
    }

    /**
     * Dashboard summary for admins. Enrolment, completion and active-learner numbers are counted
     * from the notifications this service holds. Course and learning-content totals belong to
     * course-service and content-service, so they stay null (the page shows "Unavailable")
     * until those modules provide metrics.
     */
    @Transactional(readOnly = true)
    public DashboardSummary summary() {
        long enrollments = countByType("ENROLLMENT");
        long completed = countByType("COURSE_COMPLETION");
        // Learning notifications only: trainers and admins get REVIEW and ACCOUNT ones.
        Long activeLearners = jdbc.queryForObject("""
                SELECT count(DISTINCT recipient_id) FROM notifications
                WHERE type IN ('ENROLLMENT', 'ASSESSMENT', 'COURSE_COMPLETION')
                """, Long.class);
        Double completionRate = enrollments == 0 ? null
                : Math.round(completed * 1000.0 / enrollments) / 10.0;
        return new DashboardSummary(null, null, enrollments, completed, activeLearners,
                completionRate);
    }

    private long countByType(String type) {
        Long count = jdbc.queryForObject(
                "SELECT count(*) FROM notifications WHERE type = ?", Long.class, type);
        return count == null ? 0 : count;
    }

    private static NotificationView view(UUID id, UUID recipientId, String type, String message,
            Timestamp createdAt, Timestamp readAt) {
        return new NotificationView(id, recipientId, type, message, createdAt.toInstant(),
                readAt != null);
    }

    /** Same shape as the frontend's {@code LmsNotification} (frontend/src/services/api.ts). */
    public record NotificationView(UUID id, UUID recipientId, String type, String message,
            Instant createdAt, boolean read) {}

    /** Same shape as the frontend's {@code DashboardSummary}; null means "not available yet". */
    public record DashboardSummary(Long totalCourses, Long totalLearningContent,
            Long totalEnrollments, Long completedCourses, Long activeLearners,
            Double courseCompletionRate) {}
}
