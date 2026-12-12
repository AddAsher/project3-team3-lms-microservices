package com.syskan.lms.identity.application;

import static com.syskan.lms.identity.application.AuthServiceLoginTest.assertError;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Duration;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.common.ApiException;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.RefreshToken;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.HttpStatus;

/** Refresh-token rotation and reuse detection (HLD §4.9, P3-ID-001), and logout. */
class AuthServiceRefreshTest extends AuthServiceTestSupport {

    private static final String VALUE = "old-refresh-token-value";

    private final User user = activeUser("ada@lms.test");
    private final UUID family = UUID.randomUUID();

    private RefreshToken stored(String value, java.time.Instant expiresAt) {
        RefreshToken token = new RefreshToken(user.getId(), OpaqueTokens.sha256(value), family, expiresAt);
        when(refreshTokens.findByTokenHash(OpaqueTokens.sha256(value))).thenReturn(Optional.of(token));
        return token;
    }

    @Test
    void validTokenIsRotatedInTheSameFamily() {
        RefreshToken old = stored(VALUE, NOW.plus(Duration.ofDays(1)));
        when(users.findWithRolesById(user.getId())).thenReturn(Optional.of(user));

        AuthTokens result = service(passwordEncoder).refresh(VALUE);

        ArgumentCaptor<RefreshToken> saved = ArgumentCaptor.forClass(RefreshToken.class);
        verify(refreshTokens).save(saved.capture());
        RefreshToken replacement = saved.getValue();
        assertThat(replacement.getFamilyId()).isEqualTo(family);
        assertThat(replacement.getUserId()).isEqualTo(user.getId());
        assertThat(replacement.getTokenHash()).isEqualTo(OpaqueTokens.sha256(result.refreshToken()));
        assertThat(replacement.getExpiresAt()).isEqualTo(NOW.plus(Duration.ofDays(7)));
        assertThat(result.refreshToken()).isNotEqualTo(VALUE);
        assertThat(old.isRevoked()).isTrue();
        assertThat(old.getRevokedAt()).isEqualTo(NOW);
        assertThat(old.getReplacedBy()).isEqualTo(replacement.getId());
        verify(tokens).issue(user, family);
        assertThat(result.user().id()).isEqualTo(user.getId());
        assertThat(result.refreshExpiresAt()).isEqualTo(replacement.getExpiresAt());
    }

    @Test
    void unknownTokenIsRejected() {
        when(refreshTokens.findByTokenHash(any())).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service(passwordEncoder).refresh("no-such-token"))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));
        verify(refreshTokens, never()).save(any());
    }

    @Test
    void expiredTokenIsRejected() {
        stored(VALUE, NOW);

        assertThatThrownBy(() -> service(passwordEncoder).refresh(VALUE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));
        verify(refreshTokens, never()).save(any());
        verify(refreshTokens, never()).revokeFamily(any(), any());
    }

    @Test
    void reusingARotatedTokenRevokesTheWholeFamily() {
        RefreshToken old = stored(VALUE, NOW.plus(Duration.ofDays(1)));
        old.revoke(NOW.minusSeconds(30), UUID.randomUUID());

        assertThatThrownBy(() -> service(passwordEncoder).refresh(VALUE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));

        verify(refreshTokens).revokeFamily(family, NOW);
        verify(audit).record(AuditAction.REFRESH_TOKEN_REUSE, user.getId(), AuditService.TARGET_USER, user.getId(),
                Map.of("familyId", family.toString()));
        verify(refreshTokens, never()).save(any());
    }

    @Test
    void aTokenRevokedByLogoutIsRejectedWithoutReuseHandling() {
        RefreshToken old = stored(VALUE, NOW.plus(Duration.ofDays(1)));
        old.revoke(NOW.minusSeconds(30), null);

        assertThatThrownBy(() -> service(passwordEncoder).refresh(VALUE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));
        verify(refreshTokens, never()).revokeFamily(any(), any());
        verify(audit, never()).record(any(), any(), any(), any(), any());
    }

    @Test
    void inactiveUserIsRejectedAndTheFamilyRevoked() {
        stored(VALUE, NOW.plus(Duration.ofDays(1)));
        user.changeStatus(UserStatus.INACTIVE);
        when(users.findWithRolesById(user.getId())).thenReturn(Optional.of(user));

        assertThatThrownBy(() -> service(passwordEncoder).refresh(VALUE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));
        verify(refreshTokens).revokeFamily(family, NOW);
        verify(refreshTokens, never()).save(any());
    }

    @Test
    void missingUserIsRejected() {
        stored(VALUE, NOW.plus(Duration.ofDays(1)));
        when(users.findWithRolesById(user.getId())).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service(passwordEncoder).refresh(VALUE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN"));
        verify(refreshTokens).revokeFamily(family, NOW);
    }

    @Test
    void logoutRevokesTheTokenAndIsIdempotent() {
        RefreshToken token = stored(VALUE, NOW.plus(Duration.ofDays(1)));
        AuthService service = service(passwordEncoder);

        service.logout(VALUE);
        assertThat(token.getRevokedAt()).isEqualTo(NOW);
        assertThat(token.getReplacedBy()).isNull();

        service.logout(VALUE);
        assertThat(token.getRevokedAt()).isEqualTo(NOW);

        when(refreshTokens.findByTokenHash(any())).thenReturn(Optional.empty());
        service.logout("unknown");
    }
}
