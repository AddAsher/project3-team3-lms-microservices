package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.syskan.lms.content.domain.LessonProgress.Outcome;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class LessonProgressTest {

    static final Instant T1 = Instant.parse("2026-12-01T10:00:00Z");
    static final Instant T2 = Instant.parse("2026-12-02T10:00:00Z");

    final LessonProgress progress = new LessonProgress(UUID.randomUUID(), UUID.randomUUID());

    @Test
    void startsNotStarted() {
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.NOT_STARTED);
        assertThat(progress.getCompletedAt()).isNull();
        assertThat(progress.getId()).isNotNull();
        assertThat(progress.getCreatedBy()).isEqualTo(progress.getLearnerId());
    }

    @Test
    void startThenComplete() {
        assertThat(progress.moveTo(ProgressStatus.IN_PROGRESS, T1)).isEqualTo(Outcome.STARTED);
        assertThat(progress.getCompletedAt()).isNull();
        assertThat(progress.moveTo(ProgressStatus.COMPLETED, T2)).isEqualTo(Outcome.COMPLETED);
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.COMPLETED);
        assertThat(progress.getCompletedAt()).isEqualTo(T2);
    }

    @Test
    void completeDirectly() {
        assertThat(progress.moveTo(ProgressStatus.COMPLETED, T1)).isEqualTo(Outcome.COMPLETED);
    }

    @Test
    void repeatingAStatusChangesNothing() {
        progress.moveTo(ProgressStatus.IN_PROGRESS, T1);
        assertThat(progress.moveTo(ProgressStatus.IN_PROGRESS, T2)).isEqualTo(Outcome.UNCHANGED);

        progress.moveTo(ProgressStatus.COMPLETED, T1);
        assertThat(progress.moveTo(ProgressStatus.COMPLETED, T2)).isEqualTo(Outcome.UNCHANGED);
        assertThat(progress.getCompletedAt()).isEqualTo(T1);
    }

    @Test
    void completedCannotGoBack() {
        progress.moveTo(ProgressStatus.COMPLETED, T1);
        assertThat(progress.moveTo(ProgressStatus.IN_PROGRESS, T2)).isEqualTo(Outcome.REJECTED);
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.COMPLETED);
    }

    @Test
    void notStartedCannotBeRequested() {
        assertThatThrownBy(() -> progress.moveTo(ProgressStatus.NOT_STARTED, T1))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
