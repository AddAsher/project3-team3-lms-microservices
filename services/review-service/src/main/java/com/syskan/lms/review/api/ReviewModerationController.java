package com.syskan.lms.review.api;

import com.syskan.lms.review.application.ReviewModeration;
import com.syskan.lms.review.application.ReviewModeration.ModerationStatus;
import com.syskan.lms.review.common.ForbiddenException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewModerationController {
    private final ReviewModeration reviews;

    public ReviewModerationController(ReviewModeration reviews) {
        this.reviews = reviews;
    }

    @PatchMapping("/api/v1/admin/reviews/{id}/moderation")
    @PreAuthorize("hasRole('ADMIN')")
    public ReviewModeration.ReviewView moderate(@PathVariable UUID id, @AuthenticationPrincipal Jwt caller,
            @Valid @RequestBody ModerationRequest request) {
        UUID adminId;
        try {
            adminId = UUID.fromString(caller.getSubject());
        } catch (IllegalArgumentException | NullPointerException ex) {
            throw new ForbiddenException("An administrator identity is required");
        }
        return reviews.moderate(id, adminId, request.status());
    }

    @GetMapping("/api/v1/review/courses/{id}/reviews")
    public List<ReviewModeration.ReviewView> listVisible(@PathVariable UUID id) {
        return reviews.list(id, false);
    }

    @GetMapping("/api/v1/admin/reviews/courses")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ReviewModeration.ReviewedCourse> reviewedCourses() {
        return reviews.reviewedCourses();
    }

    @GetMapping("/api/v1/admin/reviews")
    @PreAuthorize("hasRole('ADMIN')")
    public List<ReviewModeration.ReviewView> listForModeration(@RequestParam UUID courseId) {
        return reviews.list(courseId, true);
    }

    @GetMapping("/api/v1/courses/{id}/rating")
    public ReviewModeration.RatingSummary rating(@PathVariable UUID id) {
        return reviews.rating(id);
    }

    public record ModerationRequest(@NotNull ModerationStatus status) {}
}
