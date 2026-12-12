package com.syskan.lms.identity.application;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.api.dto.ChangePasswordRequest;
import com.syskan.lms.identity.api.dto.UpdateProfileRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.common.BadRequestException;
import com.syskan.lms.identity.common.ErrorResponse;
import com.syskan.lms.identity.common.NotFoundException;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.infrastructure.RefreshTokenRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** The caller's own account: read, rename, change password. */
@Service
public class UserService {

    public static final String INVALID_CURRENT_PASSWORD = "INVALID_CURRENT_PASSWORD";

    private final UserRepository users;
    private final RefreshTokenRepository refreshTokens;
    private final PasswordEncoder passwordEncoder;
    private final AuditService audit;
    private final UserMapper mapper;
    private final Clock clock;

    public UserService(UserRepository users, RefreshTokenRepository refreshTokens, PasswordEncoder passwordEncoder,
            AuditService audit, UserMapper mapper, Clock clock) {
        this.users = users;
        this.refreshTokens = refreshTokens;
        this.passwordEncoder = passwordEncoder;
        this.audit = audit;
        this.mapper = mapper;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public UserResponse me(UUID userId) {
        return mapper.toResponse(load(userId));
    }

    @Transactional
    public UserResponse updateProfile(UUID userId, UpdateProfileRequest request) {
        User user = load(userId);
        user.rename(request.firstName(), request.lastName());
        return mapper.toResponse(users.saveAndFlush(user));
    }

    /**
     * Changes the caller's password and signs out their other sessions: every refresh token except
     * those of {@code sessionId} (the session that asked) is revoked. A wrong current password is a
     * 400, not a 401, because a frontend treats every 401 as "session expired".
     */
    @Transactional
    public void changePassword(UUID userId, Optional<UUID> sessionId, ChangePasswordRequest request) {
        User user = load(userId);
        if (!passwordEncoder.matches(request.currentPassword(), user.passwordHash())) {
            String message = "Current password is incorrect";
            throw new BadRequestException(INVALID_CURRENT_PASSWORD, message,
                    List.of(new ErrorResponse.FieldError("currentPassword", message)));
        }
        if (request.newPassword().equals(request.currentPassword())) {
            throw PasswordRules.fieldError("newPassword", "New password must be different from the current one");
        }
        PasswordRules.requireBcryptLength(request.newPassword(), "newPassword");
        user.changePasswordHash(passwordEncoder.encode(request.newPassword()));
        int revoked = sessionId
                .map(keep -> refreshTokens.revokeAllForUserExceptFamily(userId, keep, clock.instant()))
                .orElseGet(() -> refreshTokens.revokeAllForUser(userId, clock.instant()));
        audit.record(AuditAction.PASSWORD_CHANGED, userId, AuditService.TARGET_USER, userId,
                Map.of("revokedSessions", revoked));
    }

    private User load(UUID userId) {
        return users.findWithRolesById(userId).orElseThrow(() -> new NotFoundException("User not found"));
    }
}
