package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.ContentEvents;
import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.CourseEnrolment;
import com.syskan.lms.content.domain.CourseRef;
import com.syskan.lms.content.domain.EnrolmentStatus;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.LessonProgress;
import com.syskan.lms.content.domain.ProgressStatus;
import com.syskan.lms.content.infrastructure.CourseEnrolmentRepository;
import com.syskan.lms.content.infrastructure.CourseRefRepository;
import com.syskan.lms.content.infrastructure.LessonProgressRepository;
import com.syskan.lms.content.infrastructure.OutboxWriter;
import com.syskan.lms.content.security.Caller;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Lesson progress and course completion (FR-010, P2-BE-009).
 *
 * <p>As in P2, a learner may set any status at any time. Each time a lesson becomes COMPLETED,
 * {@code LessonCompleted} is written to the outbox; if that makes every required lesson completed,
 * {@code CourseCompleted} is written too. Both are in the same transaction as the progress change.
 * Setting the same status again writes nothing.
 */
@Service
@Transactional
public class ProgressService {

    private final CourseAccess access;
    private final ContentQueryService content;
    private final LessonProgressRepository progress;
    private final OutboxWriter outbox;
    private final CourseEnrolmentRepository enrolments;
    private final CourseRefRepository courses;
    private final Clock clock;

    public ProgressService(CourseAccess access, ContentQueryService content, LessonProgressRepository progress,
            OutboxWriter outbox, CourseEnrolmentRepository enrolments, CourseRefRepository courses) {
        this.access = access;
        this.content = content;
        this.progress = progress;
        this.outbox = outbox;
        this.enrolments = enrolments;
        this.courses = courses;
        this.clock = Clock.systemUTC();
    }

    public ProgressResult record(UUID lessonId, ProgressStatus target, Caller caller) {
        Lesson lesson = content.findLesson(lessonId);
        CourseModule module = content.findModule(lesson.getModuleId());
        CourseRef course = access.forStudy(module.getCourseId(), caller);
        UUID learner = caller.userId();

        LessonProgress row = progress.findByLearnerIdAndLessonId(learner, lessonId)
                .orElseGet(() -> new LessonProgress(learner, lessonId));
        LessonProgress.Outcome outcome = row.changeStatus(target, clock.instant());
        if (outcome != LessonProgress.Outcome.UNCHANGED) {
            row = progress.save(row);
        }

        List<Lesson> lessons = content.courseLessons(course.getCourseId());
        CourseCompletion completion = CourseCompletion.of(course.getCourseId(), lessons, byLesson(learner, lessons));
        if (outcome == LessonProgress.Outcome.COMPLETED) {
            publishCompletion(row, lesson, module, completion);
        }
        return new ProgressResult(row, completion);
    }

    @Transactional(readOnly = true)
    public CourseProgressView courseProgress(UUID courseId, Caller caller) {
        CourseRef course = access.forStudy(courseId, caller);
        List<Lesson> lessons = content.courseLessons(course.getCourseId());
        Map<UUID, LessonProgress> rows = byLesson(caller.userId(), lessons);
        List<LessonProgress> inOrder = lessons.stream().map(l -> rows.get(l.getId())).filter(Objects::nonNull).toList();
        return new CourseProgressView(courseId, caller.userId(), CourseCompletion.of(courseId, lessons, rows), inOrder);
    }

    /**
     * The courses the learner may study (enrolment CONFIRMED or COMPLETED, from the local copy of
     * enrolment events), most recently changed enrolment first, each with the learner's completion.
     * An enrolment whose course content-service hasn't heard of yet is left out.
     */
    @Transactional(readOnly = true)
    public List<LearnerCourse> learnerCourses(Caller caller) {
        UUID learner = caller.userId();
        List<EnrolmentStatus> withAccess = List.of(EnrolmentStatus.CONFIRMED, EnrolmentStatus.COMPLETED);
        return enrolments.findByLearnerIdAndStatusInOrderByUpdatedAtDescCourseIdAsc(learner, withAccess).stream()
                .map(enrolment -> learnerCourse(learner, enrolment))
                .flatMap(Optional::stream)
                .toList();
    }

    private Optional<LearnerCourse> learnerCourse(UUID learner, CourseEnrolment enrolment) {
        return courses.findById(enrolment.getCourseId()).map(course -> {
            List<Lesson> lessons = content.courseLessons(course.getCourseId());
            CourseCompletion completion = CourseCompletion.of(course.getCourseId(), lessons, byLesson(learner, lessons));
            return new LearnerCourse(course.getStatus(), enrolment.getStatus(), completion);
        });
    }

    private void publishCompletion(LessonProgress row, Lesson lesson, CourseModule module,
            CourseCompletion completion) {
        UUID learner = row.getLearnerId();
        String key = learner.toString();
        outbox.append("LessonProgress", row.getId(), ContentEvents.LessonCompleted.TYPE,
                ContentEvents.SCHEMA_VERSION, key,
                new ContentEvents.LessonCompleted(learner, module.getCourseId(), module.getId(), lesson.getId(),
                        lesson.isRequired(), row.getCompletedAt()));
        if (lesson.isRequired() && completion.courseCompleted()) {
            outbox.append("Course", module.getCourseId(), ContentEvents.CourseCompleted.TYPE,
                    ContentEvents.SCHEMA_VERSION, key,
                    new ContentEvents.CourseCompleted(learner, module.getCourseId(), completion.requiredLessons(),
                            completion.completedAt()));
        }
    }

    private Map<UUID, LessonProgress> byLesson(UUID learner, List<Lesson> lessons) {
        return progress.findByLearnerIdAndLessonIdIn(learner, lessons.stream().map(Lesson::getId).toList())
                .stream()
                .collect(Collectors.toMap(LessonProgress::getLessonId, Function.identity()));
    }
}
