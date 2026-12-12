package com.syskan.lms.content.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.util.UUID;

/** A lesson inside a module. Required lessons count towards course completion (FR-010). */
@Entity
@Table(name = "lesson")
public class Lesson extends AuditedEntity implements Positioned {

    @Id
    private UUID id;

    @Column(name = "module_id", nullable = false, updatable = false)
    private UUID moduleId;

    @Column(nullable = false)
    private int position;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(name = "body_text", nullable = false, columnDefinition = "text")
    private String bodyText;

    @Column(nullable = false)
    private boolean required;

    protected Lesson() {
    }

    public Lesson(UUID moduleId, int position, String title, String bodyText, boolean required, UUID createdBy) {
        super(createdBy);
        this.id = UUID.randomUUID();
        this.moduleId = moduleId;
        this.position = position;
        this.title = title;
        this.bodyText = bodyText;
        this.required = required;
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

    public String getBodyText() {
        return bodyText;
    }

    public boolean isRequired() {
        return required;
    }
}
