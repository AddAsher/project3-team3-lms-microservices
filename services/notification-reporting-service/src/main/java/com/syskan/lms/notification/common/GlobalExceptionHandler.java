package com.syskan.lms.notification.common;

import java.util.Arrays;
import java.util.List;
import java.util.stream.Collectors;

import jakarta.persistence.OptimisticLockException;
import jakarta.servlet.http.HttpServletRequest;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.AuthenticationException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.exc.InputCoercionException;
import tools.jackson.core.exc.StreamReadException;
import tools.jackson.databind.exc.InvalidFormatException;
import tools.jackson.databind.exc.UnrecognizedPropertyException;

/**
 * Turns every exception into an {@link ErrorResponse}. This is the only
 * {@code @RestControllerAdvice} in the service: do not add another one.
 * Responses never contain stack traces, SQL or exception class names.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ApiException.class)
    ResponseEntity<ErrorResponse> handleApi(ApiException ex, HttpServletRequest request) {
        return ResponseEntity.status(ex.getStatus()).headers(ex.getHeaders()).body(ErrorResponse.of(
                ex.getStatus(), ex.getCode(), ex.getMessage(), request.getRequestURI(), ex.getFieldErrors()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ErrorResponse> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        List<ErrorResponse.FieldError> fieldErrors = ex.getBindingResult().getFieldErrors().stream()
                .map(error -> new ErrorResponse.FieldError(error.getField(), error.getDefaultMessage()))
                .toList();
        return ResponseEntity.badRequest().body(ErrorResponse.of(HttpStatus.BAD_REQUEST, "VALIDATION_FAILED",
                "Request validation failed", request.getRequestURI(), fieldErrors));
    }

    /**
     * A request body that could not be read. The code is always {@code MALFORMED_REQUEST}; the message (and
     * {@code fieldErrors} when one field is to blame) says what was wrong, never how the parser failed.
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ErrorResponse> handleUnreadable(HttpMessageNotReadableException ex, HttpServletRequest request) {
        JacksonException cause = jacksonCause(ex);
        String field = cause == null ? "" : fieldPath(cause);
        String message;
        List<ErrorResponse.FieldError> fieldErrors = List.of();
        if (cause == null) {
            message = "Request body is missing";
        } else if (cause instanceof UnrecognizedPropertyException) {
            message = "Unknown field '" + field + "'";
            fieldErrors = List.of(new ErrorResponse.FieldError(field, "unknown field"));
        } else if (field.isEmpty()) {
            message = cause instanceof StreamReadException
                    ? "Request body is not valid JSON"
                    : "Request body does not have the expected structure";
        } else if (cause instanceof InvalidFormatException invalid && invalid.getTargetType().isEnum()) {
            message = "Invalid value '" + invalid.getValue() + "' for '" + field + "'";
            fieldErrors = List.of(new ErrorResponse.FieldError(field,
                    "must be one of " + enumNames(invalid.getTargetType())));
        } else if (cause instanceof StreamReadException && !(cause instanceof InputCoercionException)) {
            // A syntax error inside a field's value (e.g. a trailing comma): still a JSON problem, not a value problem.
            message = "Request body is not valid JSON";
        } else {
            message = "Invalid value for '" + field + "'";
            fieldErrors = List.of(new ErrorResponse.FieldError(field, "invalid value"));
        }
        return ResponseEntity.badRequest().body(ErrorResponse.of(HttpStatus.BAD_REQUEST, "MALFORMED_REQUEST",
                message, request.getRequestURI(), fieldErrors));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    ResponseEntity<ErrorResponse> handleTypeMismatch(MethodArgumentTypeMismatchException ex,
            HttpServletRequest request) {
        return build(HttpStatus.BAD_REQUEST, "INVALID_PARAMETER",
                "Parameter '" + ex.getName() + "' has an invalid value", request);
    }

    @ExceptionHandler(NoResourceFoundException.class)
    ResponseEntity<ErrorResponse> handleNoResource(NoResourceFoundException ex, HttpServletRequest request) {
        return build(HttpStatus.NOT_FOUND, "NOT_FOUND", "Resource not found", request);
    }

    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    ResponseEntity<ErrorResponse> handleMethodNotSupported(HttpRequestMethodNotSupportedException ex,
            HttpServletRequest request) {
        return build(HttpStatus.METHOD_NOT_ALLOWED, "METHOD_NOT_ALLOWED",
                "Method " + ex.getMethod() + " is not supported here", request);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ErrorResponse> handleDataIntegrity(DataIntegrityViolationException ex, HttpServletRequest request) {
        log.warn("Data integrity violation on {}: {}", request.getRequestURI(), ex.getMostSpecificCause().getMessage());
        return build(HttpStatus.CONFLICT, "CONFLICT", "The request conflicts with existing data", request);
    }

    /**
     * Two requests changed the same row at the same time (a JPA {@code @Version} check failed).
     * Covers Spring's {@code ObjectOptimisticLockingFailureException} and the raw JPA exception.
     */
    @ExceptionHandler({OptimisticLockingFailureException.class, OptimisticLockException.class})
    ResponseEntity<ErrorResponse> handleConcurrentModification(Exception ex, HttpServletRequest request) {
        return build(HttpStatus.CONFLICT, "CONCURRENT_MODIFICATION",
                "The resource was changed by another request. Reload it and try again", request);
    }

    /** Method security ({@code @PreAuthorize}) failures thrown inside controllers land here. */
    @ExceptionHandler(AccessDeniedException.class)
    ResponseEntity<ErrorResponse> handleAccessDenied(AccessDeniedException ex, HttpServletRequest request) {
        return build(HttpStatus.FORBIDDEN, "FORBIDDEN", "Access denied", request);
    }

    @ExceptionHandler(AuthenticationException.class)
    ResponseEntity<ErrorResponse> handleAuthentication(AuthenticationException ex, HttpServletRequest request) {
        return build(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Authentication required", request);
    }

    /**
     * Everything else. Spring MVC's own client errors (missing parameter, unsupported media type, ...)
     * keep their 4xx status with a generic message; anything else is a 500.
     */
    @ExceptionHandler(Exception.class)
    ResponseEntity<ErrorResponse> handleOther(Exception ex, HttpServletRequest request) {
        if (ex instanceof org.springframework.web.ErrorResponse springError
                && springError.getStatusCode().is4xxClientError()) {
            HttpStatus status = HttpStatus.valueOf(springError.getStatusCode().value());
            return build(status, status.name(), status.getReasonPhrase(), request);
        }
        log.error("Unhandled error on {} {}", request.getMethod(), request.getRequestURI(), ex);
        return build(HttpStatus.INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "An unexpected error occurred", request);
    }

    /** The Jackson exception Spring wrapped, or {@code null} when there was no body to parse. */
    private static JacksonException jacksonCause(HttpMessageNotReadableException ex) {
        return ex.getCause() instanceof JacksonException jackson ? jackson : null;
    }

    /** The JSON path of the bad field, e.g. {@code level} or {@code lessons[2].title}; empty for the whole body. */
    private static String fieldPath(JacksonException ex) {
        StringBuilder path = new StringBuilder();
        for (JacksonException.Reference reference : ex.getPath()) {
            if (reference.getPropertyName() != null) {
                path.append(path.isEmpty() ? "" : ".").append(reference.getPropertyName());
            } else {
                path.append('[').append(reference.getIndex()).append(']');
            }
        }
        return path.toString();
    }

    private static String enumNames(Class<?> enumType) {
        return Arrays.stream(enumType.getEnumConstants())
                .map(constant -> ((Enum<?>) constant).name())
                .collect(Collectors.joining(", "));
    }

    private static ResponseEntity<ErrorResponse> build(HttpStatus status, String code, String message,
            HttpServletRequest request) {
        return ResponseEntity.status(status).body(ErrorResponse.of(status, code, message, request.getRequestURI()));
    }
}
