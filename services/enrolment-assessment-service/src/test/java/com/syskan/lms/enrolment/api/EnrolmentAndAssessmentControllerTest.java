package com.syskan.lms.enrolment.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentQuestionResponse;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptRequest;
import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.application.AssessmentService;
import com.syskan.lms.enrolment.application.EnrolmentService;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

class EnrolmentAndAssessmentControllerTest {
    @Test
    void enrolmentControllerDelegatesAllRoutes() {
        EnrolmentService service = mock(EnrolmentService.class);
        EnrolmentController controller = new EnrolmentController(service);
        UUID course = UUID.randomUUID();
        UUID enrolment = UUID.randomUUID();
        JwtAuthenticationToken caller = mock(JwtAuthenticationToken.class);
        EnrolmentResponse response = new EnrolmentResponse(enrolment, UUID.randomUUID(), course,
                "PENDING", null, Instant.now(), null, null);
        when(service.request(course, caller)).thenReturn(response);
        when(service.getForCourse(course, caller)).thenReturn(response);
        when(service.get(enrolment, caller)).thenReturn(response);

        assertThat(controller.request(course, caller).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        assertThat(controller.getForCourse(course, caller)).isEqualTo(response);
        assertThat(controller.get(enrolment, caller)).isEqualTo(response);
        verify(service).request(course, caller);
        verify(service).getForCourse(course, caller);
        verify(service).get(enrolment, caller);
    }

    @Test
    void assessmentControllerDelegatesAllRoutes() {
        AssessmentService service = mock(AssessmentService.class);
        AssessmentController controller = new AssessmentController(service);
        UUID course = UUID.randomUUID();
        UUID assessment = UUID.randomUUID();
        UUID question = UUID.randomUUID();
        JwtAuthenticationToken caller = mock(JwtAuthenticationToken.class);
        AssessmentResponse response = new AssessmentResponse(assessment, course, "Test", "DRAFT",
                75, 1, Instant.now(), null);
        AssessmentRequest assessmentRequest = new AssessmentRequest("Test", 75, 1, null);
        QuestionRequest questionRequest = new QuestionRequest("Prompt", List.of("A", "B", "C", "D"),
                List.of(0), "SINGLE_CHOICE");
        AttemptRequest attemptRequest = new AttemptRequest(List.of());

        when(service.create(course, assessmentRequest, caller)).thenReturn(response);
        when(service.list(course, caller)).thenReturn(List.of(response));
        when(service.get(assessment, caller)).thenReturn(response);
        when(service.questions(assessment, caller)).thenReturn(List.of(
                new AssessmentQuestionResponse(question, 1, "Prompt", "SINGLE_CHOICE",
                        List.of("A", "B", "C", "D"))));
        when(service.publish(assessment, caller)).thenReturn(response);

        assertThat(controller.create(course, assessmentRequest, caller)).isEqualTo(response);
        assertThat(controller.list(course, caller)).containsExactly(response);
        assertThat(controller.get(assessment, caller)).isEqualTo(response);
        assertThat(controller.questions(assessment, caller)).hasSize(1);
        assertThat(controller.publish(assessment, caller)).isEqualTo(response);
        controller.addQuestion(assessment, questionRequest, caller);
        controller.approveQuestion(assessment, question, caller);
        controller.submit(assessment, attemptRequest, caller);
        controller.attempts(assessment, caller);

        verify(service).create(course, assessmentRequest, caller);
        verify(service).list(course, caller);
        verify(service).get(assessment, caller);
        verify(service).questions(assessment, caller);
        verify(service).publish(assessment, caller);
        verify(service).addQuestion(assessment, questionRequest, caller);
        verify(service).approveQuestion(assessment, question, caller);
        verify(service).submit(assessment, attemptRequest, caller);
        verify(service).attempts(assessment, caller);
    }
}
