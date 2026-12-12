package com.syskan.lms.identity.application;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.api.dto.LoginRequest;
import com.syskan.lms.identity.api.dto.RegisterRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.common.ApiException;
import com.syskan.lms.identity.common.ConflictException;
import com.syskan.lms.identity.common.ForbiddenException;
import com.syskan.lms.identity.common.UnauthorizedException;
import com.syskan.lms.identity.config.AuthProperties;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.RefreshToken;
import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.infrastructure.RefreshTokenRepository;
import com.syskan.lms.identity.infrastructure.RoleRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import com.syskan.lms.identity.security.AccessToken;
import com.syskan.lms.identity.security.TokenService;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Sign-up, login, refresh and logout (P3-ID-001, HLD §4.9).
 *
 * <p>Login and refresh commit even when they answer with an error ({@code noRollbackFor}): a failed
 * login must still count towards the lockout and leave its audit row, and a detected refresh-token
 * reuse must still revoke the family.
 */
@Service
public class AuthService {

    public static final String INVALID_CREDENTIALS = "INVALID_CREDENTIALS";
    public static final String ACCOUNT_INACTIVE = "ACCOUNT_INACTIVE";
    public static final String EMAIL_EXISTS = "EMAIL_EXISTS";
    public static final String INVALID_REFRESH_TOKEN = "INVALID_REFRESH_TOKEN";

    private final UserRepository users;
    private final RoleRepository roles;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder passwordEncoder;
    private final TokenService tokens;
    private final AuditService audit;
    private final IdentityEvents events;
    private final UserMapper mapper;
    private final Clock clock;
    private final AuthProperties props;
    /** Checked against when the email is unknown, so that case takes as long as a wrong password. */
    private final String dummyHash;

    public AuthService(UserRepository users, RoleRepository roles, RefreshTokenRepository refreshTokens,
            PasswordEncoder passwordEncoder, TokenService tokens, AuditService audit, IdentityEvents events,
            UserMapper mapper, Clock clock, AuthProperties props) {
        this.users = users;
        this.roles = roles;
        this.refreshTokens = refreshTokens;
        this.passwordEncoder = passwordEncoder;
        this.tokens = tokens;
        this.audit = audit;
        this.events = events;
        this.mapper = mapper;
        this.clock = clock;
        this.props = props;
        this.dummyHash = passwordEncoder.encode(UUID.randomUUID().toString());
    }

    /** Public sign-up: always an ACTIVE LEARNER. Audit row and {@code UserRegistered} commit with the user. */
    @Transactional
    public UserResponse register(RegisterRequest request) {
        PasswordRules.requireBcryptLength(request.password(), "password");
        String email = User.normalizeEmail(request.email());
        if (users.existsByEmail(email)) {
            throw emailExists();
        }
        Role learner = roles.findByName(RoleName.LEARNER)
                .orElseThrow(() -> new IllegalStateException("Role LEARNER is missing: check migration V2"));
        User user = new User(email, passwordEncoder.encode(request.password()), request.firstName(),
                request.lastName(), learner, null);
        try {
            user = users.saveAndFlush(user);
        } catch (DataIntegrityViolationException ex) {
            // Two sign-ups with the same email at once: the unique index decides.
            throw emailExists();
        }
        audit.record(AuditAction.USER_REGISTERED, user.getId(), AuditService.TARGET_USER, user.getId(),
                Map.of("email", email, "roles", List.of(RoleName.LEARNER.name())));
        events.userRegistered(user);
        return mapper.toResponse(user);
    }

