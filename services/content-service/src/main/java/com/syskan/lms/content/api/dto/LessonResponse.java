package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.LessonType;
import java.util.UUID;

/** A lesson as P2's frontend Lesson type sees it. */
public record LessonResponse(UUID id, UUID moduleId, String title, LessonType lessonType, String description,
        String resourceUrl, Integer durationMinutes, int position, boolean required) {
}
