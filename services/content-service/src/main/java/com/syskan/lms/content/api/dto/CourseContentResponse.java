package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.CourseStatus;
import java.util.List;
import java.util.UUID;

public record CourseContentResponse(UUID courseId, CourseStatus courseStatus, List<ModuleOutline> modules) {

    public record ModuleOutline(UUID id, int position, String title, List<LessonSummary> lessons) {
    }

    public record LessonSummary(UUID id, int position, String title, boolean required) {
    }
}
