package com.syskan.lms.enrolment.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptRequest;
import com.syskan.lms.enrolment.api.dto.AttemptResponse;
import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import com.syskan.lms.enrolment.infrastructure.EnrolmentOutboxRelay;
import com.syskan.lms.enrolment.infrastructure.EnrolmentSagaListener;
import com.syskan.lms.enrolment.infrastructure.EnrolmentSagaTimeoutJob;
import com.syskan.lms.enrolment.support.AbstractIntegrationTest;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

class EnrolmentAssessmentFlowIntegrationTest extends AbstractIntegrationTest {
    @Autowired private EnrolmentService enrolments;
    @Autowired private AssessmentService assessments;
    @Autowired private OutboxWriter outbox;
    @Autowired private EnrolmentSagaTimeoutJob timeoutJob;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private JsonMapper json;
    @Autowired private PlatformTransactionManager transactions;

    @Test
    void enrolmentSagaConfirmsRejectsAndPreventsDuplicates() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken learnerJwt = jwt(learner, "ROLE_LEARNER");

        EnrolmentResponse requested = enrolments.request(course, learnerJwt);
        assertThat(requested.status()).isEqualTo("PENDING");
        assertThat(enrolments.get(requested.id(), learnerJwt).id()).isEqualTo(requested.id());

        assertThatThrownBy(() -> enrolments.request(course, learnerJwt))
                .isInstanceOf(ConflictException.class);

        EnrolmentSagaListener listener = new EnrolmentSagaListener(enrolments, json);
        listener.handle("""
                {"eventId":"%s","eventType":"CourseValidated","schemaVersion":1,
                 "occurredAt":"2026-01-01T00:00:00Z","traceId":"test","payload":{
                 "enrolmentId":"%s","courseId":"%s","valid":true,"reason":""}}
                """.formatted(UUID.randomUUID(), requested.id(), course));
        assertThat(enrolments.get(requested.id(), learnerJwt).status()).isEqualTo("CONFIRMED");

        EnrolmentResponse other = enrolments.request(UUID.randomUUID(), learnerJwt);
        listener.handle("""
                {"eventId":"%s","eventType":"CourseRejected","schemaVersion":1,
                 "occurredAt":"2026-01-01T00:00:00Z","traceId":"test","payload":{
                 "enrolmentId":"%s","reason":"COURSE_NOT_PUBLISHED"}}
                """.formatted(UUID.randomUUID(), other.id()));
        assertThat(enrolments.get(other.id(), learnerJwt).status()).isEqualTo("REJECTED");

