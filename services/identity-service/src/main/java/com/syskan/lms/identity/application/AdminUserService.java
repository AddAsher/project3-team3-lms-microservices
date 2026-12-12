package com.syskan.lms.identity.application;

import java.time.Clock;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import com.syskan.lms.identity.api.dto.PageResponse;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.common.BadRequestException;
import com.syskan.lms.identity.common.ConflictException;
import com.syskan.lms.identity.common.ErrorResponse;
import com.syskan.lms.identity.common.NotFoundException;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import com.syskan.lms.identity.infrastructure.RefreshTokenRepository;
import com.syskan.lms.identity.infrastructure.RoleRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import com.syskan.lms.identity.infrastructure.UserSpecifications;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * ADMIN user management. A role or status change bumps the user's version, revokes all their refresh
 * tokens (so their next refresh fails and they log in again with the new roles), writes an audit row
 * and an outbox event, all in one transaction. Admins can't change themselves, and the last active
 * admin can't lose ADMIN or be deactivated.
 */
@Service
public class AdminUserService {

    public static final String CANNOT_MODIFY_SELF = "CANNOT_MODIFY_SELF";
    public static final String LAST_ADMIN = "LAST_ADMIN";
    public static final int MAX_PAGE_SIZE = 100;

    private final UserRepository users;
    private final RoleRepository roles;
    private final RefreshTokenRepository refreshTokens;
    private final AuditService audit;
    private final IdentityEvents events;
    private final UserMapper mapper;
    private final Clock clock;

    public AdminUserService(UserRepository users, RoleRepository roles, RefreshTokenRepository refreshTokens,
            AuditService audit, IdentityEvents events, UserMapper mapper, Clock clock) {
        this.users = users;
        this.roles = roles;
        this.refreshTokens = refreshTokens;
        this.audit = audit;
        this.events = events;
        this.mapper = mapper;
        this.clock = clock;
    }

    /** Oldest first (then id, so pages are stable). {@code search} matches email, first or last name. */
    @Transactional(readOnly = true)
    public PageResponse<UserResponse> list(int page, int size, String search, RoleName role, UserStatus status) {
        if (page < 0 || size < 1 || size > MAX_PAGE_SIZE) {
            throw new BadRequestException("Invalid pagination: page >= 0 and size 1-" + MAX_PAGE_SIZE);
        }
        Page<User> result = users.findAll(UserSpecifications.search(search, role, status),
                PageRequest.of(page, size, Sort.by("createdAt", "id")));
        return new PageResponse<>(result.getContent().stream().map(mapper::toResponse).toList(),
                result.getNumber(), result.getSize(), result.getTotalElements(), result.getTotalPages());
    }

    @Transactional(readOnly = true)
    public UserResponse get(UUID id) {
        return mapper.toResponse(load(id));
    }

    /** Replaces the whole role set. The same set again changes nothing. */
    @Transactional
    public UserResponse replaceRoles(UUID adminId, UUID id, Set<RoleName> requested) {
        if (adminId.equals(id)) {
            throw cannotModifySelf("roles", "You cannot change your own roles");
        }
        User user = load(id);
        Set<RoleName> oldRoles = user.roleNames();
        Set<RoleName> newRoles = EnumSet.copyOf(requested);
        if (oldRoles.equals(newRoles)) {
            return mapper.toResponse(user);
        }
        if (user.isActive() && oldRoles.contains(RoleName.ADMIN) && !newRoles.contains(RoleName.ADMIN)) {
            requireAnotherActiveAdmin();
        }
        List<Role> found = roles.findByNameIn(newRoles);
        if (found.size() != newRoles.size()) {
            throw new IllegalStateException("A role is missing from the roles table: check migration V2");
        }
        user.replaceRoles(found);
        users.saveAndFlush(user);
        refreshTokens.revokeAllForUser(id, clock.instant());
        audit.record(AuditAction.ROLES_CHANGED, adminId, AuditService.TARGET_USER, id,
                Map.of("oldRoles", names(oldRoles), "newRoles", names(newRoles)));
        events.userRolesChanged(id, oldRoles, newRoles, adminId);
        return mapper.toResponse(user);
    }

    /** ACTIVE or INACTIVE. Reactivating also clears a login lockout. The same status again changes nothing. */
    @Transactional
    public UserResponse changeStatus(UUID adminId, UUID id, UserStatus newStatus) {
        if (adminId.equals(id)) {
            throw cannotModifySelf("status", "You cannot change your own status");
        }
        User user = load(id);
        UserStatus oldStatus = user.getStatus();
        if (oldStatus == newStatus) {
            return mapper.toResponse(user);
        }
        if (newStatus == UserStatus.INACTIVE && user.hasRole(RoleName.ADMIN)) {
            requireAnotherActiveAdmin();
        }
        user.changeStatus(newStatus);
        users.saveAndFlush(user);
        refreshTokens.revokeAllForUser(id, clock.instant());
        AuditAction action = newStatus == UserStatus.ACTIVE ? AuditAction.USER_ACTIVATED : AuditAction.USER_DEACTIVATED;
        audit.record(action, adminId, AuditService.TARGET_USER, id,
                Map.of("oldStatus", oldStatus.name(), "newStatus", newStatus.name()));
        events.userStatusChanged(id, oldStatus, newStatus, adminId);
        return mapper.toResponse(user);
    }

    private User load(UUID id) {
        return users.findWithRolesById(id).orElseThrow(() -> new NotFoundException("User " + id + " not found"));
    }

    private void requireAnotherActiveAdmin() {
        if (users.countActiveUsersWithRole(RoleName.ADMIN) <= 1) {
            throw new ConflictException(LAST_ADMIN, "The last active admin can't be demoted or deactivated");
        }
    }

    private static BadRequestException cannotModifySelf(String field, String message) {
        return new BadRequestException(CANNOT_MODIFY_SELF, message, List.of(new ErrorResponse.FieldError(field,
                message)));
    }

    private static List<String> names(Set<RoleName> roles) {
        return roles.stream().map(Enum::name).toList();
    }
}
