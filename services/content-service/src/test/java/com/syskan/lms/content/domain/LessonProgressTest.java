package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;

import com.syskan.lms.content.domain.LessonProgress.Outcome;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Same rules as P2's ProgressRulesTest: any status, any time; completedAt follows COMPLETED. */
class LessonProgressTest {

    static final Instant T1 = Instant.parse("2026-12-01T10:00:00Z");
    static final Instant T2 = Instant.parse("2026-12-02T10:00:00Z");

    final LessonProgress progress = new LessonProgress(UUID.randomUUID(), UUID.randomUUID());

    @Test
    void startsNotStartedWithNoCompletedAt() {
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.NOT_STARTED);
        assertThat(progress.getCompletedAt()).isNull();
        assertThat(progress.getId()).isNotNull();
        assertThat(progress.getCreatedBy()).isEqualTo(progress.getLearnerId());
    }

    @Test
    void startThenComplete() {
        assertThat(progress.changeStatus(ProgressStatus.IN_PROGRESS, T1)).isEqualTo(Outcome.CHANGED);
        assertThat(progress.getCompletedAt()).isNull();
        assertThat(progress.changeStatus(ProgressStatus.COMPLETED, T2)).isEqualTo(Outcome.COMPLETED);
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.COMPLETED);
        assertThat(progress.getCompletedAt()).isEqualTo(T2);
    }

    @Test
    void completingAgainKeepsTheFirstCompletedAt() {
        progress.changeStatus(ProgressStatus.COMPLETED, T1);
        assertThat(progress.changeStatus(ProgressStatus.COMPLETED, T2)).isEqualTo(Outcome.UNCHANGED);
        assertThat(progress.getCompletedAt()).isEqualTo(T1);
    }

    @Test
    void goingBackFromCompletedClearsCompletedAt() {
        progress.changeStatus(ProgressStatus.COMPLETED, T1);
        assertThat(progress.changeStatus(ProgressStatus.IN_PROGRESS, T2)).isEqualTo(Outcome.CHANGED);
        assertThat(progress.getCompletedAt()).isNull();
        assertThat(progress.changeStatus(ProgressStatus.NOT_STARTED, T2)).isEqualTo(Outcome.CHANGED);
        assertThat(progress.getStatus()).isEqualTo(ProgressStatus.NOT_STARTED);
    }

    @Test
    void settingNotStartedOnANewRowChangesNothing() {
        assertThat(progress.changeStatus(ProgressStatus.NOT_STARTED, T1)).isEqualTo(Outcome.UNCHANGED);
    }
}
