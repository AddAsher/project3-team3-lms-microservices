package com.syskan.lms.identity.application;

import com.syskan.lms.identity.common.ApiException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;

/** 423 {@code ACCOUNT_LOCKED} with {@code Retry-After} (seconds until the lock ends). */
public class AccountLockedException extends ApiException {

    public static final String CODE = "ACCOUNT_LOCKED";

    private final long retryAfterSeconds;

    public AccountLockedException(long retryAfterSeconds) {
        super(HttpStatus.LOCKED, CODE, "Too many failed logins. Try again later");
        this.retryAfterSeconds = retryAfterSeconds;
    }

    public long getRetryAfterSeconds() {
        return retryAfterSeconds;
    }

    @Override
    public HttpHeaders getHeaders() {
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.RETRY_AFTER, Long.toString(retryAfterSeconds));
        return headers;
    }
}
