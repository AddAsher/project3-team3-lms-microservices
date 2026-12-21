package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import com.syskan.lms.enrolment.common.ServiceUnavailableException;
import java.util.UUID;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cloud.client.circuitbreaker.CircuitBreakerFactory;
import org.springframework.http.HttpStatusCode;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class CourseOwnershipClient {
    private final RestClient courses;
    private final CircuitBreakerFactory<?, ?> breakers;
    private final JsonMapper json;

    public CourseOwnershipClient(@Qualifier("quizCourseClient") RestClient courses) {
        this(courses, null, JsonMapper.builder().build());
    }

    @Autowired
    public CourseOwnershipClient(@Qualifier("quizCourseClient") RestClient courses,
            CircuitBreakerFactory<?, ?> breakers, JsonMapper json) {
        this.courses = courses;
        this.breakers = breakers;
        this.json = json;
    }

    public void requireOwner(UUID courseId, JwtAuthenticationToken caller) {
        if (hasRole(caller, "ROLE_ADMIN")) return;
        if (!hasRole(caller, "ROLE_TRAINER")) {
            throw new ForbiddenException("Only a course owner or administrator can manage assessments");
        }

        Supplier<CourseLookup> lookup = () -> courses.get().uri("/api/v1/courses/{id}", courseId)
                .headers(headers -> headers.setBearerAuth(caller.getToken().getTokenValue()))
                .exchange((request, response) -> {
                    HttpStatusCode status = response.getStatusCode();
                    if (status.is5xxServerError()) throw new DownstreamCourseException();
                    CourseOwner owner = null;
                    if (status.is2xxSuccessful() && status.value() != 204) {
                        JsonNode course = json.readTree(response.getBody());
                        JsonNode trainerId = course.path("trainerId");
                        if (trainerId.isTextual()) owner = new CourseOwner(UUID.fromString(trainerId.asText()));
                    }
                    return new CourseLookup(status.value(), owner);
                });
        CourseLookup result;
        try {
            result = breakers == null ? lookup.get()
                    : breakers.create("quizCourse").run(lookup,
                            failure -> { throw new ServiceUnavailableException("The course service is unavailable"); });
        } catch (RestClientException | DownstreamCourseException ex) {
            throw new ServiceUnavailableException("The course service is unavailable");
        }
        if (result.status() == 404) throw new NotFoundException("Course not found");
        if (result.status() >= 400) {
            throw new ForbiddenException("Only the course owner can manage assessments");
        }
        CourseOwner owner = result.owner();
        if (owner == null || !caller.getToken().getSubject().equals(String.valueOf(owner.trainerId()))) {
            throw new ForbiddenException("Only the course owner can manage assessments");
        }
    }

    static boolean hasRole(JwtAuthenticationToken caller, String role) {
        return caller.getAuthorities().stream().anyMatch(authority -> authority.getAuthority().equals(role));
    }

    private record CourseOwner(UUID trainerId) {}
    private record CourseLookup(int status, CourseOwner owner) {}

    private static final class DownstreamCourseException extends RuntimeException {
        private static final long serialVersionUID = 1L;
    }
}
