package com.syskan.lms.content.api.dto;

import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.UUID;

/** The ids of every module (or lesson) in their new order: the first id becomes position 1. */
public record ReorderRequest(@NotEmpty(message = "ids are required") List<@NotNull UUID> ids) {
}
