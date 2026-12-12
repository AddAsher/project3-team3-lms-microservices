package com.syskan.lms.content.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.syskan.lms.content.common.UnauthorizedException;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.TestingAuthenticationToken;

class CallerTest {

    @Test
    void readsUserIdAndStripsRolePrefix() {
        UUID id = UUID.randomUUID();
        var auth = new TestingAuthenticationToken(id.toString(), null, "ROLE_TRAINER", "SCOPE_read");
        Caller caller = Caller.from(auth);
        assertThat(caller.userId()).isEqualTo(id);
        assertThat(caller.roles()).containsExactly("TRAINER");
        assertThat(caller.isTrainer()).isTrue();
        assertThat(caller.isAdmin()).isFalse();
        assertThat(caller.isLearner()).isFalse();
    }

    @Test
    void recognisesEachRole() {
        UUID id = UUID.randomUUID();
        Caller caller = Caller.from(new TestingAuthenticationToken(id.toString(), null,
                List.of(() -> "ROLE_ADMIN", () -> "ROLE_LEARNER")));
        assertThat(caller.isAdmin()).isTrue();
        assertThat(caller.isLearner()).isTrue();
    }

    @Test
    void rejectsSubjectThatIsNotAUuid() {
        assertThatThrownBy(() -> Caller.from(new TestingAuthenticationToken("bob", null)))
                .isInstanceOf(UnauthorizedException.class);
    }
}
