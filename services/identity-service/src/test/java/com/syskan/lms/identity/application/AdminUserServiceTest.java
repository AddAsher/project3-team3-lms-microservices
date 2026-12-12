package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import com.syskan.lms.identity.common.ApiException;
import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import com.syskan.lms.identity.infrastructure.RefreshTokenRepository;
import com.syskan.lms.identity.infrastructure.RoleRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

/** The last-admin rule and the other branches the HTTP tests can't reach with two seed admins. */
class AdminUserServiceTest {

    private static final Role ADMIN = new Role(UUID.randomUUID(), RoleName.ADMIN);
    private static final Role TRAINER = new Role(UUID.randomUUID(), RoleName.TRAINER);

    private final UserRepository users = mock(UserRepository.class);
    private final RoleRepository roles = mock(RoleRepository.class);
    private final RefreshTokenRepository refreshTokens = mock(RefreshTokenRepository.class);
    private final IdentityEvents events = mock(IdentityEvents.class);
    private final AdminUserService service = new AdminUserService(users, roles, refreshTokens,
            mock(AuditService.class), events, new UserMapper(), Clock.systemUTC());
    private final UUID caller = UUID.randomUUID();
    private final User admin = new User("other.admin@lms.test", "hash", "Other", "Admin", ADMIN, null);

    @Test
    void theLastActiveAdminCantLoseAdmin() {
        when(users.findWithRolesById(admin.getId())).thenReturn(Optional.of(admin));
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(1L);

        assertThatThrownBy(() -> service.replaceRoles(caller, admin.getId(), Set.of(RoleName.TRAINER)))
                .isInstanceOfSatisfying(ApiException.class, ex -> {
                    assertThat(ex.getStatus()).isEqualTo(HttpStatus.CONFLICT);
                    assertThat(ex.getCode()).isEqualTo("LAST_ADMIN");
                });
        assertThatThrownBy(() -> service.changeStatus(caller, admin.getId(), UserStatus.INACTIVE))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertThat(ex.getCode()).isEqualTo("LAST_ADMIN"));
        verify(refreshTokens, never()).revokeAllForUser(any(), any());
        verify(events, never()).userRolesChanged(any(), any(), any(), any());
    }

    @Test
    void anAdminCanBeDemotedWhenAnotherActiveAdminRemains() {
        when(users.findWithRolesById(admin.getId())).thenReturn(Optional.of(admin));
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(2L);
        when(roles.findByNameIn(Set.of(RoleName.TRAINER))).thenReturn(List.of(TRAINER));

        assertThat(service.replaceRoles(caller, admin.getId(), Set.of(RoleName.TRAINER)).roles())
                .containsExactly(RoleName.TRAINER);
        verify(refreshTokens).revokeAllForUser(any(), any());
    }

    @Test
    void anInactiveAdminCanBeDemotedWithoutTheCount() {
        admin.changeStatus(UserStatus.INACTIVE);
        when(users.findWithRolesById(admin.getId())).thenReturn(Optional.of(admin));
        when(roles.findByNameIn(Set.of(RoleName.TRAINER))).thenReturn(List.of(TRAINER));

        service.replaceRoles(caller, admin.getId(), Set.of(RoleName.TRAINER));

        verify(users, never()).countActiveUsersWithRole(any());
    }

    @Test
    void addingRolesToAnAdminNeedsNoCount() {
        when(users.findWithRolesById(admin.getId())).thenReturn(Optional.of(admin));
        when(roles.findByNameIn(Set.of(RoleName.ADMIN, RoleName.TRAINER))).thenReturn(List.of(ADMIN, TRAINER));

        service.replaceRoles(caller, admin.getId(), Set.of(RoleName.ADMIN, RoleName.TRAINER));

        verify(users, never()).countActiveUsersWithRole(any());
    }

    @Test
    void aMissingRoleRowIsAServerError() {
        when(users.findWithRolesById(admin.getId())).thenReturn(Optional.of(admin));
        when(roles.findByNameIn(any())).thenReturn(List.of());

        assertThatThrownBy(() -> service.replaceRoles(caller, admin.getId(), Set.of(RoleName.ADMIN, RoleName.LEARNER)))
                .isInstanceOf(IllegalStateException.class);
    }
}
