package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.getRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.matching;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.util.UUID;

import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;

/** Request id, trace propagation, CORS and the gateway's own 404, all against WireMock services. */
class GatewayBehaviourTest extends AbstractGatewayTest {

    private static final String INFO = "/api/v1/course/info";

    @Test
    void missingRequestIdIsGeneratedSentDownstreamAndEchoed() {
        String echoed = webTestClient.get().uri(INFO).exchange()
                .expectStatus().isOk()
                .returnResult(String.class).getResponseHeaders().getFirst(RequestIdWebFilter.HEADER);

        assertThat(UUID.fromString(echoed).toString()).isEqualTo(echoed);
        assertThat(lastRequestTo("course").getHeader(RequestIdWebFilter.HEADER)).isEqualTo(echoed);
    }

    @Test
    void validRequestIdIsKept() {
        webTestClient.get().uri(INFO).header(RequestIdWebFilter.HEADER, "abc-123-XYZ").exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(RequestIdWebFilter.HEADER, "abc-123-XYZ");

        assertThat(lastRequestTo("course").getHeader(RequestIdWebFilter.HEADER)).isEqualTo("abc-123-XYZ");
    }

    @Test
    void unsafeRequestIdIsReplaced() {
        String echoed = webTestClient.get().uri(INFO).header(RequestIdWebFilter.HEADER, "<script>").exchange()
                .expectStatus().isOk()
                .returnResult(String.class).getResponseHeaders().getFirst(RequestIdWebFilter.HEADER);

        assertThat(UUID.fromString(echoed).toString()).isEqualTo(echoed);
        assertThat(lastRequestTo("course").getHeader(RequestIdWebFilter.HEADER)).isEqualTo(echoed);
    }

    @Test
    void w3cTraceparentIsSentDownstream() {
        webTestClient.get().uri(INFO).exchange().expectStatus().isOk();

        service("course").verify(getRequestedFor(urlEqualTo(INFO))
                .withHeader("traceparent", matching("00-[0-9a-f]{32}-[0-9a-f]{16}-0[01]")));
    }

    @Test
    void corsPreflightFromTheViteDevServerIsAllowed() {
        webTestClient.options().uri("/api/v1/courses")
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_HEADERS, "Authorization,Content-Type,X-Request-Id")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:5173")
                .expectHeader().value(HttpHeaders.ACCESS_CONTROL_ALLOW_METHODS,
                        methods -> assertThat(methods).contains("PATCH", "DELETE"));
        assertThat(service("course").getAllServeEvents()).as("preflight is answered by the gateway").isEmpty();
    }

    @Test
    void corsPreflightFromAnotherOriginIsRejected() {
        webTestClient.options().uri("/api/v1/courses")
                .header(HttpHeaders.ORIGIN, "http://evil.example")
                .header(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "POST")
                .exchange()
                .expectStatus().isForbidden()
                .expectHeader().doesNotExist(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN);
    }

    @Test
    void corsResponseExposesRequestIdAndLocation() {
        webTestClient.method(HttpMethod.GET).uri(INFO)
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:5173")
                .expectHeader().value(HttpHeaders.ACCESS_CONTROL_EXPOSE_HEADERS,
                        exposed -> assertThat(exposed).contains("X-Request-Id", "Location"));
    }

    @Test
    void unknownPathGives404Json() {
        webTestClient.get().uri("/api/v1/no-such-thing").header(RequestIdWebFilter.HEADER, "req-404").exchange()
                .expectStatus().isNotFound()
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectHeader().valueEquals(RequestIdWebFilter.HEADER, "req-404")
                .expectBody()
                .jsonPath("$.status").isEqualTo(404)
                .jsonPath("$.code").isEqualTo("NOT_FOUND")
                .jsonPath("$.path").isEqualTo("/api/v1/no-such-thing")
                .jsonPath("$.traceId").isNotEmpty()
                .jsonPath("$.fieldErrors").isEmpty();
        SERVICES.values().forEach(server -> assertThat(server.getAllServeEvents()).isEmpty());
    }

    @Test
    void readinessIsUp() {
        webTestClient.get().uri("/actuator/health/readiness").exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.status").isEqualTo("UP");
    }

    private static LoggedRequest lastRequestTo(String name) {
        return service(name).getAllServeEvents().getFirst().getRequest();
    }
}
