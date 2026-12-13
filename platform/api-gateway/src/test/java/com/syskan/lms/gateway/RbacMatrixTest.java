package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.any;
import static com.github.tomakehurst.wiremock.client.WireMock.anyUrl;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import com.syskan.lms.gateway.security.AccessPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvFileSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * NFR-006 ("a change to the matrix breaks the build"): every row of {@code rbac-matrix.csv} is sent
 * through the gateway, and the outcome must be the one in the table. A second test fails if a rule in
 * {@code lms.gateway.rbac.rules} has no rows for all four callers, so a new rule needs new rows.
 */
class RbacMatrixTest extends AbstractGatewayTest {

    private static final String MATRIX = "/rbac-matrix.csv";
    private static final List<String> CALLERS = List.of("anonymous", "LEARNER", "TRAINER", "ADMIN");
    private static final Map<String, String> TOKENS = new HashMap<>();

    @Autowired
    private AccessPolicy policy;

    @ParameterizedTest
    @CsvFileSource(resources = MATRIX, useHeadersInDisplayName = true)
    void gatewayAppliesTheMatrix(String method, String path, String role, String expected) {
        WebTestClient.ResponseSpec response = request(method, path, role).exchange();

        switch (expected) {
            case "forwarded" -> {
                response.expectStatus().isOk().expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY);
                assertThat(noServiceWasCalled()).as("reached a service").isFalse();
            }
            case "gateway" -> {
                response.expectStatus().value(status -> assertThat(status).as("status").isBetween(200, 399))
                        .expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY);
                assertThat(noServiceWasCalled()).as("no service called").isTrue();
            }
            case "401", "403" -> {
                response.expectStatus().isEqualTo(Integer.parseInt(expected))
                        .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, GatewayHeaders.GATEWAY)
                        .expectBody().jsonPath("$.code").isEqualTo(expected.equals("401") ? "UNAUTHORIZED" : "FORBIDDEN");
                assertThat(noServiceWasCalled()).as("no service called").isTrue();
            }
            default -> throw new IllegalArgumentException("Unknown expected outcome '" + expected + "'");
        }
    }

    @Test
    void everyRuleHasRowsForEveryCaller() throws IOException {
        Map<Integer, Set<String>> callersPerRule = new HashMap<>();
        for (String[] row : rows()) {
            int rule = policy.ruleIndexFor(HttpMethod.valueOf(row[0]), row[1]);
            callersPerRule.computeIfAbsent(rule, i -> new TreeSet<>()).add(row[2]);
        }

        Set<Integer> incomplete = IntStream.range(0, policy.size()).boxed()
                .filter(rule -> !callersPerRule.getOrDefault(rule, Set.of()).containsAll(CALLERS))
                .collect(Collectors.toCollection(TreeSet::new));
        assertThat(incomplete).as("rules (0-based, as in lms.gateway.rbac.rules) without rows for all four callers"
                + " in " + MATRIX).isEmpty();
        assertThat(callersPerRule.get(-1)).as("rows for a path no rule matches").containsAll(CALLERS);
    }

    @Test
    void aLearnerWithABrokenBodyOnAnAdminEndpointGets403NotABodyError() {
        // M2 note: identity used to answer 400 here, because it read the body before checking the role.
        withToken(TestJwts.token("LEARNER")).patch().uri("/api/v1/admin/users/42/roles")
                .contentType(MediaType.APPLICATION_JSON).bodyValue("{\"roles\": [")
                .exchange()
                .expectStatus().isForbidden()
                .expectHeader().valueEquals(GatewayHeaders.REJECTED_BY, GatewayHeaders.GATEWAY);
        assertThat(noServiceWasCalled()).isTrue();
    }

    @Test
    void aForgedRolesHeaderDoesNotHelp() {
        withToken(TestJwts.token("LEARNER")).get().uri("/api/v1/admin/users")
                .header(GatewayHeaders.USER_ROLES, "ADMIN")
                .exchange()
                .expectStatus().isForbidden();
    }

    @Test
    void aUserWithSeveralRolesNeedsOnlyOneOfThem() {
        withToken(TestJwts.token("LEARNER", "TRAINER")).post().uri("/api/v1/courses")
                .contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange()
                .expectStatus().isOk();
    }

    @Test
    void aTokenWithoutRolesPassesAuthenticatedRulesOnly() {
        String noRoles = TestJwts.builder().roles().build();

        withToken(noRoles).get().uri("/api/v1/courses").exchange().expectStatus().isOk();
        withToken(noRoles).post().uri("/api/v1/courses").contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                .exchange().expectStatus().isForbidden();
    }

    @Test
    void aServicesOwn403HasNoRejectedByHeader() {
        service("course").stubFor(any(urlEqualTo("/api/v1/courses/999"))
                .willReturn(aResponse().withStatus(403)));
        try {
            withToken(TestJwts.token("TRAINER")).put().uri("/api/v1/courses/999")
                    .contentType(MediaType.APPLICATION_JSON).bodyValue("{}")
                    .exchange()
                    .expectStatus().isForbidden()
                    .expectHeader().doesNotExist(GatewayHeaders.REJECTED_BY);
        } finally {
            service("course").resetMappings();
            service("course").stubFor(any(anyUrl()).willReturn(okJson("{\"service\":\"course\"}")));
        }
    }

    private WebTestClient.RequestBodySpec request(String method, String path, String role) {
        WebTestClient client = role.equals("anonymous") ? webTestClient
                : withToken(TOKENS.computeIfAbsent(role, TestJwts::token));
        WebTestClient.RequestBodySpec spec = client.method(HttpMethod.valueOf(method)).uri(path);
        if (Set.of("POST", "PUT", "PATCH").contains(method)) {
            spec.contentType(MediaType.APPLICATION_JSON).bodyValue("{}");
        }
        return spec;
    }

    private static List<String[]> rows() throws IOException {
        try (InputStream in = RbacMatrixTest.class.getResourceAsStream(MATRIX)) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).lines()
                    .filter(line -> !line.isBlank() && !line.startsWith("#") && !line.startsWith("method,"))
                    .map(line -> line.split(","))
                    .toList();
        }
    }
}
