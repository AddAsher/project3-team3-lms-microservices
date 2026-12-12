package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class CourseCompletionTest {

    static final UUID COURSE = UUID.randomUUID();
    static final UUID MODULE = UUID.randomUUID();
    static final UUID LEARNER = UUID.randomUUID();
    static final Instant EARLY = Instant.parse("2026-12-01T10:00:00Z");
    static final Instant LATE = Instant.parse("2026-12-05T10:00:00Z");

    final Lesson req1 = new Lesson(MODULE, 1, "R1", "b", true, null);
    final Lesson req2 = new Lesson(MODULE, 2, "R2", "b", true, null);
    final Lesson optional = new Lesson(MODULE, 3, "O", "b", false, null);
    final List<Lesson> lessons = List.of(req1, req2, optional);
    final Map<UUID, LessonProgress> progress = new HashMap<>();

    void record(Lesson lesson, ProgressStatus status, Instant at) {
        LessonProgress p = new LessonProgress(LEARNER, lesson.getId());
        p.moveTo(status, at);
        progress.put(lesson.getId(), p);
    }

    @Test
    void nothingDone() {
        CourseCompletion c = CourseCompletion.of(COURSE, lessons, progress);
        assertThat(c).isEqualTo(new CourseCompletion(COURSE, 2, 0, 0, false, null));
    }

    @Test
    void inProgressDoesNotCount() {
        record(req1, ProgressStatus.IN_PROGRESS, EARLY);
        assertThat(CourseCompletion.of(COURSE, lessons, progress).completedRequiredLessons()).isZero();
    }

    @Test
    void optionalLessonsNeverCount() {
        record(optional, ProgressStatus.COMPLETED, EARLY);
        record(req1, ProgressStatus.COMPLETED, EARLY);
        CourseCompletion c = CourseCompletion.of(COURSE, lessons, progress);
        assertThat(c.completedRequiredLessons()).isEqualTo(1);
        assertThat(c.percentComplete()).isEqualTo(50);
        assertThat(c.courseCompleted()).isFalse();
        assertThat(c.completedAt()).isNull();
    }

    @Test
    void allRequiredDoneCompletesAtLatestCompletion() {
        record(req1, ProgressStatus.COMPLETED, LATE);
        record(req2, ProgressStatus.COMPLETED, EARLY);
        CourseCompletion c = CourseCompletion.of(COURSE, lessons, progress);
        assertThat(c).isEqualTo(new CourseCompletion(COURSE, 2, 2, 100, true, LATE));
    }

    @Test
    void percentRoundsDown() {
        Lesson req3 = new Lesson(MODULE, 4, "R3", "b", true, null);
        record(req1, ProgressStatus.COMPLETED, EARLY);
        assertThat(CourseCompletion.of(COURSE, List.of(req1, req2, req3), progress).percentComplete()).isEqualTo(33);
    }

    @Test
    void courseWithoutRequiredLessonsIsNeverComplete() {
        record(optional, ProgressStatus.COMPLETED, EARLY);
        assertThat(CourseCompletion.of(COURSE, List.of(optional), progress))
                .isEqualTo(new CourseCompletion(COURSE, 0, 0, 0, false, null));
    }
}
