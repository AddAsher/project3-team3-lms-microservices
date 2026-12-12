package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/** The caller is not authenticated (401). Default code {@code UNAUTHORIZED}; pass your own code for a more specific error. */
public class UnauthorizedException extends ApiException {

    public UnauthorizedException(String message) {
        this("UNAUTHORIZED", message);
    }

    public UnauthorizedException(String code, String message) {
        super(HttpStatus.UNAUTHORIZED, code, message);
    }
}
