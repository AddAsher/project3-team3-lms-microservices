package com.syskan.lms.gateway;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import java.net.ConnectException;
import java.net.UnknownHostException;

import io.micrometer.tracing.Span;
import io.micrometer.tracing.TraceContext;
import io.micrometer.tracing.handler.TracingObservationHandler.TracingContext;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.reactive.observation.ServerRequestObservationContext;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.server.ResponseStatusException;
import reactor.test.StepVerifier;
import tools.jackson.databind.json.JsonMapper;

/** Unit tests for the branches the integration tests can't reach easily. */
class GatewayErrorHandlerTest {

    private static final GatewayErrorHandler HANDLER = new GatewayErrorHandler(
            new GatewayErrorWriter(JsonMapper.builder().build()));

    @Test
    void unexpectedErrorGives500WithoutDetails() {
        MockServerWebExchange exchange = exchange();

        HANDLER.handle(exchange, new IllegalStateException("select secret from x")).block();

        assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.INTERNAL_SERVER_ERROR);
        assertThat(exchange.getResponse().getBodyAsString().block())
                .contains("\"code\":\"INTERNAL_ERROR\"", "\"path\":\"/api/v1/courses\"", "\"traceId\":null")
                .doesNotContain("select secret", "IllegalStateException");
    }

    @Test
    void wrappedConnectionFailureGives503() {
        MockServerWebExchange exchange = exchange();

        HANDLER.handle(exchange, new RuntimeException("wrapped", new ConnectException("refused")))
                .block();

        assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
    }

    @Test
    void responseStatusKeepsItsStatusAndUsesTheNameAsCode() {
        MockServerWebExchange exchange = exchange();

        HANDLER.handle(exchange, new ResponseStatusException(HttpStatus.METHOD_NOT_ALLOWED)).block();

        assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.METHOD_NOT_ALLOWED);
        assertThat(exchange.getResponse().getBodyAsString().block())
                .contains("\"code\":\"METHOD_NOT_ALLOWED\"", "\"message\":\"Method Not Allowed\"");
    }

    @Test
    void committedResponseIsLeftAlone() {
        MockServerWebExchange exchange = exchange();
        exchange.getResponse().setComplete().block();
        IllegalStateException error = new IllegalStateException("late");

        StepVerifier.create(HANDLER.handle(exchange, error)).expectErrorMatches(e -> e == error).verify();
    }

    @Test
    void traceIdComesFromTheRequestsServerSpan() {
        Span span = mock(Span.class);
        TraceContext context = mock(TraceContext.class);
        when(span.context()).thenReturn(context);
        when(context.traceId()).thenReturn("4bf92f3577b34da6a3ce929d0e0e4736");
        TracingContext tracing = new TracingContext();
        tracing.setSpan(span);
        MockServerWebExchange exchange = exchangeWithObservation(tracing);

        HANDLER.handle(exchange, new UnknownHostException("review-service")).block();

        assertThat(exchange.getResponse().getBodyAsString().block())
                .contains("\"traceId\":\"4bf92f3577b34da6a3ce929d0e0e4736\"");
    }

    @Test
    void observationWithoutASpanGivesNullTraceId() {
        MockServerWebExchange exchange = exchangeWithObservation(new TracingContext());

        HANDLER.handle(exchange, new UnknownHostException("x")).block();

        assertThat(exchange.getResponse().getBodyAsString().block()).contains("\"traceId\":null");
    }

    private static MockServerWebExchange exchangeWithObservation(TracingContext tracing) {
        MockServerWebExchange exchange = exchange();
        ServerRequestObservationContext observation = new ServerRequestObservationContext(
                exchange.getRequest(), exchange.getResponse(), exchange.getAttributes());
        observation.put(TracingContext.class, tracing);
        exchange.getAttributes().put(ServerRequestObservationContext.CURRENT_OBSERVATION_CONTEXT_ATTRIBUTE, observation);
        return exchange;
    }

    private static MockServerWebExchange exchange() {
        return MockServerWebExchange.from(MockServerHttpRequest.get("/api/v1/courses"));
    }

}
