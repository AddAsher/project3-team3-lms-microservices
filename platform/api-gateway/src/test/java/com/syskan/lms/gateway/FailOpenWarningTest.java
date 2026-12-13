package com.syskan.lms.gateway;

import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import org.junit.jupiter.api.Test;
import org.slf4j.Logger;

/** One WARN per interval while Redis is down, then a count of the ones left out. */
class FailOpenWarningTest {

    @Test
    void warnsAtOnceThenAtMostOncePerInterval() {
        Logger log = mock(Logger.class);
        AtomicLong clock = new AtomicLong(-5_000);
        FailOpenWarning warning = new FailOpenWarning(log, "user rate limit", Duration.ofNanos(1_000), clock::get);

        warning.skipped("first");
        clock.addAndGet(500);
        warning.skipped("second");
        warning.skipped("third");
        clock.addAndGet(500);
        warning.skipped("fourth");
        clock.addAndGet(1_000);
        warning.skipped("fifth");

        verify(log).warn("Redis unavailable: {} skipped (fail open): {}", "user rate limit", "first");
        verify(log).warn("Redis unavailable: {} skipped (fail open): {} ({} more since the last warning)",
                "user rate limit", "fourth", 2L);
        verify(log).warn("Redis unavailable: {} skipped (fail open): {}", "user rate limit", "fifth");
        verify(log, times(2)).warn(anyString(), eq("user rate limit"), anyString());
        verifyNoMoreInteractions(log);
    }

    @Test
    void publicConstructorWarnsOnTheFirstCall() {
        Logger log = mock(Logger.class);

        new FailOpenWarning(log, "token revocation check").skipped("x");

        verify(log).warn("Redis unavailable: {} skipped (fail open): {}", "token revocation check", "x");
    }
}
