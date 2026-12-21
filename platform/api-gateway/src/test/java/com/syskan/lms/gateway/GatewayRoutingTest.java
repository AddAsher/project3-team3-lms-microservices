package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/**
 * Every route in the HLD §4.8 table (plus each /info path) reaches the right service, path unchanged.
 * Uses a token with every role, so RBAC never gets in the way (RbacMatrixTest covers the roles).
 */
class GatewayRoutingTest extends AbstractGatewayTest {

    @ParameterizedTest(name = "{0} -> {1}")
    @CsvSource({
        // identity
        "/api/v1/auth/login, identity",
        "/api/v1/auth/register, identity",
        "/api/v1/users/me, identity",
        "/api/v1/admin/users/42/roles, identity",
        "/api/v1/identity/info, identity",
        // content, including the paths under /api/v1/courses/{id}
        "/api/v1/courses/123/modules, content",
        "/api/v1/courses/123/modules/order, content",
        "/api/v1/courses/123/progress, content",
        "/api/v1/modules/7/lessons, content",
        "/api/v1/modules/7/lessons/order, content",
        "/api/v1/lessons/9, content",
        "/api/v1/lessons/9/progress, content",
        "/api/v1/content/info, content",
        // enrolment-assessment
        "/api/v1/courses/123/enrolments, enrolment",
        "/api/v1/courses/123/assessments, enrolment",
        "/api/v1/courses/123/question-bank, enrolment",
        "/api/v1/courses/123/question-bank/batch, enrolment",
        "/api/v1/question-bank/7, enrolment",
        "/api/v1/assessments/5/attempts, enrolment",
        "/api/v1/assessments/5/questions/ai-draft, enrolment",
        "/api/v1/enrolment/info, enrolment",
        "/api/v1/enrolments/9, enrolment",
        "/api/v1/enrolments, enrolment",
        // review: before the general enrolments and courses routes
        "/api/v1/enrolments/9/reviews, review",
        "/api/v1/admin/reviews/3/moderation, review",
        "/api/v1/courses/123/rating, review",
        "/api/v1/review/info, review",
        // notification-reporting
        "/api/v1/notifications, notification",
        "/api/v1/notifications/4/read, notification",
        "/api/v1/admin/reports/summary, notification",
        "/api/v1/notification/info, notification",
        // course: last of the course paths
        "/api/v1/courses, course",
        "/api/v1/courses/123, course",
        "/api/v1/courses/123/publish, course",
        "/api/v1/courses/123/archive, course",
        "/api/v1/courses/manage, course",
        "/api/v1/course/info, course",
    })
    void pathReachesTheRightService(String path, String expectedService) {
        authorized().get().uri(path).exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.service").isEqualTo(expectedService);

        service(expectedService).verify(1, getRequestedFor(urlEqualTo(path)));
        SERVICES.forEach((name, server) -> {
            if (!name.equals(expectedService)) {
                assertThat(server.getAllServeEvents()).as("requests reaching %s", name).isEmpty();
            }
        });
    }
}
