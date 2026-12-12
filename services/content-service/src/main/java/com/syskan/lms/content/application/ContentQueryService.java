package com.syskan.lms.content.application;

import com.syskan.lms.content.common.NotFoundException;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.infrastructure.CourseModuleRepository;
import com.syskan.lms.content.infrastructure.LessonRepository;
import com.syskan.lms.content.security.Caller;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Read use cases: the course outline and a single lesson. */
@Service
@Transactional(readOnly = true)
public class ContentQueryService {

    private final CourseAccess access;
    private final CourseModuleRepository modules;
    private final LessonRepository lessons;

    public ContentQueryService(CourseAccess access, CourseModuleRepository modules, LessonRepository lessons) {
        this.access = access;
        this.modules = modules;
        this.lessons = lessons;
    }

    public CourseOutline getOutline(UUID courseId, Caller caller) {
        return outlineOf(access.forReading(courseId, caller));
    }

    public LessonDetail getLesson(UUID lessonId, Caller caller) {
        Lesson lesson = lessons.findById(lessonId).orElseThrow(() -> lessonNotFound(lessonId));
        CourseModule module = modules.getReferenceById(lesson.getModuleId());
        CourseRef course = access.forReading(module.getCourseId(), caller);
        return new LessonDetail(lesson, course.getCourseId());
    }

    /** Builds the outline of a course the caller has already been checked against. */
    public CourseOutline outlineOf(CourseRef course) {
        List<CourseModule> ordered = modules.findByCourseIdOrderByPosition(course.getCourseId());
        List<UUID> moduleIds = ordered.stream().map(CourseModule::getId).toList();
        Map<UUID, List<Lesson>> byModule = lessons.findByModuleIdInOrderByPosition(moduleIds).stream()
                .collect(Collectors.groupingBy(Lesson::getModuleId));
        return new CourseOutline(course, ordered, byModule);
    }

    static NotFoundException lessonNotFound(UUID lessonId) {
        return new NotFoundException("LESSON_NOT_FOUND", "Lesson " + lessonId + " not found");
    }
}
