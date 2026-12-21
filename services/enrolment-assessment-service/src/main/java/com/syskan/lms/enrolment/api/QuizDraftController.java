package com.syskan.lms.enrolment.api;

import com.syskan.lms.enrolment.application.QuizDraftGenerator;
import com.syskan.lms.enrolment.application.QuizDraftStorage;
import com.syskan.lms.enrolment.application.QuizDraftUnavailableException;
import com.syskan.lms.enrolment.application.CourseOwnershipClient;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.NotFoundException;
import io.github.resilience4j.bulkhead.Bulkhead;
import io.swagger.v3.oas.annotations.Operation;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;
import java.time.Duration;
import org.springframework.ai.chat.model.ChatModel;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.cloud.client.circuitbreaker.CircuitBreakerFactory;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.json.JsonMapper;

@RestController
public class QuizDraftController {
    private final QuizDraftStorage storage;
    private final CourseOwnershipClient courseOwnership;
    private final RestClient content;
    private final CircuitBreakerFactory<?, ?> breakers;
    private final ObjectProvider<ChatModel> models;
    private final JsonMapper json;
    private final Bulkhead modelBulkhead;
    private final int maxContentAttempts;
    private final Duration contentRetryDelay;

    public QuizDraftController(QuizDraftStorage storage, @Qualifier("quizCourseClient") RestClient courses,
            @Qualifier("quizContentClient") RestClient content, CircuitBreakerFactory<?, ?> breakers,
            ObjectProvider<ChatModel> models, JsonMapper json) {
        this(storage, new CourseOwnershipClient(courses), content, breakers, models, json,
                Bulkhead.of("quizModel", io.github.resilience4j.bulkhead.BulkheadConfig.custom()
                        .maxConcurrentCalls(5)
                        .maxWaitDuration(Duration.ZERO)
                        .build()), 3, Duration.ofMillis(200));
    }

    @org.springframework.beans.factory.annotation.Autowired
    public QuizDraftController(QuizDraftStorage storage, CourseOwnershipClient courseOwnership,
            @Qualifier("quizContentClient") RestClient content, CircuitBreakerFactory<?, ?> breakers,
            ObjectProvider<ChatModel> models, JsonMapper json, Bulkhead modelBulkhead,
            @org.springframework.beans.factory.annotation.Value(
                    "${resilience4j.retry.instances.quizLesson.maxAttempts:3}") int maxContentAttempts,
            @org.springframework.beans.factory.annotation.Value(
                    "${resilience4j.retry.instances.quizLesson.waitDuration:200ms}") Duration contentRetryDelay) {
        this.storage = storage;
        this.courseOwnership = courseOwnership;
        this.content = content;
        this.breakers = breakers;
        this.models = models;
        this.json = json;
        this.modelBulkhead = modelBulkhead;
        this.maxContentAttempts = maxContentAttempts;
        this.contentRetryDelay = contentRetryDelay;
    }

    @PostMapping("/api/v1/assessments/{id}/questions/ai-draft")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<QuizDraftStorage.SavedQuestion> draft(@PathVariable UUID id, @Valid @RequestBody DraftRequest request,
            JwtAuthenticationToken caller) {
        UUID courseId = storage.draftCourseId(id);
        return storage.save(id, courseId, generate(courseId, request.lessonId(), request.count(), caller));
    }

    @PostMapping("/api/v1/assessments/ai-drafts")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    @Operation(summary = "Generate unsaved AI question-bank suggestions for trainer review")
    public List<QuizDraftGenerator.Draft> draftQuestionBankQuestions(
            @Valid @RequestBody CourseDraftRequest request, JwtAuthenticationToken caller) {
        return generate(request.courseId(), request.lessonId(), request.count(), caller);
    }

    private List<QuizDraftGenerator.Draft> generate(
            UUID courseId, UUID lessonId, int count, JwtAuthenticationToken caller) {
        String token = caller.getToken().getTokenValue();
        courseOwnership.requireOwner(courseId, caller);
        ChatModel model = models.getIfAvailable();
        if (model == null) {
            throw new QuizDraftUnavailableException("No quiz model is configured");
        }
        Lesson lesson = breakers.create("quizLesson").run(
                () -> fetchLessonWithRetry(lessonId, token),
                failure -> {
                    if (isMissingLesson(failure)) throw new NotFoundException("Lesson not found");
                    throw new QuizDraftUnavailableException("The content service is unavailable");
                });
        if (lesson == null || !courseId.equals(lesson.courseId())) {
            throw new BadRequestException("The lesson must belong to the selected course");
        }
        return new QuizDraftGenerator(model, json, modelBulkhead, prompt ->
                breakers.create("quizModel").run(() -> model.call(prompt), failure -> {
                    throw new QuizDraftUnavailableException("The quiz model is unavailable");
                })).generate(lesson.bodyText(), count);
    }

    private Lesson fetchLessonWithRetry(UUID lessonId, String token) {
        for (int attempt = 1; ; attempt++) {
            try {
                return content.get()
                        .uri("/api/v1/lessons/{id}", lessonId)
                        .headers(headers -> headers.setBearerAuth(token))
                        .retrieve()
                        .onStatus(status -> status.value() == 404, (httpRequest, response) -> {
                            throw new NotFoundException("Lesson not found");
                        })
                        .body(Lesson.class);
            } catch (RestClientResponseException ex) {
                if (!ex.getStatusCode().is5xxServerError() || attempt >= maxContentAttempts) throw ex;
                pauseBeforeRetry();
            } catch (RestClientException ex) {
                if (attempt >= maxContentAttempts) throw ex;
                pauseBeforeRetry();
            }
        }
    }

    private void pauseBeforeRetry() {
        try {
            Thread.sleep(contentRetryDelay.toMillis());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new QuizDraftUnavailableException("The content-service retry was interrupted");
        }
    }

    private static boolean isMissingLesson(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof NotFoundException
                    || cause instanceof RestClientResponseException response
                            && response.getStatusCode().value() == 404) {
                return true;
            }
        }
        return false;
    }

    public record DraftRequest(@NotNull UUID lessonId, @Min(1) @Max(10) int count) {}
    public record CourseDraftRequest(
            @NotNull UUID courseId, @NotNull UUID lessonId, @Min(1) @Max(10) int count) {}
    private record Lesson(UUID courseId, String bodyText) {}
}
