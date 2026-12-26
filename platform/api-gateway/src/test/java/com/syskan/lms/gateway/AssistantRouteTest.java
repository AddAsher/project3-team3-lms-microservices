package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.serviceUnavailable;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;

/**
 * The knowledge assistant (P4, its own repo) behind the gateway: only its four endpoints are routed, large
 * requests are refused, questions are never sent twice, and the browser sees one set of CORS headers.
 * Roles are in {@code rbac-matrix.csv}, timeouts in {@link AssistantTimeoutTest}.
 */
class AssistantRouteTest extends AbstractGatewayTest {

    private static final String ASK = "/api/v1/ask";
    private static final int ASK_LIMIT = 64 * 1024;
    private static final int UPLOAD_LIMIT = 21 * 1024 * 1024;

    private final WireMockServer assistant = service("rag_assistant");

    @LocalServerPort
    private int port;

    @AfterEach
    void restoreTheDefaultStub() {
        assistant.resetMappings();
        assistant.stubFor(any(anyUrl()).willReturn(okJson("{\"service\":\"rag_assistant\"}")));
    }

    @ParameterizedTest
    @CsvSource({
        "POST, /api/v1/ask",
        "POST, /api/v1/documents",
        "GET, /api/v1/documents/doc-1",
        "POST, /api/v1/reindex",
    })
    void eachEndpointReachesTheAssistant(String method, String path) {
        authorized().method(HttpMethod.valueOf(method)).uri(path).exchange()
                .expectStatus().isOk()
                .expectBody().jsonPath("$.service").isEqualTo("rag_assistant");
        assistant.verify(1, anyRequestedFor(urlEqualTo(path)));
    }

    @ParameterizedTest
    @CsvSource({
        "GET, /api/v1/ask",
        "DELETE, /api/v1/documents/doc-1",
        "GET, /api/v1/documents",
        "GET, /api/v1/documents/doc-1/content",
    })
    void nothingElseOfTheAssistantIsReachable(String method, String path) {
        authorized().method(HttpMethod.valueOf(method)).uri(path).exchange().expectStatus().isNotFound();
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void aQuestionAtTheLimitPassesAndOneByteMoreGives413() {
        authorized().post().uri(ASK).contentType(MediaType.TEXT_PLAIN).bodyValue("x".repeat(ASK_LIMIT))
                .exchange().expectStatus().isOk();
        assistant.resetRequests();

        authorized().post().uri(ASK).contentType(MediaType.TEXT_PLAIN).bodyValue("x".repeat(ASK_LIMIT + 1))
                .exchange()
                .expectStatus().isEqualTo(413)
                .expectHeader().contentTypeCompatibleWith(MediaType.APPLICATION_JSON)
                .expectBody()
                .jsonPath("$.status").isEqualTo(413)
                .jsonPath("$.code").isEqualTo("REQUEST_TOO_LARGE")
                .jsonPath("$.path").isEqualTo(ASK)
                .jsonPath("$.traceId").isNotEmpty()
                .jsonPath("$.fieldErrors").isEmpty();
        assertThat(noServiceWasCalled()).isTrue();
    }

    @ParameterizedTest
    @CsvSource({
        "/api/v1/reindex, " + (ASK_LIMIT + 1) + ", REQUEST_TOO_LARGE",
        "/api/v1/documents, " + (UPLOAD_LIMIT + 1) + ", FILE_TOO_LARGE",
    })
    void tooLargeIsRefusedFromTheHeaderAloneBeforeTheBodyIsSent(String path, int length, String code)
            throws IOException {
        String answer = sendHeadersOnly(path, length);

        assertThat(answer).startsWith("HTTP/1.1 413").contains("\"code\":\"" + code + "\"");
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void aFailedQuestionIsNotSentAgain() {
        assistant.stubFor(any(urlEqualTo(ASK)).willReturn(serviceUnavailable()));

        authorized().post().uri(ASK).contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange().expectStatus().isEqualTo(503);
        assistant.verify(1, anyRequestedFor(urlEqualTo(ASK)));
    }

    @Test
    void theGatewayAloneDecidesCorsAndIdentity() {
        // The assistant has its own CORS settings. Two Access-Control-Allow-Origin headers fail in every browser.
        authorized().post().uri(ASK)
                .header(HttpHeaders.ORIGIN, "http://localhost:5173")
                .header(GatewayHeaders.USER_ID, "someone-else")
                .contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange()
                .expectStatus().isOk()
                .expectHeader().valueEquals(HttpHeaders.ACCESS_CONTROL_ALLOW_ORIGIN, "http://localhost:5173");

        LoggedRequest received = lastRequestTo("rag_assistant");
        assertThat(received.containsHeader(HttpHeaders.ORIGIN)).isFalse();
        assertThat(received.getHeader(GatewayHeaders.USER_ID)).isNotEqualTo("someone-else");
        assertThat(received.getHeader(HttpHeaders.AUTHORIZATION)).startsWith("Bearer ");
    }

    /** Announces a body of {@code length} bytes but sends none, and returns the answer. */
    private String sendHeadersOnly(String path, int length) throws IOException {
        try (Socket socket = new Socket("localhost", port)) {
            socket.setSoTimeout(5_000);
            String request = "POST " + path + " HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n"
                    + "Authorization: Bearer " + ALL_ROLES_TOKEN + "\r\nContent-Length: " + length + "\r\n\r\n";
            socket.getOutputStream().write(request.getBytes(StandardCharsets.US_ASCII));
            // The gateway answers at once but keeps the connection open for the body, so read to the end of the JSON.
            StringBuilder answer = new StringBuilder();
            while (answer.indexOf("}") < 0) {
                answer.append((char) socket.getInputStream().read());
            }
            return answer.toString();
        }
    }
}
