package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * An answer from a language model may take longer than the gateway's normal limit, so questions and uploads have
 * their own. Shortened here: 300 ms for every route, 1.5 s for those two.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "management.server.port=0",
    "spring.kafka.listener.auto-startup=false",
    "spring.cloud.gateway.server.webflux.httpclient.response-timeout=300ms",
    "lms.gateway.assistant.response-timeout-ms=1500"
})
@AutoConfigureWebTestClient
class AssistantTimeoutTest {

    private static final int OVER_THE_NORMAL_LIMIT = 700;
    private static final int OVER_BOTH_LIMITS = 4_000;
    private static final WireMockServer ASSISTANT = new WireMockServer(options().dynamicPort());

    static {
        ASSISTANT.start();
    }

    @Autowired
    private WebTestClient webTestClient;

    @DynamicPropertySource
    static void routes(DynamicPropertyRegistry registry) {
        registry.add("RAG_ASSISTANT_URI", () -> "http://localhost:" + ASSISTANT.port());
        registry.add("JWKS_URI", TestJwts::jwksUri);
        TestRedis.register(registry, 5);
    }

    @AfterAll
    static void stopWireMock() {
        ASSISTANT.stop();
    }

    @Test
    void aSlowAnswerOverTheNormalLimitStillArrives() {
        answerAfter(OVER_THE_NORMAL_LIMIT);

        call(HttpMethod.POST, "/api/v1/ask").expectStatus().isOk();
        call(HttpMethod.POST, "/api/v1/documents").expectStatus().isOk();
    }

    @Test
    void theOtherAssistantRoutesKeepTheNormalLimit() {
        answerAfter(OVER_THE_NORMAL_LIMIT);

        call(HttpMethod.GET, "/api/v1/documents/doc-1").expectStatus().isEqualTo(504);
        call(HttpMethod.POST, "/api/v1/reindex").expectStatus().isEqualTo(504);
    }

    @Test
    void anAnswerOverItsOwnLimitGives504JsonAndIsNotAskedAgain() {
        answerAfter(OVER_BOTH_LIMITS);

        call(HttpMethod.POST, "/api/v1/ask")
                .expectStatus().isEqualTo(504)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectBody()
                .jsonPath("$.code").isEqualTo("GATEWAY_TIMEOUT")
                .jsonPath("$.path").isEqualTo("/api/v1/ask");
        ASSISTANT.verify(1, anyRequestedFor(urlEqualTo("/api/v1/ask")));
    }

    private static void answerAfter(int milliseconds) {
        ASSISTANT.resetAll();
        ASSISTANT.stubFor(any(anyUrl()).willReturn(okJson("{}").withFixedDelay(milliseconds)));
    }

    private WebTestClient.ResponseSpec call(HttpMethod method, String path) {
        return webTestClient.method(method).uri(path)
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + TestJwts.token("ADMIN"))
                .exchange();
    }
}
