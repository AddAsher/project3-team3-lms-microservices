package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.Lesson;
import com.syskan.lms.content.domain.LessonType;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

/**
 * Body for adding or editing a lesson. Same rules as P2 and its frontend's validateLesson: the URL
 * must start with http:// or https:// (this blocks javascript: links). {@code bodyText} is new in
 * P3: optional lesson text for AI quiz drafting.
 */
public record LessonRequest(
        @NotBlank(message = "Title is required") @Size(max = 200) String title,
        @NotNull(message = "Lesson type is required") LessonType lessonType,
        @NotBlank(message = "URL is required")
        @Pattern(regexp = "^https?://\\S+$", flags = Pattern.Flag.CASE_INSENSITIVE,
                message = "URL must start with http:// or https://")
        @Size(max = 1000) String resourceUrl,
        @Positive(message = "Duration must be a positive whole number") Integer durationMinutes,
        @Size(max = 2000) String description,
        Boolean required,
        @Size(max = 50_000) String bodyText) {

    /** Lessons are required unless the request says "required": false. */
    public Lesson.Details toDetails() {
        return new Lesson.Details(title.trim(), lessonType, resourceUrl.trim(), durationMinutes, description,
                !Boolean.FALSE.equals(required), bodyText);
    }
}
