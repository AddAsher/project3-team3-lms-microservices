package com.syskan.lms.gateway;

import java.time.Instant;
import java.util.List;

import io.micrometer.tracing.handler.TracingObservationHandler.TracingContext;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.server.reactive.ServerHttpResponse;
import org.springframework.http.server.reactive.observation.ServerRequestObservationContext;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;
import tools.jackson.databind.json.JsonMapper;

/**
 * Writes an {@link ErrorResponse} JSON body for a response the gateway produces itself (errors, and the
 * 401/403/429 of the security filters). {@code X-Rejected-By} is added by {@link RejectedByWebFilter}.
 */
@Component
public class GatewayErrorWriter {

    private final JsonMapper jsonMapper;

    public GatewayErrorWriter(JsonMapper jsonMapper) {
        this.jsonMapper = jsonMapper;
    }

    public Mono<Void> write(ServerWebExchange exchange, HttpStatus status, String code, String message) {
        ServerHttpResponse response = exchange.getResponse();
        ErrorResponse body = new ErrorResponse(Instant.now(), status.value(), code, message,
                exchange.getRequest().getPath().value(), traceId(exchange), List.of());
        response.setStatusCode(status);
        response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
        DataBuffer buffer = response.bufferFactory().wrap(jsonMapper.writeValueAsBytes(body));
        return response.writeWith(Mono.just(buffer));
    }

    /** Trace id of this request's server span (error handlers run outside the span's scope). */
    static String traceId(ServerWebExchange exchange) {
        return ServerRequestObservationContext.findCurrent(exchange.getAttributes())
                .map(context -> context.<TracingContext>get(TracingContext.class))
                .map(TracingContext::getSpan)
                .map(span -> span.context().traceId())
                .orElse(null);
    }
}
