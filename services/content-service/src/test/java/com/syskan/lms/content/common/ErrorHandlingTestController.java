package com.syskan.lms.content.common;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Test-only endpoints that throw each kind of error, for {@link GlobalExceptionHandlerTest}. */
@RestController
@RequestMapping("/test/errors")
class ErrorHandlingTestController {

    @GetMapping("/bad-request")
    void badRequest() {
        throw new BadRequestException("SOMETHING_INVALID", "bad");
    }

    @GetMapping("/unauthorized")
    void unauthorized() {
        throw new UnauthorizedException("UNAUTHORIZED", "who are you");
    }

    @GetMapping("/integrity")
    void integrity() {
        throw new DataIntegrityViolationException("duplicate key value violates unique constraint uq_x");
    }

    @GetMapping("/optimistic")
    void optimistic() {
        throw new OptimisticLockingFailureException("stale");
    }

    @GetMapping("/boom")
    void boom() {
        throw new IllegalStateException("secret internal detail");
    }

    @GetMapping("/admin-only")
    @PreAuthorize("hasRole('ADMIN')")
    void adminOnly() {
    }
}
