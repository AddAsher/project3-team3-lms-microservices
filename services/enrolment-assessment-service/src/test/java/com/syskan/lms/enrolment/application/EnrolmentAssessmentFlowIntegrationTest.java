package com.syskan.lms.enrolment.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptRequest;
import com.syskan.lms.enrolment.api.dto.AttemptResponse;
import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.api.dto.QuestionResponse;
import com.syskan.lms.enrolment.api.dto.EnrolmentResponse;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import com.syskan.lms.enrolment.infrastructure.EnrolmentOutboxRelay;
import com.syskan.lms.enrolment.infrastructure.EnrolmentSagaListener;
import com.syskan.lms.enrolment.infrastructure.EnrolmentDomainEventListener;
import com.syskan.lms.enrolment.infrastructure.ProcessedEventStore;
import com.syskan.lms.enrolment.infrastructure.EnrolmentSagaTimeoutJob;
import com.syskan.lms.enrolment.security.SecurityConfig;
import com.syskan.lms.enrolment.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.beans.factory.annotation.Autowired;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

class EnrolmentAssessmentFlowIntegrationTest extends AbstractIntegrationTest {
    @Autowired private EnrolmentService enrolments;
    @Autowired private AssessmentService assessments;
    @Autowired private OutboxWriter outbox;
    @Autowired private EnrolmentSagaTimeoutJob timeoutJob;
    @Autowired private ProcessedEventStore processedEvents;
    @Autowired private MeterRegistry meters;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private JsonMapper json;
    @Autowired private PlatformTransactionManager transactions;

    @Test
    void enrolmentHttpRequestReturnsPendingAndCanBePolledToTerminalStatuses() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID confirmedCourse = UUID.randomUUID();
        UUID rejectedCourse = UUID.randomUUID();

