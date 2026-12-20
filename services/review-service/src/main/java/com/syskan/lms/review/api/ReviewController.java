package com.syskan.lms.review.api;

import com.syskan.lms.review.application.ReviewSubmission;
import com.syskan.lms.review.common.ForbiddenException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class ReviewController {
    private final ReviewSubmission reviews;

    public ReviewController(ReviewSubmission reviews) {
        this.reviews = reviews;
    }

    @PostMapping("/api/v1/enrolments/{id}/reviews")
    @PreAuthorize("hasRole('LEARNER')")
    @ResponseStatus(HttpStatus.CREATED)
    public ReviewSubmission.CreatedReview submit(@PathVariable UUID id, @AuthenticationPrincipal Jwt caller,
            @Valid @RequestBody ReviewRequest request) {
        return reviews.submit(id, learnerId(caller), request.rating(), request.comment());
    }

    @GetMapping("/api/v1/review/eligible-enrolments")
    @PreAuthorize("hasRole('LEARNER')")
    public List<ReviewSubmission.CompletedEnrolment> completedEnrolments(@AuthenticationPrincipal Jwt caller) {
        return reviews.completedEnrolments(learnerId(caller));
    }

    private static UUID learnerId(Jwt caller) {
        try {
            return UUID.fromString(caller.getSubject());
        } catch (IllegalArgumentException | NullPointerException ex) {
            throw new ForbiddenException("A learner identity is required");
        }
    }

    public record ReviewRequest(@NotNull @Min(1) @Max(5) Integer rating,
            @NotBlank @Size(max = 2000) String comment) {}
}
