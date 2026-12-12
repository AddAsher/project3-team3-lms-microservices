package com.syskan.lms.identity.api.dto;

import java.util.List;

/** One page of results: {@code content}, 0-based {@code page}, {@code size}, {@code totalElements}, {@code totalPages}. */
public record PageResponse<T>(List<T> content, int page, int size, long totalElements, int totalPages) {
}
