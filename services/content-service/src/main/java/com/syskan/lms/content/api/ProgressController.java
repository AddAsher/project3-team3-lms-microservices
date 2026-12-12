package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.CourseCompletionResponse;
import com.syskan.lms.content.api.dto.CourseProgressResponse;
import com.syskan.lms.content.api.dto.LessonProgressResponse;
import com.syskan.lms.content.api.dto.RecordProgressRequest;
import com.syskan.lms.content.application.CourseProgressView;
import com.syskan.lms.content.application.ProgressResult;
import com.syskan.lms.content.application.ProgressService;
import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.LessonProgress;
import com.syskan.lms.content.domain.ProgressStatus;
import com.syskan.lms.content.security.Caller;
import jakarta.validation.Valid;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Lesson progress and course completion (FR-010). Learners only; enrolment is checked in the service. */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasRole('LEARNER')")
public class ProgressController {

    private final ProgressService service;

    public ProgressController(ProgressService service) {
        this.service = service;
    }

    @PutMapping("/lessons/{lessonId}/progress")
    public LessonProgressResponse recordProgress(@PathVariable UUID lessonId,
            @Valid @RequestBody RecordProgressRequest body, Authentication auth) {
        ProgressResult result = service.record(lessonId, body.status().toDomain(), Caller.from(auth));
        LessonProgress p = result.progress();
        return new LessonProgressResponse(p.getLessonId(), p.getLearnerId(), p.getStatus(), p.getCompletedAt(),
                toResponse(result.course()));
    }

    @GetMapping("/courses/{courseId}/progress")
    public CourseProgressResponse getMyCourseProgress(@PathVariable UUID courseId, Authentication auth) {
        CourseProgressView view = service.courseProgress(courseId, Caller.from(auth));
        CourseCompletion c = view.completion();
        var lessons = view.lessons().stream()
                .map(l -> {
                    LessonProgress p = view.progressByLesson().get(l.getId());
                    return p == null
                            ? new CourseProgressResponse.LessonProgressItem(l.getId(), ProgressStatus.NOT_STARTED, null)
                            : new CourseProgressResponse.LessonProgressItem(l.getId(), p.getStatus(), p.getCompletedAt());
                })
                .toList();
        return new CourseProgressResponse(c.courseId(), c.requiredLessons(), c.completedRequiredLessons(),
                c.percentComplete(), c.courseCompleted(), c.completedAt(), view.learnerId(), lessons);
    }

    private static CourseCompletionResponse toResponse(CourseCompletion c) {
        return new CourseCompletionResponse(c.courseId(), c.requiredLessons(), c.completedRequiredLessons(),
                c.percentComplete(), c.courseCompleted(), c.completedAt());
    }
}
