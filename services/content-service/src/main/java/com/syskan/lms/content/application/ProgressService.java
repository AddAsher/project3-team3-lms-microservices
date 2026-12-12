package com.syskan.lms.content.application;

import com.syskan.lms.content.common.ConflictException;
import com.syskan.lms.content.domain.ContentEvents;
import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.LessonProgress;
import com.syskan.lms.content.domain.ProgressStatus;
import com.syskan.lms.content.infrastructure.CourseModuleRepository;
import com.syskan.lms.content.infrastructure.LessonProgressRepository;
import com.syskan.lms.content.infrastructure.LessonRepository;
import com.syskan.lms.content.infrastructure.OutboxWriter;
import com.syskan.lms.content.security.Caller;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Lesson progress and course completion (FR-010).
 *
 * <p>Completing a lesson writes {@code LessonCompleted} to the outbox. If that was the last
 * required lesson, it also writes {@code CourseCompleted}. Both are in the same transaction as
 * the progress change. Repeating a completion writes nothing.
 */
@Service
@Transactional
public class ProgressService {

    private final CourseAccess access;
    private final CourseModuleRepository modules;
    private final LessonRepository lessons;
    private final LessonProgressRepository progress;
    private final OutboxWriter outbox;
    private final Clock clock;

    public ProgressService(CourseAccess access, CourseModuleRepository modules, LessonRepository lessons,
            LessonProgressRepository progress, OutboxWriter outbox) {
        this.access = access;
        this.modules = modules;
        this.lessons = lessons;
        this.progress = progress;
        this.outbox = outbox;
        this.clock = Clock.systemUTC();
    }

    public ProgressResult record(UUID lessonId, ProgressStatus target, Caller caller) {
        Lesson lesson = lessons.findById(lessonId).orElseThrow(() -> ContentQueryService.lessonNotFound(lessonId));
        CourseModule module = modules.getReferenceById(lesson.getModuleId());
        CourseRef course = access.forStudy(module.getCourseId(), caller);
        UUID learner = caller.userId();

        LessonProgress record = progress.findByLearnerIdAndLessonId(learner, lessonId)
                .orElseGet(() -> new LessonProgress(learner, lessonId));
        LessonProgress.Outcome outcome = record.moveTo(target, clock.instant());
        if (outcome == LessonProgress.Outcome.REJECTED) {
            throw new ConflictException("PROGRESS_ALREADY_COMPLETED", "The lesson is already completed");
        }
        if (outcome != LessonProgress.Outcome.UNCHANGED) {
            record = progress.save(record);
        }

        CourseCompletion completion = completionOf(course.getCourseId(), learner, courseLessons(course.getCourseId()));
        if (outcome == LessonProgress.Outcome.COMPLETED) {
            publishCompletion(record, lesson, module, completion);
        }
        return new ProgressResult(record, completion);
    }

    @Transactional(readOnly = true)
    public CourseProgressView courseProgress(UUID courseId, Caller caller) {
        CourseRef course = access.forStudy(courseId, caller);
        List<Lesson> ordered = courseLessons(course.getCourseId());
        Map<UUID, LessonProgress> byLesson = progressOf(caller.userId(), ordered);
        return new CourseProgressView(caller.userId(),
                CourseCompletion.of(courseId, ordered, byLesson), ordered, byLesson);
    }

    private void publishCompletion(LessonProgress record, Lesson lesson, CourseModule module,
            CourseCompletion completion) {
        UUID learner = record.getLearnerId();
        String key = learner.toString();
        outbox.append("LessonProgress", record.getId(), ContentEvents.LessonCompleted.TYPE,
                ContentEvents.SCHEMA_VERSION, key,
                new ContentEvents.LessonCompleted(learner, module.getCourseId(), module.getId(), lesson.getId(),
                        lesson.isRequired(), record.getCompletedAt()));
        if (lesson.isRequired() && completion.courseCompleted()) {
            outbox.append("Course", module.getCourseId(), ContentEvents.CourseCompleted.TYPE,
                    ContentEvents.SCHEMA_VERSION, key,
                    new ContentEvents.CourseCompleted(learner, module.getCourseId(), completion.requiredLessons(),
                            completion.completedAt()));
        }
    }

    /** Every lesson of the course, in outline order (module position, then lesson position). */
    private List<Lesson> courseLessons(UUID courseId) {
        List<CourseModule> ordered = modules.findByCourseIdOrderByPosition(courseId);
        Map<UUID, List<Lesson>> byModule = lessons
                .findByModuleIdInOrderByPosition(ordered.stream().map(CourseModule::getId).toList()).stream()
                .collect(Collectors.groupingBy(Lesson::getModuleId));
        return ordered.stream().flatMap(m -> byModule.getOrDefault(m.getId(), List.of()).stream()).toList();
    }

    private CourseCompletion completionOf(UUID courseId, UUID learner, List<Lesson> courseLessons) {
        return CourseCompletion.of(courseId, courseLessons, progressOf(learner, courseLessons));
    }

    private Map<UUID, LessonProgress> progressOf(UUID learner, List<Lesson> courseLessons) {
        return progress.findByLearnerIdAndLessonIdIn(learner, courseLessons.stream().map(Lesson::getId).toList())
                .stream()
                .collect(Collectors.toMap(LessonProgress::getLessonId, Function.identity()));
    }
}