        UUID stranger = UUID.randomUUID();
        assertThatThrownBy(() -> enrolments.get(requested.id(), jwt(stranger, "ROLE_LEARNER")))
                .isInstanceOf(ForbiddenException.class);
        assertThat(enrolments.get(requested.id(), jwt(UUID.randomUUID(), "ROLE_ADMIN")).id())
                .isEqualTo(requested.id());
    }

    @Test
    void enrolmentRejectsUnknownIdsAndTimesOutPendingSagas() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        EnrolmentResponse requested = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));

        assertThatThrownBy(() -> enrolments.get(UUID.randomUUID(), jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> enrolments.get(requested.id(), jwt("not-a-uuid", "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        jdbc.update("UPDATE enrolments SET requested_at = now() - interval '2 minutes' WHERE id = ?", requested.id());
        timeoutJob.rejectTimedOut();
        assertThat(enrolments.get(requested.id(), jwt(learner, "ROLE_LEARNER")).status())
                .isEqualTo("REJECTED");
        assertThat(jdbc.queryForObject("SELECT rejection_reason FROM enrolments WHERE id = ?",
                String.class, requested.id())).isEqualTo("VALIDATION_TIMEOUT");

        enrolments.confirm(UUID.randomUUID());
        enrolments.reject(UUID.randomUUID(), "ignored");
        enrolments.rejectTimedOut(UUID.randomUUID());
    }

    @Test
    void assessmentLifecycleAddsQuestionsApprovesPublishesAndScoresAttempts() {
        UUID trainer = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();

        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());

        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Spring Basics", 50, 1, null), jwt(trainer, "ROLE_TRAINER"));
        assertThat(assessments.list(course)).extracting(AssessmentResponse::id).contains(assessment.id());
        assertThat(assessments.get(assessment.id()).status()).isEqualTo("DRAFT");

        var manual = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Which answer is correct?",
                List.of("A", "B", "C", "D"),
                List.of(1),
                "SINGLE_CHOICE"));
        assertThat(manual.status()).isEqualTo("APPROVED");

        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(9), "SINGLE_CHOICE")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(1, 1), "SINGLE_CHOICE")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(), "SINGLE_CHOICE")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), java.util.Arrays.asList((Integer) null),
                "SINGLE_CHOICE")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(-1), "SINGLE_CHOICE")))
                .isInstanceOf(BadRequestException.class);

        AssessmentResponse published = assessments.publish(assessment.id());
        assertThat(published.status()).isEqualTo("PUBLISHED");
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Too late", List.of("A", "B", "C", "D"), List.of(0), null)))
                .isInstanceOf(ConflictException.class);

        AttemptResponse attempt = assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(manual.id(), List.of(1)))),
                jwt(learner, "ROLE_LEARNER"));
        assertThat(attempt.passed()).isTrue();
        assertThat(attempt.score()).isEqualTo(1);
        assertThat(assessments.attempts(assessment.id(), jwt(learner, "ROLE_LEARNER")))
                .extracting(AttemptResponse::id).contains(attempt.id());

        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(manual.id(), List.of(1)))),
                jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(ConflictException.class);
    }

    @Test
    void assessmentRejectsInvalidLifecycleAndAnswerStates() {
        UUID trainer = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("  Draft  ", null, null, null), jwt(trainer, "ROLE_TRAINER"));

        assertThatThrownBy(() -> assessments.publish(assessment.id())).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.get(UUID.randomUUID())).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of()), jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        var question = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Question", List.of("A", "B", "C", "D"), List.of(0), "SINGLE_CHOICE"));
        assessments.publish(assessment.id());
        assertThatThrownBy(() -> assessments.publish(assessment.id())).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> assessments.approveQuestion(assessment.id(), question.id()))
                .isInstanceOf(ConflictException.class);

        UUID noEnrolment = UUID.randomUUID();
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(0)))),
                jwt(noEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(ForbiddenException.class);

        UUID learnerWithEnrolment = UUID.randomUUID();
        EnrolmentResponse enrolment = enrolments.request(course, jwt(learnerWithEnrolment, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(0)),
                        new AttemptRequest.AnswerRequest(question.id(), List.of(0)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(UUID.randomUUID(), List.of(0)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        AssessmentResponse empty = assessments.create(course,
                new AssessmentRequest("No questions", 50, 1, null), jwt(trainer, "ROLE_TRAINER"));
        jdbc.update("UPDATE assessments SET status = 'PUBLISHED', published_at = now() WHERE id = ?", empty.id());
        assertThatThrownBy(() -> assessments.submit(empty.id(),
                new AttemptRequest(List.of()), jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        AssessmentResponse wrongAnswers = assessments.create(course,
                new AssessmentRequest("Wrong answer", 50, 1, null), jwt(trainer, "ROLE_TRAINER"));
        var wrongQuestion = assessments.addQuestion(wrongAnswers.id(), new QuestionRequest(
                "Pick A", List.of("A", "B", "C", "D"), List.of(0), null));
        assessments.publish(wrongAnswers.id());
        AttemptResponse failed = assessments.submit(wrongAnswers.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(wrongQuestion.id(), List.of(1)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER"));
        assertThat(failed.passed()).isFalse();
    }

    @Test
    void selectedQuestionIdsAndDraftApprovalBranchAreValidated() {
        UUID trainer = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        UUID missingQuestion = UUID.randomUUID();

        assertThatThrownBy(() -> assessments.create(course,
                new AssessmentRequest("Selection", 75, 1, List.of(missingQuestion)),
                jwt(trainer, "ROLE_TRAINER")))
                .isInstanceOf(ConflictException.class);

        UUID availableQuestion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO questions
                (id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                VALUES (?, NULL, 1, 'Available', 'SINGLE_CHOICE', '["A","B","C","D"]'::jsonb,
                        '[0]'::jsonb, 'AI_DRAFT', 'DRAFT')
                """, availableQuestion);
        AssessmentResponse selected = assessments.create(course,
                new AssessmentRequest("Selection", 75, 1, List.of(availableQuestion)),
                jwt(trainer, "ROLE_TRAINER"));
        assertThat(jdbc.queryForObject("SELECT assessment_id FROM questions WHERE id = ?",
                UUID.class, availableQuestion)).isEqualTo(selected.id());

        UUID assessmentId = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO assessments
                (id, course_id, title, status, pass_mark, attempt_limit, created_by)
                VALUES (?, ?, 'Draft', 'DRAFT', 75, 1, ?)
                """, assessmentId, course, trainer);
        UUID draftQuestion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO questions
                (id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                VALUES (?, ?, 1, 'Draft', 'SINGLE_CHOICE', '["A","B","C","D"]'::jsonb,
                        '[0]'::jsonb, 'AI_DRAFT', 'DRAFT')
                """, draftQuestion, assessmentId);
        assertThat(assessments.approveQuestion(assessmentId, draftQuestion).status())
                .isEqualTo("APPROVED");
        assertThatThrownBy(() -> assessments.approveQuestion(assessmentId, UUID.randomUUID()))
                .isInstanceOf(ConflictException.class);
    }

    @Test
    void outboxWriterAndRelayRouteAndPersistEvents() throws Exception {
        UUID aggregate = UUID.randomUUID();
        new TransactionTemplate(transactions).executeWithoutResult(status ->
                outbox.append("Enrolment", aggregate, "EnrolmentConfirmed", 1,
                        aggregate.toString(), java.util.Map.of("enrolmentId", aggregate)));

        UUID relayAggregate = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO outbox_event
                (id, aggregate_type, aggregate_id, event_type, event_key, payload, occurred_at)
                VALUES (?, 'AssessmentAttempt', ?, 'AssessmentGraded', ?, ?::jsonb, now())
                """, UUID.randomUUID(), relayAggregate, relayAggregate.toString(),
                "{\"eventId\":\"" + UUID.randomUUID() + "\",\"eventType\":\"AssessmentGraded\",\"schemaVersion\":1}");

        @SuppressWarnings("unchecked")
        KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);
        when(kafka.send(org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString(),
                org.mockito.ArgumentMatchers.anyString()))
                .thenReturn(CompletableFuture.completedFuture(null));
        EnrolmentOutboxRelay relay = new EnrolmentOutboxRelay(jdbc, kafka);

        relay.publishPending();
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM outbox_event WHERE aggregate_id = ?",
                Integer.class, relayAggregate)).isEqualTo(1);
    }

    @Test
    void sagaListenerIgnoresUnknownOrMissingPayloadKeys() {
        EnrolmentSagaListener listener = new EnrolmentSagaListener(enrolments, json);
        listener.handle("{\"eventType\":\"Other\",\"payload\":{\"enrolmentId\":\"" + UUID.randomUUID() + "\"}}");
        listener.handle("{\"eventType\":\"CourseValidated\",\"payload\":{}}");
        listener.handle("{\"eventType\":\"CourseRejected\",\"key\":\"" + UUID.randomUUID() +
                "\",\"payload\":{\"reason\":\"COURSE_NOT_PUBLISHED\"}}");
    }

    private static JwtAuthenticationToken jwt(UUID subject, String role) {
        return new JwtAuthenticationToken(
                Jwt.withTokenValue("test-token").header("alg", "none").subject(subject.toString()).build(),
                List.of(new SimpleGrantedAuthority(role)));
    }

    private static JwtAuthenticationToken jwt(String subject, String role) {
        return new JwtAuthenticationToken(
                Jwt.withTokenValue("test-token").header("alg", "none").subject(subject).build(),
                List.of(new SimpleGrantedAuthority(role)));
    }
}