    @Transactional(noRollbackFor = ApiException.class)
    public AuthTokens login(LoginRequest request) {
        Instant now = clock.instant();
        String email = User.normalizeEmail(request.email());
        Optional<User> found = users.findByEmail(email);
        if (found.isEmpty()) {
            passwordEncoder.matches(request.password(), dummyHash);
            audit.record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, null,
                    Map.of("email", email, "reason", "UNKNOWN_EMAIL"));
            throw invalidCredentials();
        }
        User user = found.get();
        if (user.isLocked(now)) {
            audit.record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                    Map.of("email", email, "reason", "ACCOUNT_LOCKED"));
            throw new AccountLockedException(retryAfterSeconds(user.getLockedUntil(), now));
        }
        if (!passwordEncoder.matches(request.password(), user.passwordHash())) {
            recordWrongPassword(user, email, now);
            throw invalidCredentials();
        }
        if (!user.isActive()) {
            audit.record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                    Map.of("email", email, "reason", ACCOUNT_INACTIVE));
            throw new ForbiddenException(ACCOUNT_INACTIVE, "This account is inactive");
        }
        user.recordSuccessfulLogin(now);
        AuthTokens result = issue(user, UUID.randomUUID(), now).tokens();
        audit.record(AuditAction.LOGIN_SUCCESS, user.getId(), AuditService.TARGET_USER, user.getId(), Map.of());
        return result;
    }

    /**
     * Rotates a refresh token: the old one is revoked and points at its replacement in the same family.
     * Presenting an already-rotated token again means it was copied: the whole family is revoked.
     */
    @Transactional(noRollbackFor = ApiException.class)
    public AuthTokens refresh(String refreshToken) {
        Instant now = clock.instant();
        RefreshToken current = refreshTokens.findByTokenHash(OpaqueTokens.sha256(refreshToken))
                .orElseThrow(AuthService::invalidRefreshToken);
        UUID family = current.getFamilyId();
        if (current.isRevoked()) {
            if (current.wasRotated()) {
                refreshTokens.revokeFamily(family, now);
                audit.record(AuditAction.REFRESH_TOKEN_REUSE, current.getUserId(), AuditService.TARGET_USER,
                        current.getUserId(), Map.of("familyId", family.toString()));
            }
            throw invalidRefreshToken();
        }
        if (current.isExpired(now)) {
            throw invalidRefreshToken();
        }
        Optional<User> user = users.findWithRolesById(current.getUserId()).filter(User::isActive);
        if (user.isEmpty()) {
            refreshTokens.revokeFamily(family, now);
            throw invalidRefreshToken();
        }
        Issued issued = issue(user.get(), family, now);
        current.revoke(now, issued.refreshTokenId());
        return issued.tokens();
    }

    /** Revokes the token. Unknown or already revoked tokens are ignored, so logout always succeeds. */
    @Transactional
    public void logout(String refreshToken) {
        refreshTokens.findByTokenHash(OpaqueTokens.sha256(refreshToken))
                .filter(token -> !token.isRevoked())
                .ifPresent(token -> token.revoke(clock.instant(), null));
    }

    private void recordWrongPassword(User user, String email, Instant now) {
        boolean locked = user.recordFailedLogin(now, props.maxFailedLogins(), props.lockDuration());
        int failedCount = locked ? props.maxFailedLogins() : user.getFailedLoginCount();
        audit.record(AuditAction.LOGIN_FAILURE, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", email, "reason", "BAD_PASSWORD", "failedCount", failedCount));
        if (locked) {
            audit.record(AuditAction.ACCOUNT_LOCKED, null, AuditService.TARGET_USER, user.getId(),
                    Map.of("email", email, "lockedUntil", user.getLockedUntil().toString()));
        }
    }

    private Issued issue(User user, UUID family, Instant now) {
        String value = OpaqueTokens.newValue();
        RefreshToken stored = refreshTokens.save(
                new RefreshToken(user.getId(), OpaqueTokens.sha256(value), family, now.plus(props.refreshTokenTtl())));
        AccessToken access = tokens.issue(user, family);
        return new Issued(new AuthTokens(access, value, stored.getExpiresAt(), mapper.toResponse(user)),
                stored.getId());
    }

    /** Whole seconds until the lock ends, rounded up, at least 1. */
    private static long retryAfterSeconds(Instant lockedUntil, Instant now) {
        long millis = Duration.between(now, lockedUntil).toMillis();
        return Math.max(1, (millis + 999) / 1000);
    }

    private static ApiException invalidCredentials() {
        return new UnauthorizedException(INVALID_CREDENTIALS, "Invalid email or password");
    }

    private static ApiException invalidRefreshToken() {
        return new UnauthorizedException(INVALID_REFRESH_TOKEN, "Refresh token is invalid or expired");
    }

    private static ApiException emailExists() {
        return new ConflictException(EMAIL_EXISTS, "An account with this email already exists");
    }

    private record Issued(AuthTokens tokens, UUID refreshTokenId) {
    }
}
