package com.syskan.lms.gateway.ratelimit;

import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

import org.junit.jupiter.api.Test;

class PerMinuteRedisRateLimiterTest {

    @Test
    void limitBelowOnePerMinuteIsRejectedAtStartup() {
        assertThatIllegalArgumentException().isThrownBy(() -> new PerMinuteRedisRateLimiter("user", 0))
                .withMessageContaining("user");
    }
}
