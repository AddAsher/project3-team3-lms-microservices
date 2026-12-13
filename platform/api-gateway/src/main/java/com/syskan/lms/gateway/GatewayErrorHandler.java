package com.syskan.lms.gateway;

import java.net.ConnectException;
import java.net.UnknownHostException;

import com.syskan.lms.gateway.ratelimit.RetryAfter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.webflux.error.ErrorWebExceptionHandler;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebExchange;
import reactor.core.publisher.Mono;

/**
 * Turns every gateway error into an {@link ErrorResponse} JSON body instead of Spring's default page.
 * <ul>
 * <li>Service down (connection refused, unknown host, connect timeout): 503 {@code SERVICE_UNAVAILABLE}.</li>
 * <li>Rate limit exceeded: 429 {@code RATE_LIMITED} with {@code Retry-After} (whole seconds).</li>
 * <li>Errors with an HTTP status (no route = 404, response timeout = 504, ...): that status,
 *     with the status name as the code.</li>
 * <li>Anything else: 500 {@code INTERNAL_ERROR}, details only in the log.</li>
 * </ul>
 * Runs before Spring Boot's default handler (order -1).
 */
@Component
@Order(-2)
public class GatewayErrorHandler implements ErrorWebExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GatewayErrorHandler.class);

    private final GatewayErrorWriter writer;

    public GatewayErrorHandler(GatewayErrorWriter writer) {
        this.writer = writer;
    }

    @Override
    public Mono<Void> handle(ServerWebExchange exchange, Throwable ex) {
        if (exchange.getResponse().isCommitted()) {
            return Mono.error(ex);
        }
        String path = exchange.getRequest().getPath().value();
        HttpStatus status;
        String code;
        String message;
        if (isServiceUnreachable(ex)) {
            status = HttpStatus.SERVICE_UNAVAILABLE;
            code = status.name();
            message = "The service is not available. Try again later";
            log.warn("Service unreachable for {}: {}", path, ex.getMessage());
        } else if (ex instanceof HttpClientErrorException.TooManyRequests limited) {
            // From the RequestRateLimiter filter (throw-on-limit: true); its X-RateLimit-* headers stay on.
            long retryAfter = RetryAfter.seconds(limited.getResponseHeaders());
            exchange.getResponse().getHeaders().set(HttpHeaders.RETRY_AFTER, String.valueOf(retryAfter));
            status = HttpStatus.TOO_MANY_REQUESTS;
            code = "RATE_LIMITED";
            message = "Too many requests. Try again in " + retryAfter + " s";
        } else if (ex instanceof ResponseStatusException statusException) {
            status = HttpStatus.valueOf(statusException.getStatusCode().value());
            code = status.name();
            message = status.getReasonPhrase();
        } else {
            status = HttpStatus.INTERNAL_SERVER_ERROR;
            code = "INTERNAL_ERROR";
            message = "An unexpected error occurred";
            log.error("Unhandled gateway error on {}", path, ex);
        }
        return writer.write(exchange, status, code, message);
    }

    /** True if the gateway could not reach the service at all (stopped, not resolvable, not answering). */
    static boolean isServiceUnreachable(Throwable ex) {
        for (Throwable cause = ex; cause != null; cause = cause.getCause()) {
            if (cause instanceof ConnectException || cause instanceof UnknownHostException) {
                return true;
            }
        }
        return false;
    }
}
