package com.syskan.lms.content.common;

import org.springframework.http.HttpStatus;

/** HTTP 404: the resource does not exist here. */
public class NotFoundException extends ApiException {

    public NotFoundException(String code, String message) {
        super(HttpStatus.NOT_FOUND, code, message);
    }
}
