package com.syskan.lms.review.application;

import com.syskan.lms.review.common.ConflictException;
import com.syskan.lms.review.common.ForbiddenException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
public class ReviewSubmission {
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public ReviewSubmission(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    @Transactional
    public CreatedReview submit(UUID enrolmentId, UUID learnerId, int rating, String comment) {
        UUID courseId = jdbc.query("""
                SELECT course_id FROM eligibility_projection WHERE enrolment_id = ? AND learner_id = ?
                """, (row, index) -> row.getObject("course_id", UUID.class), enrolmentId, learnerId)
                .stream().findFirst().orElseThrow(() -> new ForbiddenException("Enrolment is not eligible for review"));

        UUID reviewId = UUID.randomUUID();
        Instant createdAt = Instant.now();
        int inserted = jdbc.update("""
                INSERT INTO reviews (id, enrolment_id, rating, comment, created_at)
                VALUES (?, ?, ?, ?, ?) ON CONFLICT (enrolment_id) DO NOTHING
                """, reviewId, enrolmentId, rating, comment, Timestamp.from(createdAt));
        if (inserted == 0) {
            throw new ConflictException("This enrolment already has a review");
        }

        UUID eventId = UUID.randomUUID();
        Map<String, Object> envelope = new LinkedHashMap<>();
        envelope.put("eventId", eventId);
        envelope.put("eventType", "ReviewCreated");
        envelope.put("schemaVersion", 1);
        envelope.put("occurredAt", createdAt.toString());
        envelope.put("traceId", MDC.get("traceId"));
        envelope.put("payload", Map.of("reviewId", reviewId, "enrolmentId", enrolmentId,
                "learnerId", learnerId, "courseId", courseId, "rating", rating));
        // Commit the review and its event together. The relay publishes only after this transaction commits.
        jdbc.update("INSERT INTO review_outbox (id, course_id, body) VALUES (?, ?, ?::jsonb)",
                eventId, courseId, json.writeValueAsString(envelope));
        return new CreatedReview(reviewId, enrolmentId, learnerId, courseId, rating, comment, createdAt);
    }

    @Transactional(readOnly = true)
    public List<CompletedEnrolment> completedEnrolments(UUID learnerId) {
        return jdbc.query("""
                SELECT enrolment_id, course_id FROM eligibility_projection
                WHERE learner_id = ? ORDER BY completed_at DESC, enrolment_id
                """, (row, index) -> new CompletedEnrolment(row.getObject("enrolment_id", UUID.class),
                row.getObject("course_id", UUID.class)), learnerId);
    }

    public record CompletedEnrolment(UUID id, UUID courseId) {}

    public record CreatedReview(UUID id, UUID enrolmentId, UUID learnerId, UUID courseId,
            int rating, String comment, Instant createdAt) {}
}
