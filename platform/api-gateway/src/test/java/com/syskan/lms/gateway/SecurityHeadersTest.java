package com.syskan.lms.gateway;

import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.okJson;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.stubbing.StubMapping;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.http.HttpHeaders;
import org.springframework.test.web.reactive.server.WebTestClient;

/**
 * P3-SEC-001 (D-20): the browser security headers on API answers, the gateway's own errors and the Swagger
 * UI, exactly once each, and no HSTS over plain HTTP.
 */
class SecurityHeadersTest extends AbstractGatewayTest {

    @Test
    void aServicesAnswerGetsTheApiHeadersOnceEvenIfTheServiceSentItsOwn() {
        WireMockServer course = SERVICES.get("course");
        StubMapping stub = course.stubFor(get(urlEqualTo("/api/v1/courses/headers")).willReturn(okJson("{}")
                .withHeader(SecurityHeadersWebFilter.CONTENT_SECURITY_POLICY, "default-src *")
                .withHeader(SecurityHeadersWebFilter.REFERRER_POLICY, "unsafe-url")
                .withHeader(SecurityHeadersWebFilter.CONTENT_TYPE_OPTIONS, "nosniff")));
        try {
            HttpHeaders headers = headersOf(webTestClient.get().uri("/api/v1/courses/headers")
                    .header(HttpHeaders.AUTHORIZATION, "Bearer " + ALL_ROLES_TOKEN).exchange()
                    .expectStatus().isOk());
            assertApiHeaders(headers);
        } finally {
            course.removeStub(stub);
        }
    }

    @Test
    void theGatewaysOwnErrorsGetTheApiHeaders() {
        // 401 from the security chain, 404 for an unknown path with a token.
        assertApiHeaders(headersOf(webTestClient.get().uri("/api/v1/users/me").exchange()
                .expectStatus().isUnauthorized()));
        assertApiHeaders(headersOf(webTestClient.get().uri("/no-such-path")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + ALL_ROLES_TOKEN).exchange()
                .expectStatus().isNotFound()));
    }

    @Test
    void theApiDocsJsonGetsTheApiHeaders() {
        assertApiHeaders(headersOf(webTestClient.get().uri("/v3/api-docs/swagger-config").exchange()
                .expectStatus().isOk()));
    }

    @Test
    void theSwaggerUiPageAndItsFilesGetTheSwaggerPolicy() {
        HttpHeaders redirect = headersOf(webTestClient.get().uri("/swagger-ui.html").exchange()
                .expectStatus().is3xxRedirection());
        assertThat(redirect.get(SecurityHeadersWebFilter.CONTENT_SECURITY_POLICY))
                .containsExactly(SecurityHeadersWebFilter.SWAGGER_CSP);

        for (String file : List.of("/swagger-ui/index.html", "/swagger-ui/swagger-ui-bundle.js",
                "/swagger-ui/swagger-ui.css", "/swagger-ui/swagger-initializer.js")) {
            HttpHeaders headers = headersOf(webTestClient.get().uri(file).exchange().expectStatus().isOk());
            assertThat(headers.get(SecurityHeadersWebFilter.CONTENT_SECURITY_POLICY)).as(file)
                    .containsExactly(SecurityHeadersWebFilter.SWAGGER_CSP);
            assertCommonHeaders(headers);
        }
    }

    @Test
    void theSwaggerPolicyAllowsOnlyTheGatewayItselfAndNoInlineCode() {
        assertThat(SecurityHeadersWebFilter.SWAGGER_CSP)
                .contains("default-src 'none'", "script-src 'self'", "frame-ancestors 'none'")
                .doesNotContain("unsafe-inline", "unsafe-eval", "http:", "https:", "*");
    }

    /**
     * The Swagger UI's scripts create inline {@code <style>} elements ({@code createElement("style",null,"...")});
     * a browser blocks each one unless the policy lists its hash. Today that is only the logo's colours.
     */
    @Test
    void theSwaggerPolicyListsTheHashOfEveryInlineStyleTheSwaggerUiCreates() throws Exception {
        Resource[] scripts = new PathMatchingResourcePatternResolver()
                .getResources("classpath*:META-INF/resources/webjars/swagger-ui/*/swagger-ui*.js");
        assertThat(scripts).as("Swagger UI scripts on the classpath").isNotEmpty();
        Pattern inlineStyle = Pattern.compile("createElement\\(\"style\",null,\"([^\"]*)\"\\)");
        List<String> hashes = new ArrayList<>();
        for (Resource script : scripts) {
            Matcher matcher = inlineStyle.matcher(script.getContentAsString(StandardCharsets.UTF_8));
            while (matcher.find()) {
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(matcher.group(1).getBytes(StandardCharsets.UTF_8));
                hashes.add("'sha256-" + Base64.getEncoder().encodeToString(digest) + "'");
            }
        }
        assertThat(hashes).containsExactly(SecurityHeadersWebFilter.SWAGGER_LOGO_STYLE_HASH);
        assertThat(SecurityHeadersWebFilter.SWAGGER_CSP).contains("style-src 'self' " + SecurityHeadersWebFilter.SWAGGER_LOGO_STYLE_HASH + ";");
    }

    @Test
    void onlyTheSwaggerUiPathsCountAsSwagger() {
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/swagger-ui.html")).isTrue();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/swagger-ui/index.html")).isTrue();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/webjars/swagger-ui/x.js")).isTrue();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/swagger-ui.htmlx")).isFalse();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/swagger-uix/a")).isFalse();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/v3/api-docs/identity-service")).isFalse();
        assertThat(SecurityHeadersWebFilter.isSwaggerUi("/api/v1/swagger-ui/x")).isFalse();
    }

    private static HttpHeaders headersOf(WebTestClient.ResponseSpec response) {
        return response.returnResult(Void.class).getResponseHeaders();
    }

    private static void assertApiHeaders(HttpHeaders headers) {
        assertThat(headers.get(SecurityHeadersWebFilter.CONTENT_SECURITY_POLICY))
                .containsExactly(SecurityHeadersWebFilter.API_CSP);
        assertCommonHeaders(headers);
    }

    private static void assertCommonHeaders(HttpHeaders headers) {
        assertThat(headers.get(SecurityHeadersWebFilter.PERMISSIONS_POLICY))
                .containsExactly(SecurityHeadersWebFilter.PERMISSIONS);
        assertThat(headers.get(SecurityHeadersWebFilter.REFERRER_POLICY)).containsExactly("no-referrer");
        assertThat(headers.get(SecurityHeadersWebFilter.CONTENT_TYPE_OPTIONS)).containsExactly("nosniff");
        assertThat(headers.get("X-Frame-Options")).containsExactly("DENY");
        assertThat(headers.containsHeader("Strict-Transport-Security")).isFalse();
    }
}
