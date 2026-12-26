package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.ServerSocket;
import java.util.LinkedHashMap;
import java.util.Map;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.verification.LoggedRequest;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.http.HttpHeaders;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * Starts the gateway on a random port with every route pointed at a WireMock server standing in
 * for that service. Each stub answers any request with {@code {"service":"<name>"}}, so a test can
 * see which service a path reached. Tokens are checked against {@link TestJwts}' JWKS (another
 * WireMock). The config-server client is off: tests use the gateway's own application.yml (kept
 * identical to config-repo by {@link RouteConfigDriftTest}).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.cloud.config.enabled=false",
    "spring.kafka.listener.auto-startup=false",
    // An unknown kid may refetch the JWKS at once (the cooldown has its own unit test).
    "lms.gateway.jwks.refetch-cooldown=0s",
    // High limits: these tests are about other things (RateLimitTest uses the real ones).
    "LMS_RATE_LIMIT_USER_PER_MINUTE=100000",
    "LMS_RATE_LIMIT_AUTH_IP_PER_MINUTE=100000",
    // Prometheus export on for ManagementPortTest (the management port itself: MANAGEMENT_PORT).
    "management.prometheus.metrics.export.enabled=true"
})
@AutoConfigureWebTestClient
@AutoConfigureTracing
abstract class AbstractGatewayTest {

    /** Environment variable that holds each service's address, and the WireMock server behind it. */
    static final Map<String, WireMockServer> SERVICES = new LinkedHashMap<>();

    /** A user with every role: passes any role rule, for tests about something other than RBAC. */
    static final String ALL_ROLES_TOKEN = TestJwts.token("LEARNER", "TRAINER", "ADMIN");

    /**
     * A free, fixed management port: Spring Cloud Gateway skips its routes on the management port only when
     * {@code management.server.port} is a real number (0 would leave the routes reachable there).
     */
    static final int MANAGEMENT_PORT = freePort();

    static {
        for (String service : new String[] {"identity", "course", "content", "enrolment", "review", "notification",
            "rag_assistant"}) {
            WireMockServer server = new WireMockServer(options().dynamicPort());
            server.start();
            server.stubFor(any(anyUrl()).willReturn(okJson("{\"service\":\"" + service + "\"}")));
            SERVICES.put(service, server);
        }
        Runtime.getRuntime().addShutdownHook(new Thread(() -> SERVICES.values().forEach(WireMockServer::stop)));
    }

    @Autowired
    protected WebTestClient webTestClient;

    @DynamicPropertySource
    static void pointRoutesAtWireMock(DynamicPropertyRegistry registry) {
        SERVICES.forEach((service, server) ->
                registry.add(service.toUpperCase() + "_URI", () -> "http://localhost:" + server.port()));
        registry.add("JWKS_URI", TestJwts::jwksUri);
        TestRedis.register(registry, 0);
        registry.add("management.server.port", () -> MANAGEMENT_PORT);
    }

    @BeforeEach
    void forgetEarlierRequests() {
        SERVICES.values().forEach(WireMockServer::resetRequests);
    }

    /** The test client with a bearer token for a user that has every role. */
    protected WebTestClient authorized() {
        return withToken(ALL_ROLES_TOKEN);
    }

    protected WebTestClient withToken(String token) {
        return webTestClient.mutate().defaultHeader(HttpHeaders.AUTHORIZATION, "Bearer " + token).build();
    }

    static WireMockServer service(String name) {
        return SERVICES.get(name);
    }

    static LoggedRequest lastRequestTo(String name) {
        return service(name).getAllServeEvents().getFirst().getRequest();
    }

    /** True if no stand-in service received any request since the test started. */
    static boolean noServiceWasCalled() {
        return SERVICES.values().stream().allMatch(server -> server.getAllServeEvents().isEmpty());
    }

    private static int freePort() {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
