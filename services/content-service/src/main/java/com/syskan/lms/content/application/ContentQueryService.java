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

/** Read use cases: the course outline and a single lesson. Deleted modules and lessons are hidden. */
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
        Lesson lesson = findLesson(lessonId);
        CourseModule module = findModule(lesson.getModuleId());
        CourseRef course = access.forReading(module.getCourseId(), caller);
        return new LessonDetail(lesson, course.getCourseId());
    }

    /** The outline of a course the caller has already been checked against. */
    public CourseOutline outlineOf(CourseRef course) {
        List<CourseModule> ordered = modules.findByCourseIdAndActiveTrueOrderByPosition(course.getCourseId());
        return new CourseOutline(course, ordered, lessonsByModule(ordered));
    }

    /** Every active lesson of the course, in outline order (module position, then lesson position). */
    public List<Lesson> courseLessons(UUID courseId) {
        List<CourseModule> ordered = modules.findByCourseIdAndActiveTrueOrderByPosition(courseId);
        Map<UUID, List<Lesson>> byModule = lessonsByModule(ordered);
        return ordered.stream().flatMap(m -> byModule.getOrDefault(m.getId(), List.of()).stream()).toList();
    }

    private Map<UUID, List<Lesson>> lessonsByModule(List<CourseModule> ordered) {
        return lessons
                .findByModuleIdInAndActiveTrueOrderByPosition(ordered.stream().map(CourseModule::getId).toList())
                .stream()
                .collect(Collectors.groupingBy(Lesson::getModuleId));
    }

    public CourseModule findModule(UUID moduleId) {
        return modules.findByIdAndActiveTrue(moduleId)
                .orElseThrow(() -> new NotFoundException("MODULE_NOT_FOUND", "Module " + moduleId + " not found"));
    }

    public Lesson findLesson(UUID lessonId) {
        return lessons.findByIdAndActiveTrue(lessonId)
                .orElseThrow(() -> new NotFoundException("LESSON_NOT_FOUND", "Lesson " + lessonId + " not found"));
    }
}
