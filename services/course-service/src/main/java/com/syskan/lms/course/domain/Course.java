package com.syskan.lms.course.domain;

import com.syskan.lms.course.common.ConflictException;
import jakarta.persistence.*;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "courses")
public class Course {
    public enum Status { DRAFT, PUBLISHED, ARCHIVED }

    @Id private UUID id;
    private UUID trainerId;
    private UUID categoryId;
    private String title;
    private String description;
    private String level;
    @Enumerated(EnumType.STRING) private Status status;
    private Instant publishedAt;
    @Version private long version;

    protected Course() {}

    public Course(UUID trainerId, UUID categoryId, String title, String description, String level) {
        this.id = UUID.randomUUID();
        this.trainerId = trainerId;
        this.status = Status.DRAFT;
        edit(categoryId, title, description, level);
    }

    public void edit(UUID categoryId, String title, String description, String level) {
        if (status != Status.DRAFT) {
            throw new ConflictException("Only draft courses can be edited");
        }
        this.categoryId = categoryId;
        this.title = title;
        this.description = description;
        this.level = level;
    }

    public void publish() {
        transition(Status.DRAFT, Status.PUBLISHED);
        publishedAt = Instant.now();
    }

    public void archive() {
        transition(Status.PUBLISHED, Status.ARCHIVED);
    }

    private void transition(Status expected, Status next) {
        if (status != expected) {
            throw new ConflictException("Cannot move a course from " + status + " to " + next);
        }
        status = next;
    }

    public UUID getId() { return id; }
    public UUID getTrainerId() { return trainerId; }
    public UUID getCategoryId() { return categoryId; }
    public String getTitle() { return title; }
    public String getDescription() { return description; }
    public String getLevel() { return level; }
    public Status getStatus() { return status; }
    public Instant getPublishedAt() { return publishedAt; }
}
