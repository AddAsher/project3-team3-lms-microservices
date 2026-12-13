package com.syskan.lms.notification.support;

import java.util.List;

import jakarta.persistence.OptimisticLockException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;

import com.syskan.lms.notification.common.ApiException;
import com.syskan.lms.notification.common.ErrorResponse;
import com.syskan.lms.notification.common.NotFoundException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.orm.ObjectOptimisticLockingFailureException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.web.ErrorResponseException;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** Test-only endpoints that throw each kind of exception GlobalExceptionHandler maps. Lives in src/test. */
@RestController
@RequestMapping("/test/errors")
class TestErrorController {

    record NameRequest(@NotBlank String name) {
    }

    enum Level { BEGINNER, INTERMEDIATE, ADVANCED }

    record Item(String title) {
    }

    record ShapeRequest(Level level, Integer count, List<Item> items) {
    }

    @PostMapping("/body")
    void body(@RequestBody ShapeRequest body) {
        // reaching here means the body was readable
    }

    @GetMapping("/api-exception")
    void apiException() {
        throw new NotFoundException("USER_NOT_FOUND", "User not found");
    }

    @GetMapping("/api-exception-details")
    void apiExceptionWithFieldErrorsAndHeaders() {
        throw new ApiException(HttpStatus.LOCKED, "LOCKED_THING", "Try again later",
                List.of(new ErrorResponse.FieldError("thing", "is locked"))) {
            @Override
            public HttpHeaders getHeaders() {
                HttpHeaders headers = new HttpHeaders();
                headers.set(HttpHeaders.RETRY_AFTER, "30");
                return headers;
            }
        };
    }

    @PostMapping("/validation")
    void validation(@Valid @RequestBody NameRequest body) {
        // reaching here means the body was valid
    }

    @GetMapping("/type-mismatch/{id}")
    void typeMismatch(@PathVariable long id) {
        // reaching here means the id was a number
    }

    @GetMapping("/missing-param")
    void missingParam(@RequestParam String q) {
        // reaching here means q was present
    }

    @GetMapping("/data-integrity")
    void dataIntegrity() {
        throw new DataIntegrityViolationException(
                "ERROR: duplicate key value violates unique constraint \"users_email_key\"");
    }

    @GetMapping("/optimistic-lock")
    void optimisticLock() {
        throw new ObjectOptimisticLockingFailureException("Course", 42L);
    }

    @GetMapping("/jpa-optimistic-lock")
    void jpaOptimisticLock() {
        throw new OptimisticLockException("Row was updated or deleted by another transaction");
    }

    @GetMapping("/access-denied")
    void accessDenied() {
        throw new AccessDeniedException("internal detail");
    }

    @GetMapping("/authentication")
    void authentication() {
        throw new BadCredentialsException("internal detail");
    }

    @GetMapping("/spring-server-error")
    void springServerError() {
        throw new ErrorResponseException(HttpStatus.SERVICE_UNAVAILABLE);
    }

    @GetMapping("/unexpected")
    void unexpected() {
        throw new IllegalStateException("select password from users where id = 42");
    }
}
