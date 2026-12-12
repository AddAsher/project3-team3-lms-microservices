package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/** The caller may not do this (403). Default code {@code FORBIDDEN}; pass your own code for a more specific error. */
public class ForbiddenException extends ApiException {

    public ForbiddenException(String message) {
        this("FORBIDDEN", message);
    }

    public ForbiddenException(String code, String message) {
        super(HttpStatus.FORBIDDEN, code, message);
    }
}
