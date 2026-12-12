package com.syskan.lms.course.api;

import com.syskan.lms.course.api.dto.CourseRequest;
import com.syskan.lms.course.api.dto.CourseResponse;
import com.syskan.lms.course.application.CatalogueService;
import com.syskan.lms.course.common.BadRequestException;
import com.syskan.lms.course.common.UnauthorizedException;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/courses")
public class CatalogueController {
    private static final Set<String> SORT_FIELDS = Set.of("title", "publishedAt", "level", "id");
    private final CatalogueService catalogue;

    public CatalogueController(CatalogueService catalogue) {
        this.catalogue = catalogue;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('LEARNER','TRAINER','ADMIN')")
    public CataloguePage search(@RequestParam(required = false) String q,
            @RequestParam(required = false) UUID categoryId, @RequestParam(required = false) String level,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size,
            @RequestParam(defaultValue = "title,asc") String sort) {
        String[] order = sort.split(",", -1);
        if (page < 0 || size < 1 || size > 100 || order.length != 2 || !SORT_FIELDS.contains(order[0])
                || Sort.Direction.fromOptionalString(order[1]).isEmpty()) {
            throw new BadRequestException("Invalid pagination or sort");
        }
        Sort ordering = Sort.by(Sort.Direction.fromString(order[1]), order[0]);
        if (!order[0].equals("id")) {
            ordering = ordering.and(Sort.by("id"));
        }
        Page<CourseResponse> result = catalogue.search(q, categoryId, level, PageRequest.of(page, size, ordering))
                .map(CourseResponse::from);
        return new CataloguePage(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages());
    }

    @GetMapping("/manage")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public CataloguePage manage(JwtAuthenticationToken caller,
            @RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "20") int size) {
        if (page < 0 || size < 1 || size > 100) {
            throw new BadRequestException("Invalid pagination");
        }
        Page<CourseResponse> result = catalogue.manage(subject(caller), isAdmin(caller),
                PageRequest.of(page, size, Sort.by("title", "id"))).map(CourseResponse::from);
        return new CataloguePage(result.getContent(), result.getNumber(), result.getSize(),
                result.getTotalElements(), result.getTotalPages());
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('LEARNER','TRAINER','ADMIN')")
    public CourseResponse get(@PathVariable UUID id, JwtAuthenticationToken caller) {
        boolean manager = caller.getAuthorities().stream().anyMatch(role ->
                role.getAuthority().equals("ROLE_TRAINER") || role.getAuthority().equals("ROLE_ADMIN"));
        return CourseResponse.from(catalogue.get(id, manager ? subject(caller) : null, isAdmin(caller)));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public ResponseEntity<CourseResponse> create(JwtAuthenticationToken caller, @Valid @RequestBody CourseRequest request) {
        CourseResponse course = CourseResponse.from(catalogue.create(subject(caller), request));
        return ResponseEntity.created(URI.create("/api/v1/courses/" + course.id())).body(course);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public CourseResponse update(@PathVariable UUID id, JwtAuthenticationToken caller,
            @Valid @RequestBody CourseRequest request) {
        return CourseResponse.from(catalogue.update(id, subject(caller), isAdmin(caller), request));
    }

    @PatchMapping("/{id}/publish")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public CourseResponse publish(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return CourseResponse.from(catalogue.publish(id, subject(caller), isAdmin(caller)));
    }

    @PatchMapping("/{id}/archive")
    @PreAuthorize("hasAnyRole('TRAINER','ADMIN')")
    public CourseResponse archive(@PathVariable UUID id, JwtAuthenticationToken caller) {
        return CourseResponse.from(catalogue.archive(id, subject(caller), isAdmin(caller)));
    }

    private static UUID subject(JwtAuthenticationToken caller) {
        try {
            String subject = caller.getToken().getSubject();
            if (subject != null) {
                return UUID.fromString(subject);
            }
        } catch (IllegalArgumentException ignored) {
            // Invalid UUID subjects cannot identify an LMS user.
        }
        throw new UnauthorizedException("Invalid token subject");
    }

    private static boolean isAdmin(JwtAuthenticationToken caller) {
        return caller.getAuthorities().stream().anyMatch(role -> role.getAuthority().equals("ROLE_ADMIN"));
    }

    public record CataloguePage(List<CourseResponse> content, int page, int size, long totalElements, int totalPages) {}
}
