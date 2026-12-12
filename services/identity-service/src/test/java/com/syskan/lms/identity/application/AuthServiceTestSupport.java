package com.syskan.lms.identity.application;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import com.syskan.lms.identity.config.AuthProperties;
import com.syskan.lms.identity.domain.RefreshToken;
import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.infrastructure.RefreshTokenRepository;
import com.syskan.lms.identity.infrastructure.RoleRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import com.syskan.lms.identity.security.AccessToken;
import com.syskan.lms.identity.security.TokenService;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

/** Mocks and fixtures shared by the {@code AuthService} unit tests. Real BCrypt (cost 4, fast) and a fixed clock. */
abstract class AuthServiceTestSupport {

    static final Instant NOW = Instant.parse("2026-12-01T10:00:00Z");
    static final String PASSWORD = "Password123!";
    static final Role LEARNER = new Role(UUID.fromString("00000000-0000-4000-9000-000000000003"), RoleName.LEARNER);
    static final Role ADMIN = new Role(UUID.fromString("00000000-0000-4000-9000-000000000001"), RoleName.ADMIN);
    static final AuthProperties PROPS = new AuthProperties(5, Duration.ofMinutes(15), Duration.ofDays(7));

    final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder(4);
    final UserRepository users = mock(UserRepository.class);
    final RoleRepository roles = mock(RoleRepository.class);
    final RefreshTokenRepository refreshTokens = mock(RefreshTokenRepository.class);
    final TokenService tokens = mock(TokenService.class);
    final AuditService audit = mock(AuditService.class);
    final IdentityEvents events = mock(IdentityEvents.class);
    final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);

    AuthService service(PasswordEncoder encoder) {
        lenient().when(refreshTokens.save(any(RefreshToken.class))).thenAnswer(inv -> inv.getArgument(0));
        lenient().when(users.save(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        lenient().when(users.saveAndFlush(any(User.class))).thenAnswer(inv -> inv.getArgument(0));
        lenient().when(tokens.issue(any(User.class), any(UUID.class)))
                .thenAnswer(inv -> new AccessToken("access-" + inv.getArgument(1), NOW.plus(Duration.ofMinutes(15))));
        return new AuthService(users, roles, refreshTokens, encoder, tokens, audit, events, new UserMapper(), clock,
                PROPS);
    }

    User activeUser(String email) {
        return new User(email, passwordEncoder.encode(PASSWORD), "Ada", "Lovelace", LEARNER, null);
    }
}
