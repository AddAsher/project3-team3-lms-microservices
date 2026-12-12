package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/** The request conflicts with the current state (409). Default code {@code CONFLICT}; pass your own code for a more specific error. */
public class ConflictException extends ApiException {

    public ConflictException(String message) {
        this("CONFLICT", message);
    }

    public ConflictException(String code, String message) {
        super(HttpStatus.CONFLICT, code, message);
    }
}
