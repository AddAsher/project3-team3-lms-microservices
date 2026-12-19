package com.syskan.lms.identity.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import com.syskan.lms.identity.application.BootstrapAdminService.Outcome;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.jdbc.core.JdbcTemplate;

/** The bootstrap admin of prod-like (ME7, P3-ENV-002): one ADMIN from secrets, only when there is none. */
class BootstrapAdminServiceTest extends AuthServiceTestSupport {

    private static final String EMAIL = "Admin@Example.TEST";
    private static final String SECRET_PASSWORD = "Bootstrap-Pass-42";

    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private BootstrapAdminService service;

    @BeforeEach
    void setUp() {
        service(passwordEncoder); // stubs saveAndFlush to return its argument
        when(roles.findByName(RoleName.ADMIN)).thenReturn(Optional.of(ADMIN));
        service = new BootstrapAdminService(users, roles, passwordEncoder, audit, events, jdbc);
    }

    @Test
    void createsOneActiveAdminWhenThereIsNoneAndAuditsItAsTheSystem() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);

        Outcome outcome = service.ensureAdmin(EMAIL, SECRET_PASSWORD, false);

        assertThat(outcome).isEqualTo(Outcome.CREATED);
        ArgumentCaptor<User> saved = ArgumentCaptor.forClass(User.class);
        verify(users).saveAndFlush(saved.capture());
        User admin = saved.getValue();
        assertThat(admin.getEmail()).isEqualTo("admin@example.test");
        assertThat(admin.roleNames()).containsExactly(RoleName.ADMIN);
        assertThat(admin.isActive()).isTrue();
        assertThat(passwordEncoder.matches(SECRET_PASSWORD, admin.passwordHash())).isTrue();
        // Serialized with the other replica's attempt (both identity replicas start at once in prod-like).
        verify(jdbc).queryForObject(anyString(), eq(Object.class), any(), any());
        verify(audit).record(AuditAction.USER_REGISTERED, null, AuditService.TARGET_USER, admin.getId(),
                Map.of("email", "admin@example.test", "roles", List.of("ADMIN"), "actor", "system"));
        verify(events).userRegistered(admin);
    }

    @Test
    void skipsWhenAnActiveAdminExists() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(1L);

        Outcome outcome = service.ensureAdmin(EMAIL, SECRET_PASSWORD, true);

        assertThat(outcome).isEqualTo(Outcome.ADMIN_EXISTS);
        verify(users, never()).saveAndFlush(any());
        verify(audit, never()).record(any(), any(), anyString(), any(), anyMap());
    }

    @Test
    void skipsWhenAnAdminExistsEvenWithoutSecrets() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(2L);

        assertThat(service.ensureAdmin(null, "", true)).isEqualTo(Outcome.ADMIN_EXISTS);
    }

    @Test
    void failsFastWhenRequiredAndNoAdminAndNoSecrets() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);

        assertThatThrownBy(() -> service.ensureAdmin("", null, true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("LMS_BOOTSTRAP_ADMIN_EMAIL")
                .hasMessageContaining("LMS_BOOTSTRAP_ADMIN_PASSWORD");
        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, " ", true)).isInstanceOf(IllegalStateException.class);
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void doesNothingWhenNotRequiredAndNotConfigured() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);

        assertThat(service.ensureAdmin(null, null, false)).isEqualTo(Outcome.NOT_CONFIGURED);
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void refusesAnEmailThatAlreadyBelongsToAnotherUser() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);
        when(users.existsByEmail("admin@example.test")).thenReturn(true);

        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, SECRET_PASSWORD, true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("already");
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void refusesAWeakOrTooLongPasswordWithoutPrintingIt() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);

        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, "short1", true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageNotContaining("short1");
        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, "lettersonly", true))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, "a1" + "x".repeat(71), true))
                .isInstanceOf(IllegalStateException.class);
        verify(users, never()).saveAndFlush(any());
    }

    @Test
    void aMissingAdminRoleIsAServerError() {
        when(users.countActiveUsersWithRole(RoleName.ADMIN)).thenReturn(0L);
        when(roles.findByName(RoleName.ADMIN)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.ensureAdmin(EMAIL, SECRET_PASSWORD, true))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("ADMIN");
        verify(events, never()).userRegistered(isNull());
    }
}
