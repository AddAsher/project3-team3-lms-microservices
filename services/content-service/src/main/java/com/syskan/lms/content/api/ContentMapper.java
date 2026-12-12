package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.CourseContentResponse;
import com.syskan.lms.content.api.dto.LessonResponse;
import com.syskan.lms.content.api.dto.ModuleResponse;
import com.syskan.lms.content.application.CourseOutline;
import com.syskan.lms.content.application.LessonDetail;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.Lesson;

/** Maps application results to the response bodies in contracts/openapi/content-service.yaml. */
final class ContentMapper {

    private ContentMapper() {
    }

    static ModuleResponse toResponse(CourseModule m) {
        return new ModuleResponse(m.getId(), m.getCourseId(), m.getPosition(), m.getTitle(),
                m.getCreatedAt(), m.getUpdatedAt());
    }

    static LessonResponse toResponse(LessonDetail detail) {
        Lesson l = detail.lesson();
        return new LessonResponse(l.getId(), l.getModuleId(), detail.courseId(), l.getPosition(), l.getTitle(),
                l.getBodyText(), l.isRequired(), l.getCreatedAt(), l.getUpdatedAt());
    }

    static CourseContentResponse toResponse(CourseOutline outline) {
        var modules = outline.modules().stream()
                .map(m -> new CourseContentResponse.ModuleOutline(m.getId(), m.getPosition(), m.getTitle(),
                        outline.lessonsOf(m.getId()).stream()
                                .map(l -> new CourseContentResponse.LessonSummary(
                                        l.getId(), l.getPosition(), l.getTitle(), l.isRequired()))
                                .toList()))
                .toList();
        return new CourseContentResponse(outline.course().getCourseId(), outline.course().getStatus(), modules);
    }
}
