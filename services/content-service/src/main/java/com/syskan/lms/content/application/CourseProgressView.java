package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.LessonProgress;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * A learner's progress over a whole course.
 *
 * @param lessons every lesson of the course in outline order
 * @param progressByLesson the learner's records; lessons without one are NOT_STARTED
 */
public record CourseProgressView(UUID learnerId, CourseCompletion completion, List<Lesson> lessons,
        Map<UUID, LessonProgress> progressByLesson) {
}
