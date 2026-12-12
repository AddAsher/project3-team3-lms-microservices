package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A module (section) of a course, e.g. "Java Basics": an ordered group of lessons. */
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

    @Column(length = 2000)
    private String description;

    /** False once deleted. Deleted modules are kept so learners' progress history stays intact. */
    @Column(name = "is_active", nullable = false)
    private boolean active = true;

    protected CourseModule() {
    }

    public CourseModule(UUID courseId, int position, String title, String description, UUID createdBy) {
        super(createdBy);
        this.id = UUID.randomUUID();
        this.courseId = courseId;
        this.position = position;
        this.title = title;
        this.description = description;
    }

    public void rename(String title, String description) {
        this.title = title;
        this.description = description;
    }

    public void deactivate() {
        this.active = false;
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

    public String getDescription() {
        return description;
    }

    public boolean isActive() {
        return active;
    }
}
