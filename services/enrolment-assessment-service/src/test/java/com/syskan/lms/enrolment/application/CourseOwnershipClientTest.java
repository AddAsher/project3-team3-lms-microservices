package com.syskan.lms.enrolment.application;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.header;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import com.syskan.lms.enrolment.common.ServiceUnavailableException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

class CourseOwnershipClientTest {
    @Test
    void acceptsCourseServiceResponseWithAdditionalFields() {
        UUID courseId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        CourseOwnershipClient client = new CourseOwnershipClient(builder.build(), null,
                JsonMapper.builder().enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES).build());

        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withSuccess("""
                        {"id":"%s","trainerId":"%s","categoryId":"%s","title":"Java Fundamentals",
                         "description":"Course description","level":"BEGINNER","status":"PUBLISHED",
                         "publishedAt":"2026-12-13T21:47:20.913551Z"}
                        """.formatted(courseId, ownerId, UUID.randomUUID()), MediaType.APPLICATION_JSON));

        client.requireOwner(courseId, caller(ownerId, "ROLE_TRAINER"));
        server.verify();
    }

    @Test
    void allowsTheCourseOwnerAndRejectsAnotherTrainer() {
        UUID courseId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        CourseOwnershipClient client = new CourseOwnershipClient(builder.build());

        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andExpect(header("Authorization", "Bearer test-token"))
                .andRespond(withSuccess("{\"trainerId\":\"" + ownerId + "\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withSuccess("{\"trainerId\":\"" + UUID.randomUUID() + "\"}",
                        MediaType.APPLICATION_JSON));

        client.requireOwner(courseId, caller(ownerId, "ROLE_TRAINER"));
        assertThatThrownBy(() -> client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_TRAINER")))
                .isInstanceOf(ForbiddenException.class);
        server.verify();
    }

    @Test
    void mapsMissingCourseAndLetsAdminBypassOwnershipLookup() {
        UUID courseId = UUID.randomUUID();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        CourseOwnershipClient client = new CourseOwnershipClient(builder.build());

        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withStatus(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_TRAINER")))
                .isInstanceOf(NotFoundException.class);

        client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_ADMIN"));
        server.verify();
    }

    @Test
    void rejectsCallersWithoutAssessmentManagementRoleAndForbiddenCourseResponse() {
        UUID courseId = UUID.randomUUID();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        CourseOwnershipClient client = new CourseOwnershipClient(builder.build());

        assertThatThrownBy(() -> client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_LEARNER")))
                .isInstanceOf(ForbiddenException.class);
        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withStatus(HttpStatus.FORBIDDEN));
        assertThatThrownBy(() -> client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_TRAINER")))
                .isInstanceOf(ForbiddenException.class);
        server.verify();
    }

    @Test
    void mapsCourseServiceFailureToServiceUnavailable() {
        UUID courseId = UUID.randomUUID();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://courses");
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        CourseOwnershipClient client = new CourseOwnershipClient(builder.build());

        server.expect(requestTo("http://courses/api/v1/courses/" + courseId))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));
        assertThatThrownBy(() -> client.requireOwner(courseId, caller(UUID.randomUUID(), "ROLE_TRAINER")))
                .isInstanceOf(ServiceUnavailableException.class);
        server.verify();
    }

    private static JwtAuthenticationToken caller(UUID subject, String role) {
        return new JwtAuthenticationToken(
                Jwt.withTokenValue("test-token").header("alg", "none").subject(subject.toString()).build(),
                List.of(new SimpleGrantedAuthority(role)));
    }
}
