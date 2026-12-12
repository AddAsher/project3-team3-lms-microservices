package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.LessonProgress;

/** A learner's progress on one lesson, plus the course completion it leads to. */
public record ProgressResult(LessonProgress progress, CourseCompletion course) {
}
