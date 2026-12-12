package com.syskan.lms.content.api;

import com.syskan.lms.content.api.dto.CourseContentResponse;
import com.syskan.lms.content.api.dto.CreateLessonRequest;
import com.syskan.lms.content.api.dto.CreateModuleRequest;
import com.syskan.lms.content.api.dto.LessonResponse;
import com.syskan.lms.content.api.dto.ModuleResponse;
import com.syskan.lms.content.api.dto.ReorderRequest;
import com.syskan.lms.content.application.ContentAuthoringService;
import com.syskan.lms.content.application.ContentQueryService;
import com.syskan.lms.content.application.LessonDetail;
import com.syskan.lms.content.domain.CourseModule;
import com.syskan.lms.content.security.Caller;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Modules and lessons (FR-009). Paths and bodies follow contracts/openapi/content-service.yaml.
 * Role checks happen here; ownership and enrolment checks happen in the application layer.
 */
@RestController
@RequestMapping("/api/v1")
public class ContentController {

    private static final String AUTHOR = "hasAnyRole('TRAINER', 'ADMIN')";

    private final ContentAuthoringService authoring;
    private final ContentQueryService queries;

    public ContentController(ContentAuthoringService authoring, ContentQueryService queries) {
        this.authoring = authoring;
        this.queries = queries;
    }

    @GetMapping("/courses/{courseId}/content")
    public CourseContentResponse getCourseContent(@PathVariable UUID courseId, Authentication auth) {
        return ContentMapper.toResponse(queries.getOutline(courseId, Caller.from(auth)));
    }

    @PostMapping("/courses/{courseId}/modules")
    @PreAuthorize(AUTHOR)
    public ResponseEntity<ModuleResponse> createModule(@PathVariable UUID courseId,
            @Valid @RequestBody CreateModuleRequest body, Authentication auth) {
        CourseModule module = authoring.createModule(courseId, body.title(), Caller.from(auth));
        return ResponseEntity.created(URI.create("/api/v1/courses/" + courseId + "/content"))
                .body(ContentMapper.toResponse(module));
    }

    @PatchMapping("/modules/{moduleId}/order")
    @PreAuthorize(AUTHOR)
    public CourseContentResponse reorderModule(@PathVariable UUID moduleId,
            @Valid @RequestBody ReorderRequest body, Authentication auth) {
        return ContentMapper.toResponse(authoring.moveModule(moduleId, body.position(), Caller.from(auth)));
    }

    @PostMapping("/modules/{moduleId}/lessons")
    @PreAuthorize(AUTHOR)
    public ResponseEntity<LessonResponse> createLesson(@PathVariable UUID moduleId,
            @Valid @RequestBody CreateLessonRequest body, Authentication auth) {
        boolean required = body.required() == null || body.required();
        LessonDetail lesson = authoring.createLesson(moduleId, body.title(), body.bodyText(), required,
                Caller.from(auth));
        return ResponseEntity.created(URI.create("/api/v1/lessons/" + lesson.lesson().getId()))
                .body(ContentMapper.toResponse(lesson));
    }

    @GetMapping("/lessons/{lessonId}")
    public LessonResponse getLesson(@PathVariable UUID lessonId, Authentication auth) {
        return ContentMapper.toResponse(queries.getLesson(lessonId, Caller.from(auth)));
    }

    @PatchMapping("/lessons/{lessonId}/order")
    @PreAuthorize(AUTHOR)
    public CourseContentResponse reorderLesson(@PathVariable UUID lessonId,
            @Valid @RequestBody ReorderRequest body, Authentication auth) {
        return ContentMapper.toResponse(authoring.moveLesson(lessonId, body.position(), Caller.from(auth)));
    }
}
