package com.syskan.lms.review.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/review/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
