package com.syskan.lms.content.domain;

import java.time.Instant;
import java.util.Collection;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * Course completion for one learner (FR-010): the course is complete when every required lesson
 * is COMPLETED. Optional lessons never count. A course with no required lessons is never complete.
 *
 * @param completedAt when the last required lesson was completed; null until the course is complete
 */
public record CourseCompletion(
        UUID courseId,
        int requiredLessons,
        int completedRequiredLessons,
        int percentComplete,
        boolean courseCompleted,
        Instant completedAt) {

    /**
     * Works out completion from the course's lessons and this learner's progress records.
     *
     * @param progressByLesson the learner's progress, keyed by lesson id; lessons without an entry
     *     are NOT_STARTED
     */
    public static CourseCompletion of(UUID courseId, Collection<Lesson> lessons,
            Map<UUID, LessonProgress> progressByLesson) {
        List<Lesson> required = lessons.stream().filter(Lesson::isRequired).toList();
        List<LessonProgress> completed = required.stream()
                .map(l -> progressByLesson.get(l.getId()))
                .filter(Objects::nonNull)
                .filter(p -> p.getStatus() == ProgressStatus.COMPLETED)
                .toList();

        int total = required.size();
        int done = completed.size();
        boolean complete = total > 0 && done == total;
        int percent = total == 0 ? 0 : done * 100 / total;
        Instant at = complete
                ? completed.stream().map(LessonProgress::getCompletedAt).max(Comparator.naturalOrder()).orElseThrow()
                : null;
        return new CourseCompletion(courseId, total, done, percent, complete, at);
    }
}
