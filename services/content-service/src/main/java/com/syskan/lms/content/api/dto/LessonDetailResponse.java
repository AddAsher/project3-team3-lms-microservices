package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.LessonType;
import java.util.UUID;

/** One lesson with its course and its text (GET /lessons/{id}; used for AI quiz drafting). */
public record LessonDetailResponse(UUID id, UUID moduleId, UUID courseId, String title, LessonType lessonType,
        String description, String resourceUrl, Integer durationMinutes, int position, boolean required,
        String bodyText) {
}
