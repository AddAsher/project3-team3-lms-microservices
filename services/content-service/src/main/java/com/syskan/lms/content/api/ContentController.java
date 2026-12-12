package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.LessonDetailResponse;
import com.syskan.lms.content.api.dto.LessonRequest;
import com.syskan.lms.content.api.dto.LessonResponse;
import com.syskan.lms.content.api.dto.ModuleRequest;
import com.syskan.lms.content.api.dto.ModuleResponse;
import com.syskan.lms.content.api.dto.ReorderRequest;
import com.syskan.lms.content.application.ContentAuthoringService;
import com.syskan.lms.content.application.ContentQueryService;
import com.syskan.lms.content.application.ModuleWithLessons;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.security.Caller;
import jakarta.validation.Valid;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

/**
 * Course content (FR-009), with the same paths and bodies as the P2 monolith's ContentController
 * (P2-BE-006), so the P2 frontend works unchanged. Only trainers and admins can change content;
 * ownership and enrolment are checked in the application layer.
 */
@RestController
@RequestMapping("/api/v1")
@PreAuthorize("hasAnyRole('ADMIN', 'TRAINER')")
public class ContentController {

    private final ContentAuthoringService authoring;
    private final ContentQueryService queries;

    public ContentController(ContentAuthoringService authoring, ContentQueryService queries) {
        this.authoring = authoring;
        this.queries = queries;
    }

    /** The whole outline: modules in order, each with its lessons in order. Learners must be enrolled. */
    @GetMapping("/courses/{courseId}/modules")
    @PreAuthorize("isAuthenticated()")
    public List<ModuleResponse> getCourseContent(@PathVariable UUID courseId, Authentication auth) {
        return ContentMapper.toResponse(queries.getOutline(courseId, Caller.from(auth)));
    }

    @PostMapping("/courses/{courseId}/modules")
    @ResponseStatus(HttpStatus.CREATED)
    public ModuleResponse addModule(@PathVariable UUID courseId, @Valid @RequestBody ModuleRequest body,
            Authentication auth) {
        CourseModule module = authoring.addModule(courseId, body.title(), body.description(), Caller.from(auth));
        return ContentMapper.toResponse(module, List.of());
    }

    @PutMapping("/courses/{courseId}/modules/order")
    public List<ModuleResponse> reorderModules(@PathVariable UUID courseId, @Valid @RequestBody ReorderRequest body,
            Authentication auth) {
        return ContentMapper.toResponse(authoring.reorderModules(courseId, body.ids(), Caller.from(auth)));
    }

    @PutMapping("/modules/{moduleId}")
    public ModuleResponse updateModule(@PathVariable UUID moduleId, @Valid @RequestBody ModuleRequest body,
            Authentication auth) {
        ModuleWithLessons updated = authoring.updateModule(moduleId, body.title(), body.description(),
                Caller.from(auth));
        return ContentMapper.toResponse(updated.module(), updated.lessons());
    }

    @DeleteMapping("/modules/{moduleId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteModule(@PathVariable UUID moduleId, Authentication auth) {
        authoring.deleteModule(moduleId, Caller.from(auth));
    }

    @PostMapping("/modules/{moduleId}/lessons")
    @ResponseStatus(HttpStatus.CREATED)
    public LessonResponse addLesson(@PathVariable UUID moduleId, @Valid @RequestBody LessonRequest body,
            Authentication auth) {
        return ContentMapper.toResponse(authoring.addLesson(moduleId, body.toDetails(), Caller.from(auth)).lesson());
    }

    @PutMapping("/modules/{moduleId}/lessons/order")
    public List<LessonResponse> reorderLessons(@PathVariable UUID moduleId, @Valid @RequestBody ReorderRequest body,
            Authentication auth) {
        return authoring.reorderLessons(moduleId, body.ids(), Caller.from(auth)).stream()
                .map(ContentMapper::toResponse)
                .toList();
    }

    /** One lesson with its text. New in P3: used by enrolment-assessment-service for AI quiz drafting. */
    @GetMapping("/lessons/{lessonId}")
    @PreAuthorize("isAuthenticated()")
    public LessonDetailResponse getLesson(@PathVariable UUID lessonId, Authentication auth) {
        return ContentMapper.toDetail(queries.getLesson(lessonId, Caller.from(auth)));
    }

    @PutMapping("/lessons/{lessonId}")
    public LessonResponse updateLesson(@PathVariable UUID lessonId, @Valid @RequestBody LessonRequest body,
            Authentication auth) {
        return ContentMapper.toResponse(
                authoring.updateLesson(lessonId, body.toDetails(), Caller.from(auth)).lesson());
    }

    @DeleteMapping("/lessons/{lessonId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteLesson(@PathVariable UUID lessonId, Authentication auth) {
        authoring.deleteLesson(lessonId, Caller.from(auth));
    }
}
