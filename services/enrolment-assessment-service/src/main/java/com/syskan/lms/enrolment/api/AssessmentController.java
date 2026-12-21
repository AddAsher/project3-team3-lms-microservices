package com.syskan.lms.enrolment.api;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentQuestionResponse;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptRequest;
import com.syskan.lms.enrolment.api.dto.AttemptResponse;
import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.api.dto.QuestionResponse;
import com.syskan.lms.enrolment.application.AssessmentService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class AssessmentController {
    private final AssessmentService assessments;

    public AssessmentController(AssessmentService assessments) {
        this.assessments = assessments;
    }

    @PostMapping("/courses/{courseId}/assessments")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public AssessmentResponse create(@PathVariable UUID courseId,
            @Valid @RequestBody AssessmentRequest request, JwtAuthenticationToken caller) {
        return assessments.create(courseId, request, caller);
    }

    @GetMapping("/courses/{courseId}/assessments")
    @PreAuthorize("hasAnyRole('TRAINER','LEARNER','ADMIN')")
    public List<AssessmentResponse> list(@PathVariable UUID courseId, JwtAuthenticationToken caller) {
        return assessments.list(courseId, caller);
    }

    @GetMapping("/assessments/{id}")
    @PreAuthorize("hasAnyRole('TRAINER','LEARNER','ADMIN')")
    public AssessmentResponse get(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.get(id, caller);
    }

    @GetMapping("/assessments/{id}/questions")
    @PreAuthorize("hasAnyRole('TRAINER','LEARNER','ADMIN')")
    public List<AssessmentQuestionResponse> questions(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.questions(id, caller);
    }

    @GetMapping("/assessments/{id}/review-questions")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<QuestionResponse> reviewQuestions(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.reviewQuestions(id, caller);
    }

    @PostMapping("/assessments/{id}/questions")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public QuestionResponse addQuestion(@PathVariable UUID id,
            @Valid @RequestBody QuestionRequest request, JwtAuthenticationToken caller) {
        return assessments.addQuestion(id, request, caller);
    }

    @PatchMapping("/assessments/{assessmentId}/questions/{questionId}/approve")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public QuestionResponse approveQuestion(@PathVariable UUID assessmentId,
            @PathVariable UUID questionId, JwtAuthenticationToken caller) {
        return assessments.approveQuestion(assessmentId, questionId, caller);
    }

    @PatchMapping("/assessments/{id}/publish")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public AssessmentResponse publish(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.publish(id, caller);
    }

    @PatchMapping("/assessments/{id}/archive")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public AssessmentResponse archive(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.archive(id, caller);
    }

    @DeleteMapping("/assessments/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public void deleteDraft(@PathVariable UUID id, JwtAuthenticationToken caller) {
        assessments.deleteDraft(id, caller);
    }

    @PostMapping("/assessments/{id}/attempts")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('LEARNER')")
    public AttemptResponse submit(@PathVariable UUID id, @Valid @RequestBody AttemptRequest request,
            JwtAuthenticationToken caller) {
        return assessments.submit(id, request, caller);
    }

    @GetMapping("/assessments/{id}/attempts")
    @PreAuthorize("hasRole('LEARNER')")
    public List<AttemptResponse> attempts(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.attempts(id, caller);
    }

    @GetMapping("/assessments/{id}/results")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<AttemptResponse> trainerResults(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return assessments.trainerResults(id, caller);
    }
}
