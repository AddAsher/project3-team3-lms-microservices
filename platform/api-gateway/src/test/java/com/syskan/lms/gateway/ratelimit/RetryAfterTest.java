package com.syskan.lms.gateway.ratelimit;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.HttpHeaders;

/** Whole seconds until one more request fits in the bucket, never less than 1. */
class RetryAfterTest {

    @ParameterizedTest(name = "remaining {0}, requested {1}, per second {2} -> {3} s")
    @CsvSource({
        "0, 60, 100, 1",    // 100/min user limit: one request every 0.6 s
        "0, 60, 20, 3",     // 20/min sign-in limit: one request every 3 s
        "30, 60, 20, 2",    // half a request's tokens left
        "59, 60, 20, 1",
        "60, 60, 20, 1",    // already enough (raced with a refill): still at least 1
        "-1, 60, 20, 3",    // limiter's "unknown" value counts as 0
    })
    void secondsUntilTheNextRequestFits(String remaining, String requested, String perSecond, long expected) {
        HttpHeaders headers = new HttpHeaders();
        headers.set(RetryAfter.REMAINING, remaining);
        headers.set(RetryAfter.REQUESTED_TOKENS, requested);
        headers.set(RetryAfter.REPLENISH_RATE, perSecond);

        assertThat(RetryAfter.seconds(headers)).isEqualTo(expected);
    }

    @Test
    void missingOrBrokenHeadersGiveOneSecond() {
        HttpHeaders broken = new HttpHeaders();
        broken.set(RetryAfter.REPLENISH_RATE, "lots");

        assertThat(RetryAfter.seconds(null)).isEqualTo(1);
        assertThat(RetryAfter.seconds(new HttpHeaders())).isEqualTo(1);
        assertThat(RetryAfter.seconds(broken)).isEqualTo(1);
    }
}
