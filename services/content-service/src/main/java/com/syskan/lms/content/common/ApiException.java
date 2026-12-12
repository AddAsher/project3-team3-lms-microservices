package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/**
 * Base for errors the API reports on purpose. Throw a subclass; {@link GlobalExceptionHandler}
 * turns it into an {@link ErrorResponse} with this status and code.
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
