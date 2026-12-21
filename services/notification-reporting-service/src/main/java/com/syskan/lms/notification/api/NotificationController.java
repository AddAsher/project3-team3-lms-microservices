package com.syskan.lms.notification.api;

import com.syskan.lms.notification.application.NotificationService;
import com.syskan.lms.notification.common.ForbiddenException;
import io.swagger.v3.oas.annotations.Operation;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * The caller's own notifications. The recipient is always the JWT subject; the optional
 * {@code recipientId} parameter the frontend still sends is accepted and ignored, so nobody
 * can read another user's notifications by changing it.
 */
@RestController
public class NotificationController {
    private final NotificationService notifications;

    public NotificationController(NotificationService notifications) {
        this.notifications = notifications;
    }

    @Operation(summary = "The caller's notifications, newest first")
    @GetMapping("/api/v1/notifications")
    public List<NotificationService.NotificationView> list(@AuthenticationPrincipal Jwt caller,
            @RequestParam(required = false) String recipientId) {
        return notifications.listFor(callerId(caller));
    }

    @Operation(summary = "Mark one of the caller's notifications as read")
    @PatchMapping("/api/v1/notifications/{id}/read")
    public NotificationService.NotificationView markRead(@PathVariable UUID id,
            @AuthenticationPrincipal Jwt caller,
            @RequestParam(required = false) String recipientId) {
        return notifications.markRead(id, callerId(caller));
    }

    private static UUID callerId(Jwt caller) {
        try {
            return UUID.fromString(caller.getSubject());
        } catch (IllegalArgumentException | NullPointerException ex) {
            throw new ForbiddenException("A user identity is required");
        }
    }
}
