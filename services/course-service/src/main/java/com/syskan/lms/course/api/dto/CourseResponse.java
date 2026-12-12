package com.syskan.lms.course.api.dto;

import com.syskan.lms.course.domain.Course;
import java.time.Instant;
import java.util.UUID;

public record CourseResponse(UUID id, UUID trainerId, UUID categoryId, String title,
        String description, String level, Course.Status status, Instant publishedAt) {
    public static CourseResponse from(Course course) {
        return new CourseResponse(course.getId(), course.getTrainerId(), course.getCategoryId(),
                course.getTitle(), course.getDescription(), course.getLevel(),
                course.getStatus(), course.getPublishedAt());
    }
}
