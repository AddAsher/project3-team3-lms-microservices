package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.spy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;

import com.syskan.lms.identity.api.dto.LoginRequest;
import com.syskan.lms.identity.common.ApiException;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.RefreshToken;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Login rules (HLD §4.9, P3-ID-001): credentials, inactive accounts, lockout after 5 failures. */
class AuthServiceLoginTest extends AuthServiceTestSupport {

    @Test
    void correctPasswordIssuesTokensAndRecordsTheLogin() {
        User user = activeUser("ada@lms.test");
        user.recordFailedLogin(NOW, 5, Duration.ofMinutes(15));
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        AuthTokens result = service(passwordEncoder).login(new LoginRequest("  Ada@LMS.test ", PASSWORD));

        ArgumentCaptor<RefreshToken> saved = ArgumentCaptor.forClass(RefreshToken.class);
        verify(refreshTokens).save(saved.capture());
        RefreshToken stored = saved.getValue();
        assertThat(stored.getUserId()).isEqualTo(user.getId());
        assertThat(stored.getTokenHash()).isEqualTo(OpaqueTokens.sha256(result.refreshToken()))
                .isNotEqualTo(result.refreshToken()).hasSize(64);
        assertThat(stored.getExpiresAt()).isEqualTo(NOW.plus(Duration.ofDays(7)));
        assertThat(result.refreshExpiresAt()).isEqualTo(stored.getExpiresAt());
        assertThat(result.refreshToken()).matches("[A-Za-z0-9_-]{43}");
        assertThat(result.accessToken().value()).isEqualTo("access-" + stored.getFamilyId());
        verify(tokens).issue(user, stored.getFamilyId());

        assertThat(user.getFailedLoginCount()).isZero();
        assertThat(user.getLastLoginAt()).isEqualTo(NOW);
        assertThat(result.user().email()).isEqualTo("ada@lms.test");
        assertThat(result.user().lastLoginAt()).isEqualTo(NOW);
        verify(audit).record(AuditAction.LOGIN_SUCCESS, user.getId(), AuditService.TARGET_USER, user.getId(),
                Map.of());
    }

    @Test
    void wrongPasswordIsRejectedAndCounted() {
        User user = activeUser("ada@lms.test");
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service(passwordEncoder).login(new LoginRequest("ada@lms.test", "wrong-pass1")))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_CREDENTIALS"));

