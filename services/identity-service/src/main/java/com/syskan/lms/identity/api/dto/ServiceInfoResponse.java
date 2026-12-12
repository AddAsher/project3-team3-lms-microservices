package com.syskan.lms.identity.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/identity/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
