package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import java.io.Serializable;
import java.time.Instant;
import java.util.UUID;

/** Local projection of a learner's enrolment, built from lms.enrolment.events. */
@Entity
@Table(name = "course_enrolment")
@IdClass(CourseEnrolment.Key.class)
public class CourseEnrolment {

    @Id
    @Column(name = "course_id")
    private UUID courseId;

    @Id
    @Column(name = "learner_id")
    private UUID learnerId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false)
    private EnrolmentStatus status;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected CourseEnrolment() {
    }

    public CourseEnrolment(UUID courseId, UUID learnerId, EnrolmentStatus status, Instant updatedAt) {
        this.courseId = courseId;
        this.learnerId = learnerId;
        this.status = status;
        this.updatedAt = updatedAt;
    }

    public UUID getCourseId() {
        return courseId;
    }

    public EnrolmentStatus getStatus() {
        return status;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    /** Composite key (course, learner). */
    public record Key(UUID courseId, UUID learnerId) implements Serializable {
    }
}
