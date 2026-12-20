package com.syskan.lms.review.application;

import com.syskan.lms.review.common.NotFoundException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class ReviewModeration {
    private static final Logger AUDIT = LoggerFactory.getLogger("AUDIT");
    private static final String SELECT_REVIEWS = """
            SELECT r.id, e.course_id, r.rating, r.comment, r.moderation_status, r.created_at
            FROM reviews r JOIN eligibility_projection e ON e.enrolment_id = r.enrolment_id
            """;

    private final JdbcTemplate jdbc;

    public ReviewModeration(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public ReviewView moderate(UUID reviewId, UUID actorId, ModerationStatus requested) {
        // Serialize concurrent moderation requests so the audit records the actual previous status.
        ReviewView current = jdbc.query(SELECT_REVIEWS + " WHERE r.id = ? FOR UPDATE OF r",
                ReviewModeration::mapReview, reviewId).stream().findFirst()
                .orElseThrow(() -> new NotFoundException("Review not found"));
        if (current.moderationStatus() == requested) {
            return current;
        }

        jdbc.update("UPDATE reviews SET moderation_status = ? WHERE id = ?", requested.name(), reviewId);
        jdbc.update("""
                INSERT INTO review_moderation_audit (id, review_id, actor_id, previous_status, new_status, trace_id)
                VALUES (?, ?, ?, ?, ?, ?)
                """, UUID.randomUUID(), reviewId, actorId, current.moderationStatus().name(),
                requested.name(), MDC.get("traceId"));

        AUDIT.info("action=REVIEW_MODERATED actor={} target={} previous={} new={}",
                actorId, reviewId, current.moderationStatus(), requested);
        return new ReviewView(current.id(), current.courseId(), current.rating(), current.comment(),
                requested, current.createdAt());
    }

    @Transactional(readOnly = true)
    public List<ReviewView> list(UUID courseId, boolean includeHidden) {
        return jdbc.query(SELECT_REVIEWS + """
                 WHERE e.course_id = ? AND (? OR r.moderation_status = 'VISIBLE')
                 ORDER BY r.created_at DESC, r.id
                """, ReviewModeration::mapReview, courseId, includeHidden);
    }

    @Transactional(readOnly = true)
    public List<ReviewedCourse> reviewedCourses() {
        // Include hidden reviews so administrators can always restore them.
        return jdbc.query("""
                SELECT e.course_id, count(r.id) AS review_count
                FROM reviews r JOIN eligibility_projection e ON e.enrolment_id = r.enrolment_id
                GROUP BY e.course_id ORDER BY e.course_id
                """, (row, index) -> new ReviewedCourse(row.getObject("course_id", UUID.class),
                row.getLong("review_count")));
    }

    @Transactional(readOnly = true)
    public RatingSummary rating(UUID courseId) {
        // No cross-service database access: course IDs are known through completed enrolments.
        // LEFT JOIN keeps known courses with no visible reviews in the result with count=0 and average=null.
        return jdbc.query("""
                SELECT e.course_id, count(r.id) AS review_count, round(avg(r.rating), 2) AS average_rating
                FROM eligibility_projection e
                LEFT JOIN reviews r ON r.enrolment_id = e.enrolment_id AND r.moderation_status = 'VISIBLE'
                WHERE e.course_id = ? GROUP BY e.course_id
                """, (row, index) -> new RatingSummary(row.getObject("course_id", UUID.class),
                row.getLong("review_count"), row.getBigDecimal("average_rating")), courseId)
                .stream().findFirst().orElseThrow(() -> new NotFoundException("Course not known to review service"));
    }

    private static ReviewView mapReview(ResultSet row, int index) throws SQLException {
        return new ReviewView(row.getObject("id", UUID.class), row.getObject("course_id", UUID.class),
                row.getInt("rating"), row.getString("comment"),
                ModerationStatus.valueOf(row.getString("moderation_status")),
                row.getTimestamp("created_at").toInstant());
    }

    public enum ModerationStatus { VISIBLE, HIDDEN }

    public record ReviewView(UUID id, UUID courseId, int rating, String comment,
            ModerationStatus moderationStatus, Instant createdAt) {}

    public record ReviewedCourse(UUID courseId, long reviewCount) {}

    public record RatingSummary(UUID courseId, long reviewCount, BigDecimal averageRating) {}
}
