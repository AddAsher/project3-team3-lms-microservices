package com.syskan.lms.course.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/course/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
