package com.syskan.lms.content.api.dto;

import java.util.List;
import java.util.UUID;

/** A module with its lessons, as P2's frontend CourseModule type sees it. */
public record ModuleResponse(UUID id, UUID courseId, String title, String description, int position,
        List<LessonResponse> lessons) {
}
