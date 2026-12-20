package com.syskan.lms.enrolment.api;

import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.api.dto.QuestionResponse;
import com.syskan.lms.enrolment.application.AssessmentService;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
public class QuestionBankController {
    private final AssessmentService assessments;

    public QuestionBankController(AssessmentService assessments) {
        this.assessments = assessments;
    }

    @GetMapping("/courses/{courseId}/question-bank")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<QuestionResponse> list(@PathVariable UUID courseId, JwtAuthenticationToken caller) {
        return assessments.questionBank(courseId, caller);
    }

    @PostMapping("/courses/{courseId}/question-bank")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public QuestionResponse create(@PathVariable UUID courseId,
            @Valid @RequestBody QuestionRequest request, JwtAuthenticationToken caller) {
        return assessments.createQuestionBank(courseId, List.of(request), caller).getFirst();
    }

    @PostMapping("/courses/{courseId}/question-bank/batch")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<QuestionResponse> createBatch(@PathVariable UUID courseId,
            @Valid @RequestBody List<@Valid QuestionRequest> requests, JwtAuthenticationToken caller) {
        return assessments.createQuestionBank(courseId, requests, caller);
    }

    @DeleteMapping("/question-bank/{questionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public void delete(@PathVariable UUID questionId, JwtAuthenticationToken caller) {
        assessments.deleteQuestionBankItem(questionId, caller);
    }
}