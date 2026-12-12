package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/** HTTP 400: the request is well-formed but not acceptable. */
public class BadRequestException extends ApiException {

    public BadRequestException(String code, String message) {
        super(HttpStatus.BAD_REQUEST, code, message);
    }
}
