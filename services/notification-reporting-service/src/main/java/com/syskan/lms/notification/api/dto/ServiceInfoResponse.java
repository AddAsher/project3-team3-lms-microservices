package com.syskan.lms.notification.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/notification/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
