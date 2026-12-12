package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/** HTTP 403: the caller may not do this (role, ownership or enrolment). */
public class ForbiddenException extends ApiException {

    public ForbiddenException(String code, String message) {
        super(HttpStatus.FORBIDDEN, code, message);
    }
}
