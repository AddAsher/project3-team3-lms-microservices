package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A module of a course: an ordered group of lessons. */
@Entity
@Table(name = "course_module")
public class CourseModule extends AuditedEntity implements Positioned {

    @Id
    private UUID id;

    @Column(name = "course_id", nullable = false, updatable = false)
    private UUID courseId;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false, length = 200)
    private String title;

    protected CourseModule() {
    }

    public CourseModule(UUID courseId, int position, String title, UUID createdBy) {
        super(createdBy);
        this.id = UUID.randomUUID();
        this.courseId = courseId;
        this.position = position;
        this.title = title;
    }

    @Override
    public UUID getId() {
        return id;
    }

    public UUID getCourseId() {
        return courseId;
    }

    @Override
    public int getPosition() {
        return position;
    }

    @Override
    public void setPosition(int position) {
        this.position = position;
    }

    public String getTitle() {
        return title;
    }
}
