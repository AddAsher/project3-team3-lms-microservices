package com.syskan.lms.identity.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/**
 * Login policy ({@code lms.auth.*}, HLD §4.9): lock the account for {@code lockDuration} after
 * {@code maxFailedLogins} wrong passwords in a row; refresh tokens live {@code refreshTokenTtl}.
 */
@ConfigurationProperties("lms.auth")
public record AuthProperties(
        @DefaultValue("5") int maxFailedLogins,
        @DefaultValue("15m") Duration lockDuration,
        @DefaultValue("7d") Duration refreshTokenTtl) {
}
