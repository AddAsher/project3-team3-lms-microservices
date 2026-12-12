package com.syskan.lms.notification.common;

import java.time.Instant;
import java.util.List;

import org.slf4j.MDC;
import org.springframework.http.HttpStatus;

/**
 * The one error body every endpoint returns (HLD §4.8). Field order is part of the contract.
 * {@code traceId} is always present (it is {@code null} when no trace is active), and
 * {@code fieldErrors} is an empty list unless validation failed.
 */
public record ErrorResponse(
        Instant timestamp,
        int status,
        String code,
        String message,
        String path,
        String traceId,
        List<FieldError> fieldErrors) {

    /** MDC key that Micrometer Tracing fills with the current trace id. */
    public static final String TRACE_ID_MDC_KEY = "traceId";

    /** One invalid request field. */
    public record FieldError(String field, String message) {
    }

    public static ErrorResponse of(HttpStatus status, String code, String message, String path) {
        return of(status, code, message, path, List.of());
    }

    public static ErrorResponse of(HttpStatus status, String code, String message, String path,
            List<FieldError> fieldErrors) {
        return new ErrorResponse(Instant.now(), status.value(), code, message, path,
                MDC.get(TRACE_ID_MDC_KEY), List.copyOf(fieldErrors));
    }
}
