package com.syskan.lms.notification.support;

import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Test-only endpoint protected by method security. Lives in src/test. */
@RestController
class TestAdminController {

    @PreAuthorize("hasRole('ADMIN')")
    @GetMapping("/test/admin-only")
    String adminOnly() {
        return "ok";
    }
}
