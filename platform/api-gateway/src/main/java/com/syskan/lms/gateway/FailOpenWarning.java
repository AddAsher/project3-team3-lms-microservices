package com.syskan.lms.gateway;

import java.time.Duration;
import java.util.function.LongSupplier;

import org.slf4j.Logger;

/**
 * A WARN for "Redis is down, so this check was skipped (fail open)", logged at most once per interval so a
 * Redis outage under load doesn't flood the log. The next WARN says how many were left out in between.
 */
public final class FailOpenWarning {

    private final Logger log;
    private final String what;
    private final long intervalNanos;
    private final LongSupplier nanoTime;
    private long nextWarnAt;
    private long suppressed;

    public FailOpenWarning(Logger log, String what) {
        this(log, what, Duration.ofSeconds(30), System::nanoTime);
    }

    FailOpenWarning(Logger log, String what, Duration interval, LongSupplier nanoTime) {
        this.log = log;
        this.what = what;
        this.intervalNanos = interval.toNanos();
        this.nanoTime = nanoTime;
        this.nextWarnAt = nanoTime.getAsLong();
    }

    /** Records one skipped check; logs a WARN unless one was logged less than an interval ago. */
    public synchronized void skipped(String reason) {
        long now = nanoTime.getAsLong();
        if (now - nextWarnAt < 0) {
            suppressed++;
            return;
        }
        if (suppressed > 0) {
            log.warn("Redis unavailable: {} skipped (fail open): {} ({} more since the last warning)",
                    what, reason, suppressed);
        } else {
            log.warn("Redis unavailable: {} skipped (fail open): {}", what, reason);
        }
        suppressed = 0;
        nextWarnAt = now + intervalNanos;
    }
}
