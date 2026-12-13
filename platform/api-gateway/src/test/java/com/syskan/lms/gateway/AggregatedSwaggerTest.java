package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.HttpHeaders;

/**
 * P3-API-001 (D-19): one Swagger UI at the gateway, a dropdown with the six services, each document fetched
 * through the gateway from {@code /v3/api-docs/<service>}. All of it is public; the gateway publishes no
 * API document of its own.
 */
class AggregatedSwaggerTest extends AbstractGatewayTest {

    private static final Map<String, String> SERVICE_ENV = Map.of(
            "identity-service", "identity", "course-service", "course", "content-service", "content",
            "enrolment-assessment-service", "enrolment", "review-service", "review",
            "notification-reporting-service", "notification");

    @Test
    void swaggerUiIsPublicAndServedByTheGateway() {
        String location = webTestClient.get().uri("/swagger-ui.html").exchange()
                .expectStatus().is3xxRedirection()
                .returnResult(Void.class).getResponseHeaders().getFirst(HttpHeaders.LOCATION);
        assertThat(location).contains("swagger-ui/index.html");

        String page = webTestClient.get().uri(location).exchange()
                .expectStatus().isOk()
                .expectBody(String.class).returnResult().getResponseBody();
        assertThat(page).contains("swagger-ui");
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void theDropdownListsTheSixServices() {
        Map<String, Object> config = webTestClient.get().uri("/v3/api-docs/swagger-config").exchange()
                .expectStatus().isOk()
                .expectBody(new ParameterizedTypeReference<Map<String, Object>>() { }).returnResult()
                .getResponseBody();

        @SuppressWarnings("unchecked")
        List<Map<String, String>> urls = (List<Map<String, String>>) config.get("urls");
        assertThat(urls).extracting(url -> url.get("name")).containsExactlyInAnyOrderElementsOf(SERVICE_ENV.keySet());
        assertThat(urls).allSatisfy(url -> assertThat(url.get("url")).isEqualTo("/v3/api-docs/" + url.get("name")));
        assertThat(config.get("persistAuthorization")).isEqualTo(true);
    }

    @Test
    void eachServicesApiDocsAreFetchedThroughTheGatewayWithoutAToken() {
        SERVICE_ENV.forEach((name, env) -> {
            webTestClient.get().uri("/v3/api-docs/" + name).exchange()
                    .expectStatus().isOk()
                    .expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY)
                    .expectBody().jsonPath("$.service").isEqualTo(env);
            service(env).verify(getRequestedFor(urlEqualTo("/v3/api-docs")));
        });
    }

    @Test
    void theGatewayPublishesNoApiDocsOfItsOwn() {
        webTestClient.get().uri("/v3/api-docs").exchange().expectStatus().isNotFound();
        webTestClient.get().uri("/v3/api-docs/no-such-service").exchange().expectStatus().isNotFound();
        assertThat(noServiceWasCalled()).isTrue();
    }
}
