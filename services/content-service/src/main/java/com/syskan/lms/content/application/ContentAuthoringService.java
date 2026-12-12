package com.syskan.lms.content.application;

import com.syskan.lms.content.common.BadRequestException;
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
 * Authoring use cases (FR-009, P2-BE-006): add, edit, delete and reorder modules and lessons.
 * Positions are always 1..n with no gaps. Deletes are soft (the row stays, inactive).
 *
 * <p>Each change first locks the course row ({@link CourseAccess#forAuthoring}), so concurrent
 * changes to one course run one at a time.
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

    // ---- Modules ----

    /** Adds a module at the end of the course. */
    public CourseModule addModule(UUID courseId, String title, String description, Caller caller) {
        access.forAuthoring(courseId, caller);
        int position = Ordering.nextPosition(modules.findByCourseIdAndActiveTrueOrderByPosition(courseId).size());
        return modules.save(new CourseModule(courseId, position, title.trim(), description, caller.userId()));
    }

    public ModuleWithLessons updateModule(UUID moduleId, String title, String description, Caller caller) {
        CourseModule module = moduleToEdit(moduleId, caller);
        module.rename(title.trim(), description);
        return new ModuleWithLessons(module, lessons.findByModuleIdAndActiveTrueOrderByPosition(moduleId));
    }

    /** Soft-deletes a module and its lessons, then closes the gap in the course's order. */
    public void deleteModule(UUID moduleId, Caller caller) {
        CourseModule module = moduleToEdit(moduleId, caller);
        lessons.findByModuleIdAndActiveTrueOrderByPosition(moduleId).forEach(Lesson::deactivate);
        module.deactivate();
        modules.flush();
        Ordering.renumber(modules.findByCourseIdAndActiveTrueOrderByPosition(module.getCourseId()));
    }

    /** Puts the course's modules in the given order. The ids must be exactly the active modules. */
    public CourseOutline reorderModules(UUID courseId, List<UUID> orderedIds, Caller caller) {
        CourseRef course = access.forAuthoring(courseId, caller);
        arrange(modules.findByCourseIdAndActiveTrueOrderByPosition(courseId), orderedIds, "module");
        modules.flush();
        return queries.outlineOf(course);
    }

    // ---- Lessons ----

    /** Adds a lesson at the end of the module. */
    public LessonDetail addLesson(UUID moduleId, Lesson.Details details, Caller caller) {
        CourseModule module = moduleToEdit(moduleId, caller);
        int position = Ordering.nextPosition(lessons.findByModuleIdAndActiveTrueOrderByPosition(moduleId).size());
        Lesson lesson = lessons.save(new Lesson(moduleId, position, details, caller.userId()));
        return new LessonDetail(lesson, module.getCourseId());
    }

    public LessonDetail updateLesson(UUID lessonId, Lesson.Details details, Caller caller) {
        Lesson lesson = queries.findLesson(lessonId);
        CourseModule module = moduleToEdit(lesson.getModuleId(), caller);
        lesson.update(details);
        return new LessonDetail(lesson, module.getCourseId());
    }

    /** Soft-deletes a lesson, then closes the gap in the module's order. */
    public void deleteLesson(UUID lessonId, Caller caller) {
        Lesson lesson = queries.findLesson(lessonId);
        moduleToEdit(lesson.getModuleId(), caller);
        lesson.deactivate();
        lessons.flush();
        Ordering.renumber(lessons.findByModuleIdAndActiveTrueOrderByPosition(lesson.getModuleId()));
    }

    /** Puts a module's lessons in the given order. The ids must be exactly the module's active lessons. */
    public List<Lesson> reorderLessons(UUID moduleId, List<UUID> orderedIds, Caller caller) {
        moduleToEdit(moduleId, caller);
        List<Lesson> ordered = arrange(lessons.findByModuleIdAndActiveTrueOrderByPosition(moduleId), orderedIds,
                "lesson");
        lessons.flush();
        return ordered;
    }

    // ---- Helpers ----

    /** The active module (404 if unknown), after checking the caller may edit its course. */
    private CourseModule moduleToEdit(UUID moduleId, Caller caller) {
        CourseModule module = queries.findModule(moduleId);
        access.forAuthoring(module.getCourseId(), caller);
        return module;
    }

    private static <T extends Positioned> List<T> arrange(List<T> items, List<UUID> orderedIds, String kind) {
        try {
            return Ordering.arrange(items, orderedIds);
        } catch (IllegalArgumentException e) {
            throw new BadRequestException("INVALID_ORDER", "ids must list every " + kind + " exactly once");
        }
    }
}
