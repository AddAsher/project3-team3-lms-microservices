package com.syskan.lms.content.domain;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class EnrolmentStatusTest {

    @Test
    void onlyConfirmedAndCompletedGrantAccess() {
        assertThat(EnrolmentStatus.CONFIRMED.grantsAccess()).isTrue();
        assertThat(EnrolmentStatus.COMPLETED.grantsAccess()).isTrue();
        assertThat(EnrolmentStatus.PENDING.grantsAccess()).isFalse();
        assertThat(EnrolmentStatus.REJECTED.grantsAccess()).isFalse();
    }
}
