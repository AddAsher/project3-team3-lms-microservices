package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/** HTTP 409: the change conflicts with current state. */
public class ConflictException extends ApiException {

    public ConflictException(String code, String message) {
        super(HttpStatus.CONFLICT, code, message);
    }
}
