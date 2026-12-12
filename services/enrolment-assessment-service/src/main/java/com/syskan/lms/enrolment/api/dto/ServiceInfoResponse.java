package com.syskan.lms.enrolment.api.dto;

import java.util.List;

/** Body of {@code GET /api/v1/enrolment/info}. */
public record ServiceInfoResponse(String service, String version, List<String> profiles) {
}
