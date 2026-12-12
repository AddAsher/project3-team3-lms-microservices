package com.syskan.lms.notification.common;

import java.util.List;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;

/**
 * Base class for errors the API reports on purpose. Throw one of the subclasses
 * ({@link BadRequestException}, {@link NotFoundException}, ...) from application code;
 * {@link GlobalExceptionHandler} turns it into an {@link ErrorResponse}.
 * The message is shown to the client, so never put SQL, ids of other users or stack details in it.
 * A subclass may also report {@link #getFieldErrors() field errors} and extra
 * {@link #getHeaders() response headers} (for example {@code Retry-After}).
 */
public abstract class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String code;
    private final List<ErrorResponse.FieldError> fieldErrors;

    protected ApiException(HttpStatus status, String code, String message) {
        this(status, code, message, List.of());
    }

    protected ApiException(HttpStatus status, String code, String message,
            List<ErrorResponse.FieldError> fieldErrors) {
        super(message);
        this.status = status;
        this.code = code;
        this.fieldErrors = List.copyOf(fieldErrors);
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }

    /** Field errors for the response's {@code fieldErrors}; empty unless the subclass passed some. */
    public List<ErrorResponse.FieldError> getFieldErrors() {
        return fieldErrors;
    }

    /** Extra response headers. None by default; override to add one, e.g. {@code Retry-After}. */
    public HttpHeaders getHeaders() {
        return HttpHeaders.EMPTY;
    }
}
