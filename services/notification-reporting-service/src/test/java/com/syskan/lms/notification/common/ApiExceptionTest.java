package com.syskan.lms.notification.common;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.arguments;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.HttpStatus;

class ApiExceptionTest {

    static Stream<Arguments> exceptions() {
        return Stream.of(
                arguments(new BadRequestException("m"), HttpStatus.BAD_REQUEST, "BAD_REQUEST"),
                arguments(new BadRequestException("BAD_DATE", "m"), HttpStatus.BAD_REQUEST, "BAD_DATE"),
                arguments(new UnauthorizedException("m"), HttpStatus.UNAUTHORIZED, "UNAUTHORIZED"),
                arguments(new UnauthorizedException("TOKEN_EXPIRED", "m"), HttpStatus.UNAUTHORIZED, "TOKEN_EXPIRED"),
                arguments(new ForbiddenException("m"), HttpStatus.FORBIDDEN, "FORBIDDEN"),
                arguments(new ForbiddenException("NOT_OWNER", "m"), HttpStatus.FORBIDDEN, "NOT_OWNER"),
                arguments(new NotFoundException("m"), HttpStatus.NOT_FOUND, "NOT_FOUND"),
                arguments(new NotFoundException("USER_NOT_FOUND", "m"), HttpStatus.NOT_FOUND, "USER_NOT_FOUND"),
                arguments(new ConflictException("m"), HttpStatus.CONFLICT, "CONFLICT"),
                arguments(new ConflictException("EMAIL_TAKEN", "m"), HttpStatus.CONFLICT, "EMAIL_TAKEN"));
    }

    @ParameterizedTest
    @MethodSource("exceptions")
    void carriesStatusCodeAndMessage(ApiException exception, HttpStatus status, String code) {
        assertThat(exception.getStatus()).isEqualTo(status);
        assertThat(exception.getCode()).isEqualTo(code);
        assertThat(exception.getMessage()).isEqualTo("m");
        assertThat(exception.getFieldErrors()).isEmpty();
        assertThat(exception.getHeaders().isEmpty()).isTrue();
    }

    @Test
    void badRequestCanCarryFieldErrors() {
        List<ErrorResponse.FieldError> fields = new ArrayList<>(
                List.of(new ErrorResponse.FieldError("currentPassword", "Current password is incorrect")));

        BadRequestException exception = new BadRequestException("WRONG_PASSWORD", "m", fields);
        fields.clear();

        assertThat(exception.getStatus()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(exception.getCode()).isEqualTo("WRONG_PASSWORD");
        assertThat(exception.getFieldErrors())
                .containsExactly(new ErrorResponse.FieldError("currentPassword", "Current password is incorrect"));
    }
}
