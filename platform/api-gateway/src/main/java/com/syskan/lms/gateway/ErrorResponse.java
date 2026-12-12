package com.syskan.lms.gateway;

import java.time.Instant;
import java.util.List;

/**
 * Same error body as the services (HLD §4.8), for errors the gateway produces itself:
 * unknown path (404), service down (503), service too slow (504). Field order is part of the contract.
 */
public record ErrorResponse(
        Instant timestamp,
        int status,
        String code,
        String message,
        String path,
        String traceId,
        List<FieldError> fieldErrors) {

    /** One invalid request field (always empty for gateway errors; kept for the shared shape). */
    public record FieldError(String field, String message) {
    }
}