        String pendingBody = mockMvc.perform(post("/api/v1/courses/{courseId}/enrolments", confirmedCourse)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn().getResponse().getContentAsString();
        UUID confirmedEnrolmentId = UUID.fromString(json.readTree(pendingBody).path("id").asString());

        mockMvc.perform(get("/api/v1/courses/{courseId}/enrolments/me", confirmedCourse)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(confirmedEnrolmentId.toString()))
                .andExpect(jsonPath("$.status").value("PENDING"));

        String rejectedPendingBody = mockMvc.perform(post("/api/v1/courses/{courseId}/enrolments", rejectedCourse)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("PENDING"))
                .andReturn().getResponse().getContentAsString();
        UUID rejectedEnrolmentId = UUID.fromString(json.readTree(rejectedPendingBody).path("id").asString());

        mockMvc.perform(get("/api/v1/enrolments/{id}", confirmedEnrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(confirmedEnrolmentId.toString()))
                .andExpect(jsonPath("$.status").value("PENDING"));
        mockMvc.perform(get("/api/v1/enrolments/{id}", rejectedEnrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PENDING"));

        enrolments.confirm(confirmedEnrolmentId);
        enrolments.reject(rejectedEnrolmentId, "COURSE_NOT_PUBLISHED");

        mockMvc.perform(get("/api/v1/courses/{courseId}/enrolments/me", confirmedCourse)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CONFIRMED"));
        mockMvc.perform(get("/api/v1/courses/{courseId}/enrolments/me", rejectedCourse)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));

        mockMvc.perform(get("/api/v1/enrolments/{id}", confirmedEnrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("CONFIRMED"));
        mockMvc.perform(get("/api/v1/enrolments/{id}", rejectedEnrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REJECTED"));
    }

    @Test
    void learnerCanListOnlyTheirOwnEnrolments() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID otherLearner = UUID.randomUUID();
        EnrolmentResponse confirmed = enrolments.request(UUID.randomUUID(), jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(confirmed.id());
        EnrolmentResponse rejected = enrolments.request(UUID.randomUUID(), jwt(learner, "ROLE_LEARNER"));
        enrolments.reject(rejected.id(), "COURSE_NOT_PUBLISHED");
        EnrolmentResponse other = enrolments.request(UUID.randomUUID(), jwt(otherLearner, "ROLE_LEARNER"));

        String response = mockMvc.perform(get("/api/v1/enrolments/me").with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        var rows = json.readTree(response);
        assertThat(rows.size()).isEqualTo(2);
        assertThat(rows.toString()).contains(confirmed.id().toString(), rejected.id().toString())
                .doesNotContain(other.id().toString());

        mockMvc.perform(get("/api/v1/enrolments/me").with(jwtWithRoles("TRAINER")))
                .andExpect(status().isForbidden());
    }

    @Test
    void learnerCanWithdrawConfirmedEnrolmentAndRequestAgain() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        String pending = mockMvc.perform(post("/api/v1/courses/{courseId}/enrolments", course)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isAccepted())
                .andReturn().getResponse().getContentAsString();
        UUID enrolmentId = UUID.fromString(json.readTree(pending).path("id").asString());
        mockMvc.perform(delete("/api/v1/enrolments/{id}", enrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isConflict());
        enrolments.confirm(enrolmentId);

        mockMvc.perform(delete("/api/v1/enrolments/{id}", enrolmentId)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("WITHDRAWN"));
        var withdrawnEvent = jdbc.queryForMap("""
                SELECT event_key, payload->>'eventType' AS event_type,
                       payload->'payload'->>'enrolmentId' AS enrolment_id,
                       payload->'payload'->>'learnerId' AS learner_id,
                       payload->'payload'->>'courseId' AS course_id
                FROM outbox_event
                WHERE event_type = 'EnrolmentWithdrawn' AND aggregate_id = ?
                """, enrolmentId);
        assertThat(withdrawnEvent)
                .containsEntry("event_key", learner.toString())
                .containsEntry("event_type", "EnrolmentWithdrawn")
                .containsEntry("enrolment_id", enrolmentId.toString())
                .containsEntry("learner_id", learner.toString())
                .containsEntry("course_id", course.toString());
        mockMvc.perform(delete("/api/v1/enrolments/{id}", enrolmentId)
                        .with(jwtForLearner(UUID.randomUUID())))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/courses/{courseId}/enrolments", course)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("PENDING"));
    }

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

        EnrolmentSagaListener listener = new EnrolmentSagaListener(enrolments, processedEvents, json);
        String validatedReply = """
                {"eventId":"%s","eventType":"CourseValidated","schemaVersion":1,
                 "occurredAt":"2026-01-01T00:00:00Z","traceId":"test","payload":{
                 "enrolmentId":"%s","courseId":"%s","valid":true,"reason":""}}
                """.formatted(UUID.randomUUID(), requested.id(), course);
        listener.handle(validatedReply);
        listener.handle(validatedReply);
        assertThat(enrolments.get(requested.id(), learnerJwt).status()).isEqualTo("CONFIRMED");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM outbox_event
                WHERE event_type = 'EnrolmentConfirmed' AND aggregate_id = ?
                """, Integer.class, requested.id())).isEqualTo(1);
        assertThat(meters.get("lms_enrolment_saga_outcome_total").tag("outcome", "CONFIRMED")
                .counter().count()).isPositive();
        assertThat(meters.get("lms_enrolment_saga_duration_seconds").tag("outcome", "CONFIRMED")
                .timer().count()).isPositive();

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
    void assessmentLifecycleAddsQuestionsApprovesPublishesAndScoresAttempts() throws Exception {
        UUID trainer = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken author = jwt(trainer, "ROLE_ADMIN");

        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());

        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Spring Basics", 50, 1, null), author);
        assertThat(assessment.attemptLimit()).isEqualTo(1);
        assertThat(assessments.list(course, author)).extracting(AssessmentResponse::id).contains(assessment.id());
        assertThat(assessments.get(assessment.id(), author).status()).isEqualTo("DRAFT");

        AssessmentService trainerView =
                new AssessmentService(jdbc, json, outbox, mock(CourseOwnershipClient.class), transactions);
        JwtAuthenticationToken trainerJwt = jwt(trainer, "ROLE_TRAINER");
        assertThat(trainerView.list(course, trainerJwt)).extracting(AssessmentResponse::id).contains(assessment.id());
        assertThat(trainerView.get(assessment.id(), trainerJwt).status()).isEqualTo("DRAFT");

        var manual = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Which answer is correct?",
                List.of("A", "B", "C", "D"),
                List.of(1),
                "SINGLE_CHOICE", 5), author);
        assertThat(manual.status()).isEqualTo("APPROVED");
        assertThat(assessments.questions(assessment.id(), author)).hasSize(1);
        JwtAuthenticationToken learnerJwt = jwt(learner, "ROLE_LEARNER");
        assertThat(assessments.list(course, learnerJwt)).isEmpty();
        assertThatThrownBy(() -> assessments.get(assessment.id(), learnerJwt))
                .isInstanceOf(NotFoundException.class);

        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(9), "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(1, 1), "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(), "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A"), List.of(0), "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), java.util.Arrays.asList((Integer) null),
                "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Bad", List.of("A", "B", "C", "D"), List.of(-1), "SINGLE_CHOICE"), author))
                .isInstanceOf(BadRequestException.class);

        UUID unapprovedQuestion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO questions
                (id, course_id, assessment_id, position, prompt, type, options, correct_answers,
                 points, source, status)
                VALUES (?, ?, ?, 2, 'Pending AI question', 'SINGLE_CHOICE',
                        '["One","Two"]'::jsonb, '[0]'::jsonb, 3, 'AI_DRAFT', 'DRAFT')
                """, unapprovedQuestion, course, assessment.id());
        assertThat(assessments.reviewQuestions(assessment.id(), author))
                .anySatisfy(question -> assertThat(question.status()).isEqualTo("DRAFT"));
        mockMvc.perform(get("/api/v1/assessments/{id}/review-questions", assessment.id())
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[1].source").value("AI_DRAFT"))
                .andExpect(jsonPath("$[1].correctAnswers[0]").value(0));
        mockMvc.perform(get("/api/v1/assessments/{id}/review-questions", assessment.id())
                        .with(jwtForLearner(learner)))
                .andExpect(status().isForbidden());

        assertThatThrownBy(() -> assessments.publish(assessment.id(), author))
                .isInstanceOf(BadRequestException.class)
                .hasMessageContaining("approve every AI-drafted question");
        assertThat(assessments.approveQuestion(assessment.id(), unapprovedQuestion, author).status())
                .isEqualTo("APPROVED");
        AssessmentResponse published = assessments.publish(assessment.id(), author);
        assertThat(published.status()).isEqualTo("PUBLISHED");
        var learnerQuestions = assessments.questions(assessment.id(), learnerJwt);
        assertThat(learnerQuestions).hasSize(2);
        assertThat(learnerQuestions.getFirst().options()).containsExactly("A", "B", "C", "D");
        enrolments.completeCourse(learner, course, Instant.now());
        assertThat(enrolments.get(enrolment.id(), learnerJwt).status()).isEqualTo("COMPLETED");
        assertThat(assessments.list(course, learnerJwt)).extracting(AssessmentResponse::id)
                .contains(assessment.id());
        assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Too late", List.of("A", "B", "C", "D"), List.of(0), null), author))
                .isInstanceOf(ConflictException.class);

        AttemptResponse attempt = assessments.submit(assessment.id(),
                new AttemptRequest(List.of(
                        new AttemptRequest.AnswerRequest(manual.id(), List.of(1)),
                        new AttemptRequest.AnswerRequest(unapprovedQuestion, List.of(0)))),
                jwt(learner, "ROLE_LEARNER"));
        assertThat(attempt.passed()).isTrue();
        assertThat(attempt.score()).isEqualTo(8);
        assertThat(attempt.maximumScore()).isEqualTo(8);
        assertThat(jdbc.queryForObject(
                "SELECT enrolment_id FROM assessment_attempts WHERE id = ?", UUID.class, attempt.id()))
                .isEqualTo(enrolment.id());
        assertThat(assessments.attempts(assessment.id(), jwt(learner, "ROLE_LEARNER")))
                .extracting(AttemptResponse::id).contains(attempt.id());

        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(
                        new AttemptRequest.AnswerRequest(manual.id(), List.of(1)),
                        new AttemptRequest.AnswerRequest(unapprovedQuestion, List.of(0)))),
                jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(ConflictException.class);

        assessments.archive(assessment.id(), author);
        assertThat(assessments.list(course, learnerJwt)).extracting(AssessmentResponse::status)
                .containsExactly("ARCHIVED");
        assertThat(assessments.attempts(assessment.id(), learnerJwt))
                .extracting(AttemptResponse::id).contains(attempt.id());
        assertThatThrownBy(() -> assessments.deleteDraft(assessment.id(), author))
                .isInstanceOf(ConflictException.class);
        assertThat(jdbc.queryForObject("SELECT assessment_id FROM questions WHERE id = ?",
                UUID.class, manual.id())).isEqualTo(assessment.id());
    }

    @Test
    void linkedQuestionPositionsAreAssessmentLocalAndDraftDeletionReturnsBankQuestions() {
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken admin = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        QuestionRequest request = new QuestionRequest(
                "Choose the right answer", List.of("One", "Two"), List.of(0), "SINGLE_CHOICE");
        var first = assessments.createQuestionBank(course, List.of(request), admin).getFirst();
        AssessmentResponse firstDraft = assessments.create(course,
                new AssessmentRequest("First draft", 75, 1, List.of(first.id())), admin);
        var second = assessments.createQuestionBank(course, List.of(request), admin).getFirst();
        assertThat(second.position()).isEqualTo(1);

        assessments.deleteDraft(firstDraft.id(), admin);
        var bank = assessments.questionBank(course, admin);
        assertThat(bank).hasSize(2);
        assertThat(bank).extracting(QuestionResponse::position).containsExactly(1, 1);

        AssessmentResponse nextDraft = assessments.create(course,
                new AssessmentRequest("Next draft", 75, 1,
                        bank.stream().map(QuestionResponse::id).toList()), admin);
        assertThat(jdbc.queryForList(
                "SELECT position FROM questions WHERE assessment_id = ? ORDER BY position",
                Integer.class, nextDraft.id())).containsExactly(1, 2);
    }

    @Test
    void deletingAQuestionLinkedDuringOwnershipCheckReportsAConflict() {
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken trainer = jwt(UUID.randomUUID(), "ROLE_TRAINER");
        JwtAuthenticationToken admin = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        QuestionResponse question = assessments.createQuestionBank(course, List.of(
                new QuestionRequest("Race", List.of("One", "Two"), List.of(0), "SINGLE_CHOICE")), admin)
                .getFirst();
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Race", 75, 1, null), admin);
        CourseOwnershipClient ownership = mock(CourseOwnershipClient.class);
        doAnswer(invocation -> {
            jdbc.update("UPDATE questions SET assessment_id = ? WHERE id = ?", assessment.id(), question.id());
            return null;
        }).when(ownership).requireOwner(course, trainer);
        AssessmentService concurrentDelete =
                new AssessmentService(jdbc, json, outbox, ownership, transactions);

        assertThatThrownBy(() -> concurrentDelete.deleteQuestionBankItem(question.id(), trainer))
                .isInstanceOf(ConflictException.class);
        assertThat(jdbc.queryForObject("SELECT assessment_id FROM questions WHERE id = ?",
                UUID.class, question.id())).isEqualTo(assessment.id());
    }

    @Test
    void gradesMultiChoiceQuestionsWithLargePointValuesWithoutOverflow() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());
        JwtAuthenticationToken admin = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Large score", 100, 1, null), admin);
        var question = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Select both", List.of("First", "Second", "Third", "Fourth", "Fifth"),
                List.of(0, 4), "MULTI_CHOICE", 30_000_000), admin);
        assessments.publish(assessment.id(), admin);

        AttemptResponse result = assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(0, 4)))),
                jwt(learner, "ROLE_LEARNER"));

        assertThat(result.passed()).isTrue();
        assertThat(result.score()).isEqualTo(30_000_000);
        assertThat(result.maximumScore()).isEqualTo(30_000_000);
    }

    @Test
    void learnersCanOnlyReadPublishedAssessmentsForConfirmedCourses() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID outsider = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken admin = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Enrolled learners only", 50, 1, null), admin);
        assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Question", List.of("A", "B"), List.of(0), "SINGLE_CHOICE"), admin);
        assessments.publish(assessment.id(), admin);

        mockMvc.perform(get("/api/v1/courses/{courseId}/assessments", course)
                        .with(jwtForLearner(outsider)))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/assessments/{id}", assessment.id())
                        .with(jwtForLearner(outsider)))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/assessments/{id}/questions", assessment.id())
                        .with(jwtForLearner(outsider)))
                .andExpect(status().isForbidden());

        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());
        mockMvc.perform(get("/api/v1/courses/{courseId}/assessments", course)
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(assessment.id().toString()));
        mockMvc.perform(get("/api/v1/assessments/{id}", assessment.id())
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/assessments/{id}/questions", assessment.id())
                        .with(jwtForLearner(learner)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].prompt").value("Question"));
    }

    @Test
    void trainerCanCreateAssessmentsOnlyForTheirOwnedCourse() {
        UUID courseId = UUID.randomUUID();
        UUID trainerId = UUID.randomUUID();
        UUID otherTrainerId = UUID.randomUUID();
        var clientBuilder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer courseService = MockRestServiceServer.bindTo(clientBuilder).build();
        AssessmentService securedAssessments =
                new AssessmentService(jdbc, json, outbox,
                        new CourseOwnershipClient(clientBuilder.build()), transactions);
        courseService.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withSuccess("{\"trainerId\":\"" + otherTrainerId + "\"}",
                        MediaType.APPLICATION_JSON));

        assertThatThrownBy(() -> securedAssessments.create(courseId,
                new AssessmentRequest("Unauthorized", 75, 1, null),
                jwt(trainerId, "ROLE_TRAINER")))
                .isInstanceOf(ForbiddenException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM assessments WHERE course_id = ?",
                Integer.class, courseId)).isZero();

        courseService.verify();
        courseService.reset();
        courseService.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withSuccess("{\"trainerId\":\"" + trainerId + "\"}",
                        MediaType.APPLICATION_JSON));
        assertThat(securedAssessments.create(courseId,
                new AssessmentRequest("Owned assessment", 75, 1, null),
                jwt(trainerId, "ROLE_TRAINER")).title()).isEqualTo("Owned assessment");
        courseService.verify();
    }

    @Test
    void trainerAssessmentActionsUsePersistentQuestionBankResultsAndArchiveEndpoints() throws Exception {
        UUID trainer = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken admin = jwt(trainer, "ROLE_ADMIN");
        assertThatThrownBy(() -> assessments.createQuestionBank(course, null, admin))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.createQuestionBank(course, List.of(), admin))
                .isInstanceOf(BadRequestException.class);

        String bankResponse = mockMvc.perform(post("/api/v1/courses/{courseId}/question-bank/batch", course)
                        .with(jwtForAdmin(trainer))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                [{"prompt":"Which option is correct?","options":["A","B","C","D"],
                                  "correctAnswers":[0],"type":"SINGLE_CHOICE","points":3}]
                                """))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        UUID questionId = UUID.fromString(json.readTree(bankResponse).get(0).path("id").asString());
        mockMvc.perform(post("/api/v1/courses/{courseId}/question-bank", course)
                        .with(jwtForAdmin(trainer))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"prompt":"Unused question","options":["A","B","C","D"],
                                 "correctAnswers":[0],"points":2}
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.type").value("SINGLE_CHOICE"))
                .andExpect(jsonPath("$.points").value(2));
        String bankItems = mockMvc.perform(get("/api/v1/courses/{courseId}/question-bank", course)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        UUID unusedQuestionId = UUID.fromString(json.readTree(bankItems).get(1).path("id").asString());
        mockMvc.perform(delete("/api/v1/question-bank/{questionId}", unusedQuestionId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isNoContent());
        mockMvc.perform(post("/api/v1/courses/{courseId}/question-bank/batch", course)
                        .with(jwtForAdmin(trainer))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("[]"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(delete("/api/v1/question-bank/{questionId}", UUID.randomUUID())
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isNotFound());

        mockMvc.perform(get("/api/v1/courses/{courseId}/question-bank", course)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].prompt").value("Which option is correct?"));

        String draftResponse = mockMvc.perform(post("/api/v1/courses/{courseId}/assessments", course)
                        .with(jwtForAdmin(trainer))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Question bank draft","attemptLimit":1,"questionIds":["%s"]}
                                """.formatted(questionId)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        UUID draftId = UUID.fromString(json.readTree(draftResponse).path("id").asString());
        mockMvc.perform(delete("/api/v1/question-bank/{questionId}", questionId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/v1/assessments/{id}", draftId).with(jwtForAdmin(trainer)))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/api/v1/courses/{courseId}/question-bank", course)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(questionId.toString()));

        String assessmentResponse = mockMvc.perform(post("/api/v1/courses/{courseId}/assessments", course)
                        .with(jwtForAdmin(trainer))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Published quiz","attemptLimit":2,"questionIds":["%s"]}
                                """.formatted(questionId)))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        UUID assessmentId = UUID.fromString(json.readTree(assessmentResponse).path("id").asString());
        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());

        mockMvc.perform(patch("/api/v1/assessments/{id}/publish", assessmentId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PUBLISHED"));
        mockMvc.perform(post("/api/v1/assessments/{id}/attempts", assessmentId)
                        .with(jwtForLearner(learner))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"answers":[{"questionId":"%s","selectedOptions":[0]}]}
                                """.formatted(questionId)))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.score").value(3));
        mockMvc.perform(get("/api/v1/assessments/{id}/results", assessmentId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].learnerId").value(learner.toString()))
                .andExpect(jsonPath("$[0].score").value(3));
        mockMvc.perform(patch("/api/v1/assessments/{id}/archive", assessmentId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ARCHIVED"));
        mockMvc.perform(patch("/api/v1/assessments/{id}/archive", assessmentId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isConflict());
        mockMvc.perform(delete("/api/v1/assessments/{id}", assessmentId)
                        .with(jwtForAdmin(trainer)))
                .andExpect(status().isConflict());
    }

    @Test
    void assessmentRejectsInvalidLifecycleAndAnswerStates() {
        UUID trainer = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken author = jwt(trainer, "ROLE_ADMIN");
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("  Draft  ", null, null, null), author);
        assertThat(assessments.get(assessment.id(), author).attemptLimit()).isEqualTo(1);

        assertThatThrownBy(() -> assessments.publish(assessment.id(), author)).isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.get(UUID.randomUUID(), author)).isInstanceOf(NotFoundException.class);
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of()), jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        var question = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Question", List.of("A", "B", "C", "D"), List.of(0), "SINGLE_CHOICE"), author);
        assessments.publish(assessment.id(), author);
        assertThatThrownBy(() -> assessments.publish(assessment.id(), author)).isInstanceOf(ConflictException.class);
        assertThatThrownBy(() -> assessments.approveQuestion(assessment.id(), question.id(), author))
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
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(9)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);
        assertThatThrownBy(() -> assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(UUID.randomUUID(), List.of(0)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        AssessmentResponse empty = assessments.create(course,
                new AssessmentRequest("No questions", 50, 1, null), author);
        jdbc.update("UPDATE assessments SET status = 'PUBLISHED', published_at = now() WHERE id = ?", empty.id());
        assertThatThrownBy(() -> assessments.submit(empty.id(),
                new AttemptRequest(List.of()), jwt(learnerWithEnrolment, "ROLE_LEARNER")))
                .isInstanceOf(BadRequestException.class);

        AssessmentResponse wrongAnswers = assessments.create(course,
                new AssessmentRequest("Wrong answer", 50, 1, null), author);
        var wrongQuestion = assessments.addQuestion(wrongAnswers.id(), new QuestionRequest(
                "Pick A", List.of("A", "B", "C", "D"), List.of(0), null), author);
        assessments.publish(wrongAnswers.id(), author);
        AttemptResponse failed = assessments.submit(wrongAnswers.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(wrongQuestion.id(), List.of(1)))),
                jwt(learnerWithEnrolment, "ROLE_LEARNER"));
        assertThat(failed.passed()).isFalse();
    }

    @Test
    void selectedQuestionIdsAndDraftApprovalBranchAreValidated() {
        UUID trainer = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken author = jwt(trainer, "ROLE_ADMIN");
        UUID missingQuestion = UUID.randomUUID();

        assertThatThrownBy(() -> assessments.create(course,
                new AssessmentRequest("Selection", 75, 1, List.of(missingQuestion)),
                author))
                .isInstanceOf(ConflictException.class);

        UUID availableQuestion = UUID.randomUUID();
        jdbc.update("""
                INSERT INTO questions
                (id, course_id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                VALUES (?, ?, NULL, 1, 'Available', 'SINGLE_CHOICE', '["A","B","C","D"]'::jsonb,
                        '[0]'::jsonb, 'AI_DRAFT', 'DRAFT')
                """, availableQuestion, course);
        AssessmentResponse selected = assessments.create(course,
                new AssessmentRequest("Selection", 75, 1, List.of(availableQuestion)),
                author);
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
                (id, course_id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                VALUES (?, ?, ?, 1, 'Draft', 'SINGLE_CHOICE', '["A","B","C","D"]'::jsonb,
                        '[0]'::jsonb, 'AI_DRAFT', 'DRAFT')
                """, draftQuestion, course, assessmentId);
        assertThat(assessments.approveQuestion(assessmentId, draftQuestion, author).status())
                .isEqualTo("APPROVED");
        assertThatThrownBy(() -> assessments.approveQuestion(assessmentId, UUID.randomUUID(), author))
                .isInstanceOf(ConflictException.class);
    }

    @Test
    void questionValidationCoversNullDuplicatesAndQuestionTypes() {
        UUID course = UUID.randomUUID();
        JwtAuthenticationToken author = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Validation", 75, 1, null), author);

        List<QuestionRequest> invalid = List.of(
                new QuestionRequest("Q", null, List.of(0), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of(), List.of(0), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A"), null, "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A"), List.of(), "SINGLE_CHOICE"),
                new QuestionRequest("Q", java.util.Arrays.asList((String) null, "B"), List.of(0), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of(" ", "B"), List.of(0), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A", " a "), List.of(0), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A"), java.util.Arrays.asList((Integer) null), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A"), List.of(1), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A", "B"), List.of(0, 0), "MULTI_CHOICE"),
                new QuestionRequest("Q", List.of("A", "B"), List.of(0, 1), "SINGLE_CHOICE"),
                new QuestionRequest("Q", List.of("A", "B", "C"), List.of(0), "TRUE_FALSE"),
                new QuestionRequest("Q", List.of("True", "False"), List.of(0, 1), "TRUE_FALSE"));
        for (QuestionRequest request : invalid) {
            assertThatThrownBy(() -> assessments.addQuestion(assessment.id(), request, author))
                    .isInstanceOf(BadRequestException.class);
        }

        assertThat(assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Multi", List.of("A", "B"), List.of(0, 1), "MULTI_CHOICE"), author).status())
                .isEqualTo("APPROVED");
        assertThat(assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Boolean", List.of("True", "False"), List.of(0), "TRUE_FALSE"), author).status())
                .isEqualTo("APPROVED");
    }

    @Test
    void answerValidationCoversMissingAndRepeatedSelections() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());
        JwtAuthenticationToken author = jwt(UUID.randomUUID(), "ROLE_ADMIN");
        JwtAuthenticationToken learnerJwt = jwt(learner, "ROLE_LEARNER");
        AssessmentResponse assessment = assessments.create(course,
                new AssessmentRequest("Multi-select", 50, 1, null), author);
        var question = assessments.addQuestion(assessment.id(), new QuestionRequest(
                "Choose both", List.of("A", "B", "C"), List.of(0, 1), "MULTI_CHOICE"), author);
        assessments.publish(assessment.id(), author);

        List<AttemptRequest> invalid = List.of(
                new AttemptRequest(List.of()),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(null, List.of(0)))),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), null))),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of()))),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(),
                        java.util.Arrays.asList((Integer) null)))),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(0, 0)))),
                new AttemptRequest(List.of(
                        new AttemptRequest.AnswerRequest(question.id(), List.of(0)),
                        new AttemptRequest.AnswerRequest(question.id(), List.of(1)))));
        for (AttemptRequest request : invalid) {
            assertThatThrownBy(() -> assessments.submit(assessment.id(), request, learnerJwt))
                    .isInstanceOf(BadRequestException.class);
        }

        assertThat(assessments.submit(assessment.id(),
                new AttemptRequest(List.of(new AttemptRequest.AnswerRequest(question.id(), List.of(0, 1)))),
                learnerJwt).passed()).isTrue();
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
        EnrolmentSagaListener listener = new EnrolmentSagaListener(enrolments, processedEvents, json);
        assertThatThrownBy(() -> listener.handle(
                "{\"eventId\":\"" + UUID.randomUUID() + "\",\"eventType\":\"Other\",\"payload\":{}}"))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"Other","schemaVersion":1,"payload":{}}
                """.formatted(UUID.randomUUID())))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"CourseValidated","schemaVersion":2,"payload":{}}
                """.formatted(UUID.randomUUID())))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> listener.handle(
                "{\"eventId\":\"" + UUID.randomUUID() + "\",\"eventType\":\"CourseValidated\",\"payload\":{}}"))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void contentCompletionAndCourseArchiveEventsAreIdempotent() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        EnrolmentResponse enrolment = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(enrolment.id());

        EnrolmentDomainEventListener listener = new EnrolmentDomainEventListener(enrolments, processedEvents, json);
        UUID completionEvent = UUID.randomUUID();
        String completionTime = Instant.now().toString();
        String completion = """
                {"eventId":"%s","eventType":"CourseCompleted","schemaVersion":1,"occurredAt":"%s","payload":{
                 "learnerId":"%s","courseId":"%s","requiredLessons":1}}
                """.formatted(completionEvent, completionTime, learner, course);
        listener.handle(completion);
        listener.handle(completion);

        assertThat(enrolments.get(enrolment.id(), jwt(learner, "ROLE_LEARNER")).status()).isEqualTo("COMPLETED");
        assertThat(jdbc.queryForObject("""
                SELECT count(*) FROM outbox_event
                WHERE event_type = 'EnrolmentCompleted' AND aggregate_id = ?
                """, Integer.class, enrolment.id())).isEqualTo(1);

        UUID archivedCourse = UUID.randomUUID();
        String archive = """
                {"eventId":"%s","eventType":"CourseArchived","schemaVersion":1,"payload":{
                 "courseId":"%s","status":"ARCHIVED"}}
                """.formatted(UUID.randomUUID(), archivedCourse);
        listener.handle(archive);
        listener.handle(archive);
        assertThatThrownBy(() -> enrolments.request(archivedCourse, jwt(learner, "ROLE_LEARNER")))
                .isInstanceOf(ConflictException.class);

        UUID lessonEvent = UUID.randomUUID();
        String lessonCompleted = """
                {"eventId":"%s","eventType":"LessonCompleted","schemaVersion":1,"payload":{
                 "learnerId":"%s","courseId":"%s","moduleId":"%s","lessonId":"%s",
                 "required":true,"completedAt":"2026-01-01T00:00:00Z"}}
                """.formatted(lessonEvent, learner, course, UUID.randomUUID(), UUID.randomUUID());
        listener.handle(lessonCompleted);
        listener.handle(lessonCompleted);
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM processed_event WHERE event_id = ?",
                Integer.class, lessonEvent)).isEqualTo(1);

        UUID publishedEvent = UUID.randomUUID();
        listener.handle("""
                {"eventId":"%s","eventType":"CoursePublished","schemaVersion":1,"payload":{
                 "courseId":"%s","trainerId":"%s","status":"PUBLISHED"}}
                """.formatted(publishedEvent, UUID.randomUUID(), UUID.randomUUID()));
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM processed_event WHERE event_id = ?",
                Integer.class, publishedEvent)).isZero();

        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"CourseArchived","schemaVersion":1,
                 "payload":{"courseId":"%s","status":"PUBLISHED"}}
                """.formatted(UUID.randomUUID(), UUID.randomUUID())))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"CourseCompleted","schemaVersion":1,
                 "payload":{"learnerId":"%s","courseId":"%s","requiredLessons":0}}
                """.formatted(UUID.randomUUID(), learner, course)))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"CourseCompleted","schemaVersion":1,
                 "payload":{"learnerId":"%s","courseId":"%s"}}
                """.formatted(UUID.randomUUID(), learner, course)))
                .isInstanceOf(IllegalArgumentException.class);
        listener.handle("""
                {"eventId":"%s","eventType":"SomethingElse","schemaVersion":1,"payload":{}}
                """.formatted(UUID.randomUUID()));
        assertThatThrownBy(() -> listener.handle("""
                {"eventId":"%s","eventType":"LessonCompleted","schemaVersion":1,
                 "payload":{"courseId":"%s","learnerId":"%s"}}
                """.formatted(UUID.randomUUID(), course, learner)))
                .isInstanceOf(IllegalArgumentException.class);
        enrolments.completeCourse(UUID.randomUUID(), course, Instant.now());
    }

    @Test
    void delayedCompletionDoesNotCompleteAReenrolment() {
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        EnrolmentResponse first = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(first.id());
        Instant firstCompletionTime = first.requestedAt().plusMillis(1);
        enrolments.withdraw(first.id(), jwt(learner, "ROLE_LEARNER"));

        EnrolmentResponse renewed = enrolments.request(course, jwt(learner, "ROLE_LEARNER"));
        enrolments.confirm(renewed.id());
        EnrolmentDomainEventListener listener = new EnrolmentDomainEventListener(enrolments, processedEvents, json);
        listener.handle("""
                {"eventId":"%s","eventType":"CourseCompleted","schemaVersion":1,"occurredAt":"%s","payload":{
                 "learnerId":"%s","courseId":"%s","requiredLessons":1}}
                """.formatted(UUID.randomUUID(), firstCompletionTime, learner, course));

        assertThat(enrolments.get(renewed.id(), jwt(learner, "ROLE_LEARNER")).status()).isEqualTo("CONFIRMED");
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

    private static RequestPostProcessor jwtForLearner(UUID subject) {
        return org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt()
                .jwt(token -> token.subject(subject.toString())
                        .claim(SecurityConfig.ROLES_CLAIM, List.of("LEARNER")))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }

    private static RequestPostProcessor jwtForAdmin(UUID subject) {
        return org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt()
                .jwt(token -> token.subject(subject.toString())
                        .claim(SecurityConfig.ROLES_CLAIM, List.of("ADMIN")))
                .authorities(SecurityConfig.rolesAuthoritiesConverter());
    }
}
