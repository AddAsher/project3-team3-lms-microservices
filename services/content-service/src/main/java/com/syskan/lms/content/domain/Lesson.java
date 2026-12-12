package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/**
 * One lesson inside a module: a video, article, PDF or link (as in P2). Required lessons count
 * towards course completion (FR-010). {@code bodyText} is optional lesson text used for AI quiz
 * drafting (HLD §4.10).
 */
@Entity
@Table(name = "lesson")
public class Lesson extends AuditedEntity implements Positioned {

    /** The editable fields of a lesson, used for both "add" and "edit". */
    public record Details(String title, LessonType lessonType, String resourceUrl, Integer durationMinutes,
            String description, boolean required, String bodyText) {
    }

    @Id
    private UUID id;

    @Column(name = "module_id", nullable = false, updatable = false)
    private UUID moduleId;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false, length = 200)
    private String title;

    @Enumerated(EnumType.STRING)
    @Column(name = "lesson_type", nullable = false, length = 20)
    private LessonType lessonType;

    @Column(name = "resource_url", nullable = false, length = 1000)
    private String resourceUrl;

    @Column(name = "duration_minutes")
    private Integer durationMinutes;

    @Column(length = 2000)
    private String description;

    @Column(nullable = false)
    private boolean required;

    @Column(name = "body_text", columnDefinition = "text")
    private String bodyText;

    /** False once deleted. Deleted lessons are kept so learners' progress history stays intact. */
    @Column(name = "is_active", nullable = false)
    private boolean active = true;

    protected Lesson() {
    }

    public Lesson(UUID moduleId, int position, Details details, UUID createdBy) {
        super(createdBy);
        this.id = UUID.randomUUID();
        this.moduleId = moduleId;
        this.position = position;
        update(details);
    }

    /** Replaces every editable field. */
    public void update(Details details) {
        this.title = details.title();
        this.lessonType = details.lessonType();
        this.resourceUrl = details.resourceUrl();
        this.durationMinutes = details.durationMinutes();
        this.description = details.description();
        this.required = details.required();
        this.bodyText = details.bodyText();
    }

    public void deactivate() {
        this.active = false;
    }

    @Override
    public UUID getId() {
        return id;
    }

    public UUID getModuleId() {
        return moduleId;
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

    public LessonType getLessonType() {
        return lessonType;
    }

    public String getResourceUrl() {
        return resourceUrl;
    }

    public Integer getDurationMinutes() {
        return durationMinutes;
    }

    public String getDescription() {
        return description;
    }

    public boolean isRequired() {
        return required;
    }

    public String getBodyText() {
        return bodyText;
    }

    public boolean isActive() {
        return active;
    }
}
