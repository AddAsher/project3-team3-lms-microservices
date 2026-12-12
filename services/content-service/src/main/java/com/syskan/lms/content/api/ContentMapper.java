package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.CourseCompletionResponse;
import com.syskan.lms.content.api.dto.LessonDetailResponse;
import com.syskan.lms.content.api.dto.LessonProgressResponse;
import com.syskan.lms.content.api.dto.LessonResponse;
import com.syskan.lms.content.api.dto.ModuleResponse;
import com.syskan.lms.content.application.CourseOutline;
import com.syskan.lms.content.application.LessonDetail;
import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.LessonProgress;
import java.util.List;

/** Maps application results to the response bodies in contracts/openapi/content-service.yaml. */
final class ContentMapper {

    private ContentMapper() {
    }

    static ModuleResponse toResponse(CourseModule m, List<Lesson> lessons) {
        return new ModuleResponse(m.getId(), m.getCourseId(), m.getTitle(), m.getDescription(), m.getPosition(),
                lessons.stream().map(ContentMapper::toResponse).toList());
    }

    static List<ModuleResponse> toResponse(CourseOutline outline) {
        return outline.modules().stream().map(m -> toResponse(m, outline.lessonsOf(m.getId()))).toList();
    }

    static LessonResponse toResponse(Lesson l) {
        return new LessonResponse(l.getId(), l.getModuleId(), l.getTitle(), l.getLessonType(), l.getDescription(),
                l.getResourceUrl(), l.getDurationMinutes(), l.getPosition(), l.isRequired());
    }

    static LessonDetailResponse toDetail(LessonDetail detail) {
        Lesson l = detail.lesson();
        return new LessonDetailResponse(l.getId(), l.getModuleId(), detail.courseId(), l.getTitle(),
                l.getLessonType(), l.getDescription(), l.getResourceUrl(), l.getDurationMinutes(), l.getPosition(),
                l.isRequired(), l.getBodyText());
    }

    static LessonProgressResponse toResponse(LessonProgress p) {
        return new LessonProgressResponse(p.getLessonId(), p.getLearnerId(), p.getStatus(), p.getCompletedAt());
    }

    static CourseCompletionResponse toResponse(CourseCompletion c) {
        return new CourseCompletionResponse(c.courseId(), c.requiredLessons(), c.completedRequiredLessons(),
                c.percentComplete(), c.courseCompleted(), c.completedAt());
    }
}