        assertThat(user.getFailedLoginCount()).isEqualTo(1);
        assertThat(user.getLockedUntil()).isNull();
        verify(audit).record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", "ada@lms.test", "reason", "BAD_PASSWORD", "failedCount", 1));
        verify(audit, never()).record(eq(AuditAction.ACCOUNT_LOCKED), any(), any(), any(), any());
        verify(refreshTokens, never()).save(any());
    }

    @Test
    void fifthWrongPasswordLocksTheAccountForFifteenMinutes() {
        User user = activeUser("ada@lms.test");
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));
        AuthService service = service(passwordEncoder);
        for (int i = 0; i < 4; i++) {
            assertThatThrownBy(() -> service.login(new LoginRequest("ada@lms.test", "wrong-pass1")))
                    .isInstanceOf(ApiException.class);
        }
        assertThat(user.getFailedLoginCount()).isEqualTo(4);

        assertThatThrownBy(() -> service.login(new LoginRequest("ada@lms.test", "wrong-pass1")))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_CREDENTIALS"));

        assertThat(user.getLockedUntil()).isEqualTo(NOW.plus(Duration.ofMinutes(15)));
        assertThat(user.getFailedLoginCount()).isZero();
        verify(audit).record(AuditAction.ACCOUNT_LOCKED, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", "ada@lms.test", "lockedUntil", NOW.plus(Duration.ofMinutes(15)).toString()));
    }

    @Test
    void lockedAccountGets423WithRetryAfterAndThePasswordIsNotChecked() {
        User user = activeUser("ada@lms.test");
        user.recordFailedLogin(NOW.minusSeconds(61), 1, Duration.ofMinutes(15));
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));
        PasswordEncoder encoder = spy(passwordEncoder);

        assertThatThrownBy(() -> service(encoder).login(new LoginRequest("ada@lms.test", PASSWORD)))
                .isInstanceOfSatisfying(AccountLockedException.class, ex -> {
                    assertError(ex, HttpStatus.LOCKED, "ACCOUNT_LOCKED");
                    assertThat(ex.getRetryAfterSeconds()).isEqualTo(15 * 60 - 61);
                    assertThat(ex.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("839");
                });

        verify(encoder, never()).matches(anyString(), anyString());
        verify(refreshTokens, never()).save(any());
        verify(audit).record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", "ada@lms.test", "reason", "ACCOUNT_LOCKED"));
    }

    @Test
    void retryAfterRoundsUpAndIsAtLeastOneSecond() {
        User user = activeUser("ada@lms.test");
        user.recordFailedLogin(NOW.minus(Duration.ofMinutes(15)).plusMillis(1), 1, Duration.ofMinutes(15));
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service(passwordEncoder).login(new LoginRequest("ada@lms.test", PASSWORD)))
                .isInstanceOfSatisfying(AccountLockedException.class,
                        ex -> assertThat(ex.getRetryAfterSeconds()).isEqualTo(1));
    }

    @Test
    void expiredLockAllowsLoginAgain() {
        User user = activeUser("ada@lms.test");
        user.recordFailedLogin(NOW.minus(Duration.ofMinutes(16)), 1, Duration.ofMinutes(15));
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        AuthTokens result = service(passwordEncoder).login(new LoginRequest("ada@lms.test", PASSWORD));

        assertThat(result.user().id()).isEqualTo(user.getId());
        assertThat(user.getLockedUntil()).isNull();
    }

    @Test
    void unknownEmailGetsTheSame401AfterADummyHashCheck() {
        when(users.findByEmail("nobody@lms.test")).thenReturn(Optional.empty());
        PasswordEncoder encoder = spy(passwordEncoder);

        assertThatThrownBy(() -> service(encoder).login(new LoginRequest("nobody@lms.test", PASSWORD)))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertError(ex, HttpStatus.UNAUTHORIZED, "INVALID_CREDENTIALS");
                    assertThat(ex.getMessage()).isEqualTo("Invalid email or password");
                });

        verify(encoder).matches(eq(PASSWORD), anyString());
        verify(audit).record(eq(AuditAction.LOGIN_FAILURE), isNull(), eq(AuditService.TARGET_USER), isNull(),
                eq(Map.of("email", "nobody@lms.test", "reason", "UNKNOWN_EMAIL")));
    }

    @Test
    void inactiveAccountWithCorrectPasswordGets403() {
        User user = activeUser("ada@lms.test");
        user.changeStatus(UserStatus.INACTIVE);
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service(passwordEncoder).login(new LoginRequest("ada@lms.test", PASSWORD)))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.FORBIDDEN,
                        "ACCOUNT_INACTIVE"));

        assertThat(user.getLastLoginAt()).isNull();
        verify(refreshTokens, never()).save(any());
        verify(audit).record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", "ada@lms.test", "reason", "ACCOUNT_INACTIVE"));
    }

    @Test
    void inactiveAccountWithWrongPasswordGetsThePlain401() {
        User user = activeUser("ada@lms.test");
        user.changeStatus(UserStatus.INACTIVE);
        when(users.findByEmail("ada@lms.test")).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service(passwordEncoder).login(new LoginRequest("ada@lms.test", "wrong-pass1")))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_CREDENTIALS"));
    }

    static void assertError(ApiException ex, HttpStatus status, String code) {
        assertThat(ex.getStatus()).isEqualTo(status);
        assertThat(ex.getCode()).isEqualTo(code);
    }
}
