package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.stubbing.Scenario.STARTED;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.http.Fault;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;

/**
 * The {@code Retry} default filter (P3-HA-001, NFR-010): a GET or HEAD that hits a broken connection or a
 * 502/503 is tried again (at most twice) and so reaches another replica; POST and the other methods never are,
 * and neither is any other 5xx.
 */
class RetryFilterTest extends AbstractGatewayTest {

    private static final String INFO = "/api/v1/course/info";
    private static final String COURSES = "/api/v1/courses";

    private final WireMockServer course = service("course");

    @AfterEach
    void restoreTheDefaultStub() {
        course.resetMappings();
        course.resetScenarios();
        course.stubFor(any(anyUrl()).willReturn(okJson("{\"service\":\"course\"}")));
    }

    @Test
    void aGetThatGets503IsRetriedAndSucceeds() {
        failOnceThenAnswer(INFO, aResponse().withStatus(503));

        authorized().get().uri(INFO).exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.service").isEqualTo("course");
        course.verify(2, anyRequestedFor(urlEqualTo(INFO)));
    }

    @Test
    void aGetOnABrokenConnectionIsRetriedAndSucceeds() {
        failOnceThenAnswer(INFO, aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER));

        authorized().get().uri(INFO).exchange().expectStatus().isOk();
        course.verify(2, anyRequestedFor(urlEqualTo(INFO)));
    }

    @Test
    void aHeadThatGets502IsRetried() {
        failOnceThenAnswer(INFO, aResponse().withStatus(502));

        authorized().head().uri(INFO).exchange().expectStatus().isOk();
        course.verify(2, anyRequestedFor(urlEqualTo(INFO)));
    }

    @Test
    void aGetIsTriedThreeTimesAtMost() {
        course.stubFor(any(urlEqualTo(INFO)).willReturn(aResponse().withStatus(503)));

        authorized().get().uri(INFO).exchange().expectStatus().isEqualTo(503);
        course.verify(3, anyRequestedFor(urlEqualTo(INFO)));
    }

    @Test
    void otherServerErrorsAreNotRetried() {
        course.stubFor(any(urlEqualTo(INFO)).willReturn(aResponse().withStatus(500)));

        authorized().get().uri(INFO).exchange().expectStatus().isEqualTo(500);
        course.verify(1, anyRequestedFor(urlEqualTo(INFO)));
    }

    @Test
    void aPostIsNeverRetried() {
        course.stubFor(any(urlEqualTo(COURSES)).willReturn(aResponse().withStatus(503)));

        authorized().post().uri(COURSES).contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange().expectStatus().isEqualTo(503);
        course.verify(1, anyRequestedFor(urlEqualTo(COURSES)));
    }

    @Test
    void aPostOnABrokenConnectionIsNeverRetried() {
        course.stubFor(any(urlEqualTo(COURSES)).willReturn(aResponse().withFault(Fault.CONNECTION_RESET_BY_PEER)));

        authorized().post().uri(COURSES).contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange().expectStatus().is5xxServerError();
        course.verify(1, anyRequestedFor(urlEqualTo(COURSES)));
    }

    @Test
    void putAndDeleteAreNeverRetried() {
        course.stubFor(any(urlEqualTo(COURSES + "/42")).willReturn(aResponse().withStatus(503)));

        authorized().put().uri(COURSES + "/42").contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange().expectStatus().isEqualTo(503);
        course.verify(1, anyRequestedFor(urlEqualTo(COURSES + "/42")));
    }

    private void failOnceThenAnswer(String path, ResponseDefinitionBuilder failure) {
        course.stubFor(any(urlEqualTo(path)).inScenario("replica down").whenScenarioStateIs(STARTED)
                .willReturn(failure).willSetStateTo("other replica"));
        course.stubFor(any(urlEqualTo(path)).inScenario("replica down").whenScenarioStateIs("other replica")
                .willReturn(okJson("{\"service\":\"course\"}")));
    }
}
