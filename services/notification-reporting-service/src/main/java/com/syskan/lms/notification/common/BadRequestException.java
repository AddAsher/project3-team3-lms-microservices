package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/** The request is invalid (400). Default code {@code BAD_REQUEST}; pass your own code for a more specific error. */
public class BadRequestException extends ApiException {

    public BadRequestException(String message) {
        this("BAD_REQUEST", message);
    }

    public BadRequestException(String code, String message) {
        super(HttpStatus.BAD_REQUEST, code, message);
    }
}
