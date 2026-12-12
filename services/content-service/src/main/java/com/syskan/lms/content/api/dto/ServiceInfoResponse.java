package com.syskan.lms.content.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/content/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
