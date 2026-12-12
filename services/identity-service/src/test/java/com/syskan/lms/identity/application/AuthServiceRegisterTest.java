package com.syskan.lms.identity.application;

import static com.syskan.lms.identity.application.AuthServiceLoginTest.assertError;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.util.Optional;

import com.syskan.lms.identity.api.dto.RegisterRequest;
import com.syskan.lms.identity.api.dto.UserResponse;
import com.syskan.lms.identity.common.ApiException;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;

class AuthServiceRegisterTest extends AuthServiceTestSupport {

    private static final RegisterRequest REQUEST = new RegisterRequest("Ada", "Lovelace", "Ada@LMS.test", PASSWORD);

    @Test
    void createsAnActiveLearnerAndWritesTheEvent() {
        when(roles.findByName(RoleName.LEARNER)).thenReturn(Optional.of(LEARNER));

        UserResponse user = service(passwordEncoder).register(REQUEST);

        assertThat(user.email()).isEqualTo("ada@lms.test");
        assertThat(user.roles()).containsExactly(RoleName.LEARNER);
        verify(events).userRegistered(any(User.class));
        assertThat(REQUEST.toString()).doesNotContain(PASSWORD);
    }

    @Test
    void aConcurrentDuplicateCaughtByTheUniqueIndexIsStill409() {
        when(roles.findByName(RoleName.LEARNER)).thenReturn(Optional.of(LEARNER));
        AuthService service = service(passwordEncoder);
        when(users.saveAndFlush(any(User.class))).thenThrow(new DataIntegrityViolationException("users_email_key"));

        assertThatThrownBy(() -> service.register(REQUEST))
                .isInstanceOfSatisfying(ApiException.class, ex -> assertError(ex, HttpStatus.CONFLICT, "EMAIL_EXISTS"));
        verify(events, never()).userRegistered(any());
    }

    @Test
    void aMissingLearnerRoleIsAServerError() {
        when(roles.findByName(RoleName.LEARNER)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service(passwordEncoder).register(REQUEST))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("LEARNER");
    }
}
