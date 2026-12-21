package com.syskan.lms.notification.application;

import java.sql.Timestamp;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Turns other services' events into notifications (HLD Flow C). Each event is applied once: its id goes into
 * {@code processed_events} in the same transaction as its notifications, so a redelivered event does nothing
 * and a failed one is retried whole.
 *
 * <p>Messages don't name the course: the events carry only its id, and this service has no copy of titles.
 */
@Service
public class EventNotificationService {
    private final JdbcTemplate jdbc;

    public EventNotificationService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional
    public void enrolmentConfirmed(SourceEvent event, UUID learnerId, UUID courseId) {
        if (alreadyProcessed(event)) return;
        jdbc.update("INSERT INTO course_learner (course_id, learner_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
                courseId, learnerId);
        notify(event, learnerId, "ENROLLMENT", "Your enrolment is confirmed. You can start learning now.");
    }

    @Transactional
    public void enrolmentRejected(SourceEvent event, UUID learnerId, String reason) {
        if (alreadyProcessed(event)) return;
        notify(event, learnerId, "ENROLLMENT_REJECTED", "VALIDATION_TIMEOUT".equals(reason)
                ? "Your enrolment could not be confirmed in time. Please try again."
                : "Your enrolment was not accepted because the course is not available.");
    }

    @Transactional
    public void enrolmentCompleted(SourceEvent event, UUID learnerId, UUID courseId) {
        if (alreadyProcessed(event)) return;
        removeLearner(courseId, learnerId);
        notify(event, learnerId, "COURSE_COMPLETION", "You completed a course. Well done! You can now review it.");
    }

    /** The learner withdrew themselves, so there is nothing to tell them. */
    @Transactional
    public void enrolmentWithdrawn(SourceEvent event, UUID learnerId, UUID courseId) {
        if (alreadyProcessed(event)) return;
        removeLearner(courseId, learnerId);
    }

    @Transactional
    public void assessmentGraded(SourceEvent event, UUID learnerId, int score, int maximumScore, boolean passed) {
        if (alreadyProcessed(event)) return;
        notify(event, learnerId, "ASSESSMENT", "Your assessment was graded: %d/%d (%s)."
                .formatted(score, maximumScore, passed ? "passed" : "not passed"));
    }

    @Transactional
    public void coursePublished(SourceEvent event, UUID courseId, UUID trainerId) {
        if (alreadyProcessed(event)) return;
        jdbc.update("""
                INSERT INTO course_trainer (course_id, trainer_id) VALUES (?, ?)
                ON CONFLICT (course_id) DO UPDATE SET trainer_id = EXCLUDED.trainer_id
                """, courseId, trainerId);
    }

    /** Tells every learner still taking the course (FR-018). */
    @Transactional
    public void courseArchived(SourceEvent event, UUID courseId) {
        if (alreadyProcessed(event)) return;
        jdbc.queryForList("SELECT learner_id FROM course_learner WHERE course_id = ?", UUID.class, courseId)
                .forEach(learner -> notify(event, learner, "COURSE_ARCHIVED",
                        "A course you are enrolled in was archived."));
    }

    /**
     * Tells the course's trainer.
     *
     * @throws IllegalStateException if the course's CoursePublished event has not arrived yet: the record is
     *         retried and, if the trainer stays unknown, dead-lettered instead of silently dropped
     */
    @Transactional
    public void reviewCreated(SourceEvent event, UUID courseId, int rating) {
        if (alreadyProcessed(event)) return;
        List<UUID> trainer = jdbc.queryForList("SELECT trainer_id FROM course_trainer WHERE course_id = ?",
                UUID.class, courseId);
        if (trainer.isEmpty()) {
            throw new IllegalStateException("No trainer known yet for course " + courseId);
        }
        notify(event, trainer.getFirst(), "REVIEW",
                "A learner left a %d-star review on one of your courses.".formatted(rating));
    }

    @Transactional
    public void rolesChanged(SourceEvent event, UUID userId, List<String> oldRoles, List<String> newRoles) {
        if (alreadyProcessed(event)) return;
        notify(event, userId, "ACCOUNT", "Your account roles changed from %s to %s."
                .formatted(String.join(", ", oldRoles), String.join(", ", newRoles)));
    }

    @Transactional
    public void statusChanged(SourceEvent event, UUID userId, boolean active) {
        if (alreadyProcessed(event)) return;
        notify(event, userId, "ACCOUNT", "Your account was %s by an administrator."
                .formatted(active ? "activated" : "deactivated"));
    }

    private boolean alreadyProcessed(SourceEvent event) {
        return jdbc.update("""
                INSERT INTO processed_events (event_id, event_type) VALUES (?, ?)
                ON CONFLICT (event_id) DO NOTHING
                """, event.id(), event.type()) == 0;
    }

    private void removeLearner(UUID courseId, UUID learnerId) {
        jdbc.update("DELETE FROM course_learner WHERE course_id = ? AND learner_id = ?", courseId, learnerId);
    }

    private void notify(SourceEvent event, UUID recipientId, String type, String message) {
        jdbc.update("INSERT INTO notifications (id, recipient_id, type, message, created_at) VALUES (?, ?, ?, ?, ?)",
                UUID.randomUUID(), recipientId, type, message, Timestamp.from(event.occurredAt()));
    }
}
