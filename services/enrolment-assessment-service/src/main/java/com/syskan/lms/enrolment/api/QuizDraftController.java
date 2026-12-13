package com.syskan.lms.enrolment.api;

import com.syskan.lms.enrolment.application.QuizDraftGenerator;
import com.syskan.lms.enrolment.application.QuizDraftStorage;
import com.syskan.lms.enrolment.application.QuizDraftUnavailableException;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;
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
    private final RestClient courses;
    private final RestClient content;
    private final CircuitBreakerFactory<?, ?> breakers;
    private final ObjectProvider<ChatModel> models;
    private final JsonMapper json;

    public QuizDraftController(QuizDraftStorage storage, @Qualifier("quizCourseClient") RestClient courses,
            @Qualifier("quizContentClient") RestClient content, CircuitBreakerFactory<?, ?> breakers,
            ObjectProvider<ChatModel> models, JsonMapper json) {
        this.storage = storage;
        this.courses = courses;
        this.content = content;
        this.breakers = breakers;
        this.models = models;
        this.json = json;
    }

    @PostMapping("/api/v1/assessments/{id}/questions/ai-draft")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public List<QuizDraftStorage.SavedQuestion> draft(@PathVariable UUID id, @Valid @RequestBody DraftRequest request,
            JwtAuthenticationToken caller) {
        UUID courseId = storage.draftCourseId(id);
        String token = caller.getToken().getTokenValue();
        if (caller.getAuthorities().stream().noneMatch(role -> role.getAuthority().equals("ROLE_ADMIN"))) {
            requireCourseOwner(courseId, token, caller.getToken().getSubject());
        }
        ChatModel model = models.getIfAvailable();
        if (model == null) {
            throw new QuizDraftUnavailableException("No quiz model is configured");
        }
        Lesson lesson = fetchLesson(request.lessonId(), token);
        if (lesson == null || !courseId.equals(lesson.courseId())) {
            throw new BadRequestException("The lesson must belong to the assessment course");
        }
        return storage.save(id, courseId, new QuizDraftGenerator(model, json).generate(lesson.bodyText(), request.count()));
    }

    private void requireCourseOwner(UUID courseId, String token, String subject) {
        CourseOwner owner;
        try {
            owner = courses.get().uri("/api/v1/courses/{id}", courseId)
                    .headers(headers -> headers.setBearerAuth(token)).retrieve().body(CourseOwner.class);
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().is4xxClientError()) {
                throw new ForbiddenException("Only the course owner can draft questions");
            }
            throw new QuizDraftUnavailableException("The course service is unavailable");
        } catch (RestClientException ex) {
            throw new QuizDraftUnavailableException("The course service is unavailable");
        }
        if (owner == null || !String.valueOf(owner.trainerId()).equals(subject)) {
            throw new ForbiddenException("Only the course owner can draft questions");
        }
    }

    private Lesson fetchLesson(UUID lessonId, String token) {
        return breakers.create("quizLesson").run(() -> content.get()
                        .uri("/api/v1/lessons/{id}", lessonId)
                        .headers(headers -> headers.setBearerAuth(token))
                        .retrieve()
                        .onStatus(status -> status.value() == 404, (httpRequest, response) -> {
                            throw new NotFoundException("Lesson not found");
                        })
                        .body(Lesson.class),
                failure -> {
                    if (failure instanceof NotFoundException notFound) {
                        throw notFound;
                    }
                    throw new QuizDraftUnavailableException("The content service is unavailable");
                });
    }

    public record DraftRequest(@NotNull UUID lessonId, @Min(1) @Max(10) int count) {}
    private record CourseOwner(UUID trainerId) {}
    private record Lesson(UUID courseId, String bodyText) {}
}
