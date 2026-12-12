package com.syskan.lms.content.application;

import com.syskan.lms.content.domain.Lesson;
import java.util.UUID;

/** A lesson together with the course it belongs to. */
public record LessonDetail(Lesson lesson, UUID courseId) {
}
