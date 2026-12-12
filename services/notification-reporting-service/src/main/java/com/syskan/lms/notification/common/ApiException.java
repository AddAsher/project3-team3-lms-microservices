package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/**
 * Base class for errors the API reports on purpose. Throw one of the subclasses
 * ({@link BadRequestException}, {@link NotFoundException}, ...) from application code;
 * {@link GlobalExceptionHandler} turns it into an {@link ErrorResponse}.
 * The message is shown to the client, so never put SQL, ids of other users or stack details in it.
 */
public abstract class ApiException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    protected ApiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }
}
