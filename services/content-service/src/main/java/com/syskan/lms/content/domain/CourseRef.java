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
 * Local copy of a course, kept in step with lms.course.events. content-service never writes
 * course data of its own here; it only reads status and owner for its access rules.
 */
@Entity
@Table(name = "course_ref")
public class CourseRef extends AuditedEntity {

    @Id
    @Column(name = "course_id")
    private UUID courseId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private CourseStatus status;

    @Column(name = "trainer_id")
    private UUID trainerId;

    @Column(name = "synced_at", nullable = false)
    private Instant syncedAt;

    protected CourseRef() {
    }

    public CourseRef(UUID courseId, CourseStatus status, UUID trainerId, Instant syncedAt) {
        this.courseId = courseId;
        this.status = status;
        this.trainerId = trainerId;
        this.syncedAt = syncedAt;
    }

    public UUID getCourseId() {
        return courseId;
    }

    public CourseStatus getStatus() {
        return status;
    }

    public UUID getTrainerId() {
        return trainerId;
    }

    public boolean isArchived() {
        return status == CourseStatus.ARCHIVED;
    }

    public boolean isOwnedBy(UUID userId) {
        return trainerId != null && trainerId.equals(userId);
    }
}
