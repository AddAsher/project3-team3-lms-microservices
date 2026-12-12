package com.syskan.lms.identity.application;

import java.nio.charset.StandardCharsets;
import java.util.List;

import com.syskan.lms.identity.api.dto.IdentityValidation;
import com.syskan.lms.identity.common.BadRequestException;
import com.syskan.lms.identity.common.ErrorResponse;

/** What Bean Validation can't check: BCrypt's 72-byte limit (accented characters take 2+ bytes). From P2. */
final class PasswordRules {

    static final String VALIDATION_FAILED = "VALIDATION_FAILED";
    static final String VALIDATION_MESSAGE = "Request validation failed";

    private PasswordRules() {
    }

    static void requireBcryptLength(String rawPassword, String field) {
        if (rawPassword.getBytes(StandardCharsets.UTF_8).length > IdentityValidation.PASSWORD_MAX) {
            throw fieldError(field, IdentityValidation.PASSWORD_TOO_LONG);
        }
    }

    static BadRequestException fieldError(String field, String message) {
        return new BadRequestException(VALIDATION_FAILED, VALIDATION_MESSAGE,
                List.of(new ErrorResponse.FieldError(field, message)));
    }
}
