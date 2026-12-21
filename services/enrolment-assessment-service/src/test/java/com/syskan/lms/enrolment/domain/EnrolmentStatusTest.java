package com.syskan.lms.enrolment.domain;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class EnrolmentStatusTest {
    @Test
    void exposesEveryPersistedStatus() {
        assertThat(EnrolmentStatus.values()).containsExactly(
                EnrolmentStatus.PENDING,
                EnrolmentStatus.CONFIRMED,
                EnrolmentStatus.REJECTED,
                EnrolmentStatus.COMPLETED,
                EnrolmentStatus.WITHDRAWN);
    }
}
