package com.syskan.lms.notification.application;

import java.sql.Timestamp;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Turns other services' events into notifications (HLD Flow C). Each event is applied once: its id goes into
 * {@code processed_events} in the same transaction as its notifications, so a redelivered event does nothing
 * and a failed one is retried whole.
 *
 * <p>Messages name the course when its title is known. It comes from the course events, so it is missing for
 * a course published before they carried it.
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
        notify(event, learnerId, "ENROLLMENT",
                "Your enrolment%s is confirmed. You can start learning now.".formatted(inCourse(courseId)));
    }

    @Transactional
    public void enrolmentRejected(SourceEvent event, UUID learnerId, UUID courseId, String reason) {
        if (alreadyProcessed(event)) return;
        String message = "VALIDATION_TIMEOUT".equals(reason)
                ? "Your enrolment%s could not be confirmed in time. Please try again."
                : "Your enrolment%s was not accepted because the course is not available.";
        notify(event, learnerId, "ENROLLMENT_REJECTED", message.formatted(inCourse(courseId)));
    }

    @Transactional
    public void enrolmentCompleted(SourceEvent event, UUID learnerId, UUID courseId) {
        if (alreadyProcessed(event)) return;
        removeLearner(courseId, learnerId);
        notify(event, learnerId, "COURSE_COMPLETION", "You completed %s. Well done! You can now review it."
                .formatted(title(courseId).orElse("a course")));
    }

    /** The learner withdrew themselves, so there is nothing to tell them. */
    @Transactional
    public void enrolmentWithdrawn(SourceEvent event, UUID learnerId, UUID courseId) {
        if (alreadyProcessed(event)) return;
        removeLearner(courseId, learnerId);
    }

    /** @param courseId the assessment's course, or null if the event has none */
    @Transactional
    public void assessmentGraded(SourceEvent event, UUID learnerId, UUID courseId, int score, int maximumScore,
            boolean passed) {
        if (alreadyProcessed(event)) return;
        notify(event, learnerId, "ASSESSMENT", "Your assessment%s was graded: %d/%d (%s)."
                .formatted(inCourse(courseId), score, maximumScore, passed ? "passed" : "not passed"));
    }

    /** @param title the course's name, or null if the event has none */
    @Transactional
    public void coursePublished(SourceEvent event, UUID courseId, UUID trainerId, String title) {
        if (alreadyProcessed(event)) return;
        jdbc.update("""
                INSERT INTO course_trainer (course_id, trainer_id, title) VALUES (?, ?, ?)
                ON CONFLICT (course_id) DO UPDATE SET trainer_id = EXCLUDED.trainer_id,
                    title = COALESCE(EXCLUDED.title, course_trainer.title)
                """, courseId, trainerId, title);
    }

    /**
     * Tells every learner still taking the course (FR-018).
     *
     * @param title the course's name, or null if the event has none
     */
    @Transactional
    public void courseArchived(SourceEvent event, UUID courseId, String title) {
        if (alreadyProcessed(event)) return;
        String message = Optional.ofNullable(title).or(() -> title(courseId))
                .map(name -> name + ", which you are enrolled in, was archived.")
                .orElse("A course you are enrolled in was archived.");
        jdbc.queryForList("SELECT learner_id FROM course_learner WHERE course_id = ?", UUID.class, courseId)
                .forEach(learner -> notify(event, learner, "COURSE_ARCHIVED", message));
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
        notify(event, trainer.getFirst(), "REVIEW", "A learner left a %d-star review on %s."
                .formatted(rating, title(courseId).orElse("one of your courses")));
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

    private Optional<String> title(UUID courseId) {
        return jdbc.queryForList("SELECT title FROM course_trainer WHERE course_id = ? AND title IS NOT NULL",
                String.class, courseId).stream().findFirst();
    }

    private String inCourse(UUID courseId) {
        return title(courseId).map(title -> " in " + title).orElse("");
    }

    private void removeLearner(UUID courseId, UUID learnerId) {
        jdbc.update("DELETE FROM course_learner WHERE course_id = ? AND learner_id = ?", courseId, learnerId);
    }

    private void notify(SourceEvent event, UUID recipientId, String type, String message) {
        jdbc.update("INSERT INTO notifications (id, recipient_id, type, message, created_at) VALUES (?, ?, ?, ?, ?)",
                UUID.randomUUID(), recipientId, type, message, Timestamp.from(event.occurredAt()));
    }
}
