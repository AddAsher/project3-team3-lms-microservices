package com.syskan.lms.content.common;

import java.time.Instant;
import java.util.List;

/** Error body shared by every endpoint (HLD §4.8). {@code traceId} is always present, possibly null. */
public record ErrorResponse(
        Instant timestamp,
        int status,
        String code,
        String message,
        String path,
        String traceId,
        List<FieldError> fieldErrors) {

    public record FieldError(String field, String message) {
    }
}
