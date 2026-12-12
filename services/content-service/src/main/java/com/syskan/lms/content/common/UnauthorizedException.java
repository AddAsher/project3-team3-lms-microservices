package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/** HTTP 401: the caller is not authenticated. */
public class UnauthorizedException extends ApiException {

    public UnauthorizedException(String code, String message) {
        super(HttpStatus.UNAUTHORIZED, code, message);
    }
}
