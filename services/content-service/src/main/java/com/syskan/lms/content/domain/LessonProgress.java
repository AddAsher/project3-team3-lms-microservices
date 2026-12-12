package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

/**
 * One learner's progress on one lesson (FR-010).
 *
 * <p>Rules: a lesson can be started and completed; completing it again changes nothing;
 * once completed it cannot go back to in progress.
 */
@Entity
@Table(name = "lesson_progress")
public class LessonProgress extends AuditedEntity {

    /** What a requested status change did. */
    public enum Outcome {
        /** Nothing changed, for example completing an already completed lesson. */
        UNCHANGED,
        /** The lesson moved to IN_PROGRESS. */
        STARTED,
        /** The lesson moved to COMPLETED just now. */
        COMPLETED,
        /** Refused: the lesson is already completed and cannot go back. */
        REJECTED
    }

    @Id
    private UUID id;

    @Column(name = "learner_id", nullable = false, updatable = false)
    private UUID learnerId;

    @Column(name = "lesson_id", nullable = false, updatable = false)
    private UUID lessonId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private ProgressStatus status;

    @Column(name = "completed_at")
    private Instant completedAt;

    protected LessonProgress() {
    }

    /** A fresh, NOT_STARTED record for this learner and lesson. */
    public LessonProgress(UUID learnerId, UUID lessonId) {
        super(learnerId);
        this.id = UUID.randomUUID();
        this.learnerId = learnerId;
        this.lessonId = lessonId;
        this.status = ProgressStatus.NOT_STARTED;
    }

    /** Applies a requested status at time {@code now}. Only IN_PROGRESS and COMPLETED can be requested. */
    public Outcome moveTo(ProgressStatus target, Instant now) {
        if (target == ProgressStatus.NOT_STARTED) {
            throw new IllegalArgumentException("NOT_STARTED cannot be requested");
        }
        if (status == target) {
            return Outcome.UNCHANGED;
        }
        if (status == ProgressStatus.COMPLETED) {
            return Outcome.REJECTED;
        }
        status = target;
        if (target == ProgressStatus.COMPLETED) {
            completedAt = now;
            return Outcome.COMPLETED;
        }
        return Outcome.STARTED;
    }

    public UUID getId() {
        return id;
    }

    public UUID getLearnerId() {
        return learnerId;
    }

    public UUID getLessonId() {
        return lessonId;
    }

    public ProgressStatus getStatus() {
        return status;
    }

    public Instant getCompletedAt() {
        return completedAt;
    }
}
