package com.syskan.lms.content.application;

import com.syskan.lms.content.common.BadRequestException;
import com.syskan.lms.content.common.NotFoundException;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.Ordering;
import com.syskan.lms.content.domain.Positioned;
import com.syskan.lms.content.infrastructure.CourseModuleRepository;
import com.syskan.lms.content.infrastructure.LessonRepository;
import com.syskan.lms.content.security.Caller;
import java.util.List;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Authoring use cases (FR-009): add modules and lessons, and reorder them.
 *
 * <p>Each change first locks the course row ({@link CourseAccess#forAuthoring}), so concurrent
 * changes to one course run one at a time and positions stay 1..n.
 */
@Service
@Transactional
public class ContentAuthoringService {

    private final CourseAccess access;
    private final CourseModuleRepository modules;
    private final LessonRepository lessons;
    private final ContentQueryService queries;

    public ContentAuthoringService(CourseAccess access, CourseModuleRepository modules, LessonRepository lessons,
            ContentQueryService queries) {
        this.access = access;
        this.modules = modules;
        this.lessons = lessons;
        this.queries = queries;
    }

    public CourseModule createModule(UUID courseId, String title, Caller caller) {
        access.forAuthoring(courseId, caller);
        int position = Ordering.nextPosition(modules.countByCourseId(courseId));
        return modules.save(new CourseModule(courseId, position, title, caller.userId()));
    }

    public LessonDetail createLesson(UUID moduleId, String title, String bodyText, boolean required, Caller caller) {
        CourseModule module = findModule(moduleId);
        access.forAuthoring(module.getCourseId(), caller);
        int position = Ordering.nextPosition(lessons.countByModuleId(moduleId));
        Lesson lesson = lessons.save(new Lesson(moduleId, position, title, bodyText, required, caller.userId()));
        return new LessonDetail(lesson, module.getCourseId());
    }

    public CourseOutline moveModule(UUID moduleId, int position, Caller caller) {
        CourseModule module = findModule(moduleId);
        CourseRef course = access.forAuthoring(module.getCourseId(), caller);
        move(modules.findByCourseIdOrderByPosition(course.getCourseId()), moduleId, position);
        modules.flush();
        return queries.outlineOf(course);
    }

    public CourseOutline moveLesson(UUID lessonId, int position, Caller caller) {
        Lesson lesson = lessons.findById(lessonId).orElseThrow(() -> ContentQueryService.lessonNotFound(lessonId));
        CourseModule module = findModule(lesson.getModuleId());
        CourseRef course = access.forAuthoring(module.getCourseId(), caller);
        move(lessons.findByModuleIdOrderByPosition(module.getId()), lessonId, position);
        lessons.flush();
        return queries.outlineOf(course);
    }

    private CourseModule findModule(UUID moduleId) {
        return modules.findById(moduleId)
                .orElseThrow(() -> new NotFoundException("MODULE_NOT_FOUND", "Module " + moduleId + " not found"));
    }

    private static <T extends Positioned> void move(List<T> siblings, UUID id, int position) {
        try {
            Ordering.moveTo(siblings, id, position);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("VALIDATION_FAILED", e.getMessage());
        }
    }
}
