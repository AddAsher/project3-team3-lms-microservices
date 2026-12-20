package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.CourseProgressResponse;
import com.syskan.lms.content.api.dto.LearnerCourseResponse;
import com.syskan.lms.content.api.dto.ProgressRequest;
import com.syskan.lms.content.api.dto.ProgressUpdateResponse;
import com.syskan.lms.content.application.CourseProgressView;
import com.syskan.lms.content.application.LearnerCourse;
import com.syskan.lms.content.application.ProgressResult;
import com.syskan.lms.content.application.ProgressService;
import com.syskan.lms.content.domain.CourseCompletion;
import com.syskan.lms.content.domain.LessonProgress;
import com.syskan.lms.content.security.Caller;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * The logged-in learner's own progress (FR-010, P2-BE-009, same paths as P2). The learner comes
 * from the JWT, never from the URL, so a learner can only see and change their own progress.
 */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasRole('LEARNER')")
public class ProgressController {

    private final ProgressService service;

    public ProgressController(ProgressService service) {
        this.service = service;
    }

    @GetMapping("/courses/{courseId}/progress")
    public CourseProgressResponse getCourseProgress(@PathVariable UUID courseId, Authentication auth) {
        CourseProgressView view = service.courseProgress(courseId, Caller.from(auth));
        CourseCompletion c = view.completion();
        return new CourseProgressResponse(view.courseId(), view.learnerId(), c.percentComplete(),
                view.rows().stream().map(ContentMapper::toResponse).toList(),
                c.requiredLessons(), c.completedRequiredLessons(), c.courseCompleted(), c.completedAt());
    }

    /**
     * The courses the learner may study, with their progress (new in P3: P2's learner page asked the
     * enrolment API, which has no list in P3). Under /content, so the gateway routes it here.
     */
    @Operation(summary = "The caller's courses (enrolment CONFIRMED or COMPLETED) with their progress (LEARNER)")
    @GetMapping("/content/my-courses")
    public List<LearnerCourseResponse> getMyCourses(Authentication auth) {
        return service.learnerCourses(Caller.from(auth)).stream().map(ProgressController::toResponse).toList();
    }

    private static LearnerCourseResponse toResponse(LearnerCourse course) {
        CourseCompletion c = course.completion();
        return new LearnerCourseResponse(c.courseId(), course.courseStatus(), course.enrolmentStatus(),
                c.requiredLessons(), c.completedRequiredLessons(), c.percentComplete(), c.courseCompleted(),
                c.completedAt());
    }

    @PutMapping("/lessons/{lessonId}/progress")
    public ProgressUpdateResponse updateProgress(@PathVariable UUID lessonId,
            @Valid @RequestBody ProgressRequest body, Authentication auth) {
        ProgressResult result = service.record(lessonId, body.status(), Caller.from(auth));
        LessonProgress p = result.progress();
        return new ProgressUpdateResponse(p.getLessonId(), p.getLearnerId(), p.getStatus(), p.getCompletedAt(),
                ContentMapper.toResponse(result.course()));
    }
}
