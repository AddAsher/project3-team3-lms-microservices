package com.syskan.lms.notification.common;

import org.springframework.http.HttpStatus;

/** The resource does not exist (404). Default code {@code NOT_FOUND}; pass your own code for a more specific error. */
public class NotFoundException extends ApiException {

    public NotFoundException(String message) {
        this("NOT_FOUND", message);
    }

    public NotFoundException(String code, String message) {
        super(HttpStatus.NOT_FOUND, code, message);
    }
}
