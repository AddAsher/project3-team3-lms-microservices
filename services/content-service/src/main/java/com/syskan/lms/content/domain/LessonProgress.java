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
 * One learner's progress on one lesson (FR-010). Same rules as P2: any status can be set at any
 * time. {@code completedAt} is stamped when the lesson becomes COMPLETED, kept if it is completed
 * again, and cleared when the learner moves it back.
 */
@Entity
@Table(name = "lesson_progress")
public class LessonProgress extends AuditedEntity {

    /** What a status change did. */
    public enum Outcome {
        /** Same status as before; nothing changed. */
        UNCHANGED,
        /** The lesson just became COMPLETED. */
        COMPLETED,
        /** Any other change, including moving back from COMPLETED. */
        CHANGED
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

    /** Sets the status at time {@code now}. */
    public Outcome changeStatus(ProgressStatus target, Instant now) {
        if (status == target) {
            return Outcome.UNCHANGED;
        }
        status = target;
        if (target == ProgressStatus.COMPLETED) {
            completedAt = now;
            return Outcome.COMPLETED;
        }
        completedAt = null;
        return Outcome.CHANGED;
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
