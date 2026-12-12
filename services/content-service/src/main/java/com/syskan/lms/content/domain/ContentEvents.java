package com.syskan.lms.content.domain;

import java.time.Instant;
import java.util.UUID;

/**
 * Payloads published on {@code lms.content.events}, keyed by learnerId (HLD §4.7).
 * JSON Schemas: contracts/events/lms.content.events/.
 */
public final class ContentEvents {

    public static final String TOPIC = "lms.content.events";
    public static final int SCHEMA_VERSION = 1;

    private ContentEvents() {
    }

    /** A learner completed a lesson (required or optional). */
    public record LessonCompleted(UUID learnerId, UUID courseId, UUID moduleId, UUID lessonId, boolean required,
            Instant completedAt) {

        public static final String TYPE = "LessonCompleted";
    }

    /** A learner completed every required lesson of a course. */
    public record CourseCompleted(UUID learnerId, UUID courseId, int requiredLessons, Instant completedAt) {

        public static final String TYPE = "CourseCompleted";
    }
}
