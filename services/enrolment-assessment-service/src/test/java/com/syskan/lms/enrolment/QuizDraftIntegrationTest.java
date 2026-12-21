package com.syskan.lms.enrolment;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.enrolment.api.QuizDraftController;
import com.syskan.lms.enrolment.application.QuizDraftGenerator;
import com.syskan.lms.enrolment.application.QuizDraftStorage;
import com.syskan.lms.enrolment.application.QuizDraftUnavailableException;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import com.syskan.lms.enrolment.common.ServiceUnavailableException;
import com.syskan.lms.enrolment.support.AbstractIntegrationTest;
import java.util.List;
import java.util.UUID;
import java.time.Duration;
import io.github.resilience4j.bulkhead.Bulkhead;
import io.github.resilience4j.bulkhead.BulkheadConfig;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.ai.chat.messages.AssistantMessage;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.ai.chat.model.ChatResponse;
import org.springframework.ai.chat.model.Generation;
import org.springframework.ai.chat.prompt.Prompt;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cloud.client.circuitbreaker.CircuitBreakerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.json.JsonMapper;

class QuizDraftIntegrationTest extends AbstractIntegrationTest {
    @Autowired private QuizDraftStorage storage;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private JsonMapper json;
    @Autowired private CircuitBreakerFactory<?, ?> breakers;
    private final UUID assessmentId = UUID.randomUUID();
    private final UUID courseId = UUID.randomUUID();
    private final UUID owner = UUID.randomUUID();
    private final UUID lessonId = UUID.randomUUID();
    private final JwtAuthenticationToken caller = new JwtAuthenticationToken(
            Jwt.withTokenValue("token").header("alg", "RS256").subject(owner.toString()).build(),
            List.of(new SimpleGrantedAuthority("ROLE_TRAINER")));
    private final ChatModel model = mock(ChatModel.class);
    private ObjectProvider<ChatModel> provider;
    private QuizDraftController controller;
    private MockRestServiceServer courses;
    private MockRestServiceServer content;

    @BeforeEach
    @SuppressWarnings("unchecked")
    void setUpDraft() {
        jdbc.update("INSERT INTO assessments VALUES (?, ?, 'Draft quiz', 'DRAFT', 75)", assessmentId, courseId);
        var courseBuilder = RestClient.builder().baseUrl("http://courses");
        var contentBuilder = RestClient.builder().baseUrl("http://content");
        courses = MockRestServiceServer.bindTo(courseBuilder).build();
        content = MockRestServiceServer.bindTo(contentBuilder).build();
        provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(model);
        when(model.call(any(Prompt.class))).thenReturn(new ChatResponse(List.of(new Generation(new AssistantMessage("""
                [{"prompt":"What is Java?","options":["A language","A planet","A fruit","A river"],"correctIndex":0}]
                """)))));
        controller = new QuizDraftController(storage,
                new com.syskan.lms.enrolment.application.CourseOwnershipClient(courseBuilder.build()),
                contentBuilder.build(), breakers, provider, json,
                Bulkhead.of("testQuizModel", BulkheadConfig.ofDefaults()), 3, Duration.ofMillis(200));
    }

    @Test
    void storesTheGeneratedQuestionAsAnUnapprovedDraft() {
        expectOwner(owner);
        expectLesson(courseId);
        var saved = controller.draft(assessmentId, request(), caller);
        assertThat(saved).hasSize(1);
        var first = saved.getFirst();
        assertThat(first.position()).isEqualTo(1);
        assertThat(first.status()).isEqualTo("DRAFT");
        assertThat(jdbc.queryForMap("SELECT source, status FROM questions WHERE id = ?", first.id()))
                .containsEntry("source", "AI_DRAFT").containsEntry("status", "DRAFT");
        courses.verify();
        content.verify();
    }

    @Test
    void returnsUnsavedSuggestionsForTheQuestionBank() {
        expectOwner(owner);
        expectLesson(courseId);

        var suggestions = controller.draftQuestionBankQuestions(
                new QuizDraftController.CourseDraftRequest(courseId, lessonId, 1), caller);

        assertThat(suggestions).hasSize(1);
        assertThat(suggestions.getFirst().correctIndex()).isZero();
        assertThat(jdbc.queryForObject(
                "SELECT count(*) FROM questions WHERE course_id = ?", Integer.class, courseId)).isZero();
        courses.verify();
        content.verify();
    }

    @Test
    void rejectsNonOwnersAndLessonsFromAnotherCourse() {
        expectOwner(UUID.randomUUID());
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(ForbiddenException.class);
        courses.reset();

        expectOwner(owner);
        expectLesson(UUID.randomUUID());
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(BadRequestException.class);
    }

    @Test
    void adminCanDraftForAnotherTrainerWithoutSkippingTheLessonCheck() {
        var admin = new JwtAuthenticationToken(
                Jwt.withTokenValue("token").header("alg", "RS256").subject(UUID.randomUUID().toString()).build(),
                List.of(new SimpleGrantedAuthority("ROLE_ADMIN")));
        expectLesson(courseId);
        assertThat(controller.draft(assessmentId, request(), admin)).hasSize(1);
        courses.verify();
        content.verify();
    }

