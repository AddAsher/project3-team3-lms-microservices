package com.syskan.lms.identity.security;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.UUID;

import com.syskan.lms.identity.common.UnauthorizedException;
import org.junit.jupiter.api.Test;
import org.springframework.security.oauth2.jwt.Jwt;

class CurrentUserTest {

    private static Jwt.Builder jwt() {
        return Jwt.withTokenValue("t").header("alg", "none").issuedAt(Instant.now());
    }

    @Test
    void readsTheUserAndSessionIds() {
        UUID user = UUID.randomUUID();
        UUID session = UUID.randomUUID();
        Jwt token = jwt().subject(user.toString()).claim("sid", session.toString()).build();

        assertThat(CurrentUser.id(token)).isEqualTo(user);
        assertThat(CurrentUser.sessionId(token)).contains(session);
    }

    @Test
    void aSubjectThatIsNotAUuidIsUnauthorized() {
        assertThatThrownBy(() -> CurrentUser.id(jwt().subject("user").build()))
                .isInstanceOf(UnauthorizedException.class);
        assertThatThrownBy(() -> CurrentUser.id(jwt().claim("x", "y").build()))
                .isInstanceOf(UnauthorizedException.class);
    }

    @Test
    void aMissingOrBadSessionIsEmpty() {
        assertThat(CurrentUser.sessionId(jwt().subject("u").build())).isEmpty();
        assertThat(CurrentUser.sessionId(jwt().claim("sid", "nope").build())).isEmpty();
    }
}
