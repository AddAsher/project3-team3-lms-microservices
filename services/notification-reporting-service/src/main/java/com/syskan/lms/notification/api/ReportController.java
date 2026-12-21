package com.syskan.lms.notification.api;

import com.syskan.lms.notification.application.NotificationService;
import io.swagger.v3.oas.annotations.Operation;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** Admin reporting (FR-019). The gateway also restricts /api/v1/admin/** to ADMIN. */
@RestController
public class ReportController {
    private final NotificationService notifications;

    public ReportController(NotificationService notifications) {
        this.notifications = notifications;
    }

    @Operation(summary = "Dashboard summary metrics (ADMIN); null means not available yet")
    @GetMapping("/api/v1/admin/reports/summary")
    @PreAuthorize("hasRole('ADMIN')")
    public NotificationService.DashboardSummary summary() {
        return notifications.summary();
    }
}