    @Test
    void quizDraftRouteAdmitsAdminsAndRejectsLearners() throws Exception {
        String path = "/api/v1/assessments/" + UUID.randomUUID() + "/questions/ai-draft";
        String body = json.writeValueAsString(request());
        mockMvc.perform(post(path).with(jwtWithRoles("ADMIN")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNotFound());
        mockMvc.perform(post(path).with(jwtWithRoles("LEARNER")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isForbidden());

        String bankDraftBody = json.writeValueAsString(
                new QuizDraftController.CourseDraftRequest(courseId, lessonId, 1));
        mockMvc.perform(post("/api/v1/assessments/ai-drafts")
                        .with(jwtWithRoles("LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bankDraftBody))
                .andExpect(status().isForbidden());
    }

    @Test
    void reportsContentOutageAndDoesNotStoreQuestions() {
        expectOwner(owner);
        content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));
        content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));
        content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(QuizDraftUnavailableException.class);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM questions WHERE assessment_id = ?",
                Integer.class, assessmentId)).isZero();
    }

    @Test
    void retriesTransientContentErrorsBeforeDrafting() {
        expectOwner(owner);
        content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.SERVICE_UNAVAILABLE));
        expectLesson(courseId);
        var saved = controller.draft(assessmentId, request(), caller);
        assertThat(saved).hasSize(1);
        courses.verify();
        content.verify();
    }

    @Test
    void retriesConnectionFailuresAndStopsAfterTheConfiguredAttempts() {
        expectOwner(owner);
        content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(request -> { throw new java.io.IOException("Connection reset"); });
        expectLesson(courseId);
        assertThat(controller.draft(assessmentId, request(), caller)).hasSize(1);
        courses.verify();
        content.verify();

        courses.reset();
        content.reset();
        expectOwner(owner);
        for (int attempt = 0; attempt < 3; attempt++) {
            content.expect(once(), requestTo("http://content/api/v1/lessons/" + lessonId))
                    .andRespond(request -> { throw new java.io.IOException("Connection reset"); });
        }
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(QuizDraftUnavailableException.class);
        courses.verify();
        content.verify();
    }

    @Test
    void rejectsMissingPublishedAndChangedAssessments() {
        assertThatThrownBy(() -> storage.draftCourseId(UUID.randomUUID())).isInstanceOf(NotFoundException.class);
        var question = new QuizDraftGenerator.Draft("Question", List.of("A", "B", "C", "D"), 0);
        assertThatThrownBy(() -> storage.save(assessmentId, UUID.randomUUID(), List.of(question)))
                .isInstanceOf(ConflictException.class);
        jdbc.update("UPDATE assessments SET status = 'PUBLISHED' WHERE id = ?", assessmentId);
        assertThatThrownBy(() -> storage.save(assessmentId, courseId, List.of(question)))
                .isInstanceOf(ConflictException.class);
    }

    private QuizDraftController.DraftRequest request() {
        return new QuizDraftController.DraftRequest(lessonId, 1);
    }

    private void expectOwner(UUID expected) {
        courses.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andExpect(header("Authorization", "Bearer token"))
                .andRespond(withSuccess("{\"trainerId\":\"" + expected + "\"}", MediaType.APPLICATION_JSON));
    }

    private void expectLesson(UUID lessonCourse) {
        content.expect(requestTo("http://content/api/v1/lessons/" + lessonId))
                .andExpect(header("Authorization", "Bearer token"))
                .andRespond(withSuccess("{\"courseId\":\"" + lessonCourse + "\",\"bodyText\":\"Java lesson\"}",
                        MediaType.APPLICATION_JSON));
    }

    @Test
    void handlesCourseLookupFailures() {
        for (var code : List.of(HttpStatus.NOT_FOUND, HttpStatus.BAD_GATEWAY)) {
            courses.expect(requestTo("http://courses/api/v1/courses/" + courseId)).andRespond(withStatus(code));
            Class<? extends RuntimeException> expected = code == HttpStatus.NOT_FOUND
                    ? NotFoundException.class
                    : code.is4xxClientError() ? ForbiddenException.class : ServiceUnavailableException.class;
            assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller)).isInstanceOf(expected);
            courses.reset();
        }
        courses.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(request -> { throw new java.io.IOException("Network unavailable"); });
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(ServiceUnavailableException.class);
        courses.reset();

        courses.expect(requestTo("http://courses/api/v1/courses/" + courseId)).andRespond(withStatus(HttpStatus.NO_CONTENT));
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller)).isInstanceOf(ForbiddenException.class);
    }

    @Test
    void handlesNoProviderOrMissingLesson() {
        expectOwner(owner);
        when(provider.getIfAvailable()).thenReturn(null);
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(QuizDraftUnavailableException.class);
        when(provider.getIfAvailable()).thenReturn(model);
        courses.reset();

        expectOwner(owner);
        content.expect(requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(NotFoundException.class);
        courses.reset();
        content.reset();

        expectOwner(owner);
        content.expect(requestTo("http://content/api/v1/lessons/" + lessonId))
                .andRespond(withStatus(HttpStatus.NO_CONTENT));
        assertThatThrownBy(() -> controller.draft(assessmentId, request(), caller))
                .isInstanceOf(BadRequestException.class);
    }
}
