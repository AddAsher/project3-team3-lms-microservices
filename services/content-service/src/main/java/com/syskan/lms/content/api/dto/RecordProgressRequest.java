package com.syskan.lms.content.api.dto;

import com.syskan.lms.content.domain.ProgressStatus;
import jakarta.validation.constraints.NotNull;

/** Only IN_PROGRESS and COMPLETED can be requested; any other value is rejected as malformed. */
public record RecordProgressRequest(@NotNull Status status) {

    public enum Status {
        IN_PROGRESS,
        COMPLETED;

        public ProgressStatus toDomain() {
            return ProgressStatus.valueOf(name());
        }
    }
}
