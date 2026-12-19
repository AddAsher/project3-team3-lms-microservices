package com.syskan.lms.identity.application;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import com.syskan.lms.identity.api.dto.IdentityValidation;
import com.syskan.lms.identity.domain.AuditAction;
import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.infrastructure.RoleRepository;
import com.syskan.lms.identity.infrastructure.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The bootstrap admin (ME7, P3-ENV-002, ASSUMPTIONS D-22). prod-like loads no demo users, so the first
 * ADMIN comes from two secrets, {@code LMS_BOOTSTRAP_ADMIN_EMAIL} and {@code LMS_BOOTSTRAP_ADMIN_PASSWORD}
 * ({@code lms.bootstrap-admin.*}). It is created at startup <b>only when no active admin exists</b>, so a
 * restart, a second replica or a later password change never touches it again.
 *
 * <p>Both identity replicas start at once in prod-like: a transaction-scoped Postgres advisory lock makes
 * the second one wait, and it then sees the admin the first one created.
 */
@Service
public class BootstrapAdminService {

    /** What {@link #ensureAdmin} did. */
    public enum Outcome { CREATED, ADMIN_EXISTS, NOT_CONFIGURED }

    static final String FIRST_NAME = "Bootstrap";
    static final String LAST_NAME = "Admin";

    private static final Logger log = LoggerFactory.getLogger(BootstrapAdminService.class);
    /** Advisory lock id (class, object); the outbox relay uses (101, 1). */
    private static final int LOCK_CLASS = 101;
    private static final int LOCK_OBJECT = 2;
    private static final int PASSWORD_MIN = 8;
    private static final Pattern PASSWORD_PATTERN = Pattern.compile(IdentityValidation.PASSWORD_PATTERN);

    private final UserRepository users;
    private final RoleRepository roles;
    private final PasswordEncoder passwordEncoder;
    private final AuditService audit;
    private final IdentityEvents events;
    private final JdbcTemplate jdbc;

    public BootstrapAdminService(UserRepository users, RoleRepository roles, PasswordEncoder passwordEncoder,
            AuditService audit, IdentityEvents events, JdbcTemplate jdbc) {
        this.users = users;
        this.roles = roles;
        this.passwordEncoder = passwordEncoder;
        this.audit = audit;
        this.events = events;
        this.jdbc = jdbc;
    }

    /**
     * Creates the bootstrap admin if no active admin exists.
     *
     * @param required true in prod: no admin and no secrets is then a startup failure, not a skip
     * @throws IllegalStateException if it is required but not configured, or the secrets are unusable
     */
    @Transactional
    public Outcome ensureAdmin(String email, String password, boolean required) {
        jdbc.queryForObject("SELECT pg_advisory_xact_lock(?, ?)::text", Object.class, LOCK_CLASS, LOCK_OBJECT);
        if (users.countActiveUsersWithRole(RoleName.ADMIN) > 0) {
            log.info("Bootstrap admin: an active admin exists, nothing to do");
            return Outcome.ADMIN_EXISTS;
        }
        if (isBlank(email) || isBlank(password)) {
            if (required) {
                throw new IllegalStateException("No active admin exists and LMS_BOOTSTRAP_ADMIN_EMAIL / "
                        + "LMS_BOOTSTRAP_ADMIN_PASSWORD are not set. Mount both secrets (.\\scripts\\lms.ps1 up "
                        + "-Env prod-like creates them) or create an admin another way.");
            }
            return Outcome.NOT_CONFIGURED;
        }
        requireUsablePassword(password);
        String normalized = User.normalizeEmail(email);
        if (users.existsByEmail(normalized)) {
            throw new IllegalStateException("No active admin exists, but the bootstrap admin email " + normalized
                    + " already belongs to a user. Activate that user as an ADMIN, or use another email.");
        }
        Role admin = roles.findByName(RoleName.ADMIN)
                .orElseThrow(() -> new IllegalStateException("Role ADMIN is missing: check migration V2"));
        User user = users.saveAndFlush(new User(normalized, passwordEncoder.encode(password), FIRST_NAME, LAST_NAME,
                admin, null));
        // No user did this: actor_id stays empty and the details say "system".
        audit.record(AuditAction.USER_REGISTERED, null, AuditService.TARGET_USER, user.getId(),
                Map.of("email", normalized, "roles", List.of(RoleName.ADMIN.name()), "actor", "system"));
        events.userRegistered(user);
        log.info("Bootstrap admin {} created (id {})", normalized, user.getId());
        return Outcome.CREATED;
    }

    /** The sign-up rules (length, a letter and a number, BCrypt's 72 bytes), without echoing the value. */
    private static void requireUsablePassword(String password) {
        boolean ok = password.length() >= PASSWORD_MIN
                && password.getBytes(StandardCharsets.UTF_8).length <= IdentityValidation.PASSWORD_MAX
                && PASSWORD_PATTERN.matcher(password).matches();
        if (!ok) {
            throw new IllegalStateException("LMS_BOOTSTRAP_ADMIN_PASSWORD does not meet the password rules: 8-72 "
                    + "characters (at most 72 UTF-8 bytes) with at least one letter and one number");
        }
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
