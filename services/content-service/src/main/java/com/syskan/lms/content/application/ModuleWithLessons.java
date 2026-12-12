package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.domain.Lesson;
import java.util.List;

/** A module with its active lessons in order. */
public record ModuleWithLessons(CourseModule module, List<Lesson> lessons) {
}
