package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.options;

import java.util.LinkedHashMap;
import java.util.Map;

import com.github.tomakehurst.wiremock.WireMockServer;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.micrometer.tracing.test.autoconfigure.AutoConfigureTracing;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webtestclient.autoconfigure.AutoConfigureWebTestClient;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * Starts the gateway on a random port with every route pointed at a WireMock server standing in
 * for that service. Each stub answers any request with {@code {"service":"<name>"}}, so a test can
 * see which service a path reached. The config-server client is off: tests use the gateway's own
 * application.yml (kept identical to config-repo by {@link RouteConfigDriftTest}).
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "spring.cloud.config.enabled=false")
@AutoConfigureWebTestClient
@AutoConfigureTracing
abstract class AbstractGatewayTest {

    /** Environment variable that holds each service's address, and the WireMock server behind it. */
    static final Map<String, WireMockServer> SERVICES = new LinkedHashMap<>();

    static {
        for (String service : new String[] {"identity", "course", "content", "enrolment", "review", "notification"}) {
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
    }

    @BeforeEach
    void forgetEarlierRequests() {
        SERVICES.values().forEach(WireMockServer::resetRequests);
    }

    static WireMockServer service(String name) {
        return SERVICES.get(name);
    }
}
