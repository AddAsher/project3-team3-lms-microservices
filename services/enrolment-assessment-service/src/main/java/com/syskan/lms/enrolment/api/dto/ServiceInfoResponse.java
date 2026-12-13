package com.syskan.lms.enrolment.api.dto;

import java.util.List;

/**
 * Body of {@code GET /api/v1/enrolment/info}. {@code instance} is the container's host name, so a caller
 * can see which replica answered.
 */
public record ServiceInfoResponse(String service, String version, String instance, List<String> profiles) {
}
