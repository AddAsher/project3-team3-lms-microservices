package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.CourseStatus;
import com.syskan.lms.content.domain.EnrolmentStatus;

/** One course the learner may study, with their progress in it (the learner's "my courses" list). */
public record LearnerCourse(CourseStatus courseStatus, EnrolmentStatus enrolmentStatus, CourseCompletion completion) {
}
