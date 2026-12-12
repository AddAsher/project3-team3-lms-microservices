package com.syskan.lms.identity.domain;

import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.JoinTable;
import jakarta.persistence.ManyToMany;
import jakarta.persistence.PrePersist;
import jakarta.persistence.PreUpdate;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

import org.hibernate.annotations.BatchSize;

/**
 * A platform user ({@code users} table). Emails are stored trimmed and lower-case, names trimmed.
 * Holds the login lockout rule (5 failures lock the account for 15 minutes) and the role set.
 * Never returned by the API: {@code UserMapper} turns it into a {@code UserResponse} without the hash
 * or the lockout fields.
 */
@Entity
@Table(name = "users")
public class User {

    @Id
    private UUID id;

    @Column(nullable = false, unique = true, length = 254)
    private String email;

    @Column(name = "password_hash", nullable = false, length = 100)
    private String passwordHash;

    @Column(name = "first_name", nullable = false, length = 50)
    private String firstName;

    @Column(name = "last_name", nullable = false, length = 50)
    private String lastName;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private UserStatus status;

    @Column(name = "failed_login_count", nullable = false)
    private int failedLoginCount;

    @Column(name = "locked_until")
    private Instant lockedUntil;

    @Column(name = "last_login_at")
    private Instant lastLoginAt;

    @BatchSize(size = 100)
    @ManyToMany
    @JoinTable(name = "user_roles",
            joinColumns = @JoinColumn(name = "user_id"),
            inverseJoinColumns = @JoinColumn(name = "role_id"))
    private Set<Role> roles = new HashSet<>();

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "created_by", updatable = false)
    private UUID createdBy;

    @Version
    private Long version;

    protected User() {
    }

    /** A new ACTIVE user with a fresh UUID. {@code createdBy} is null for self-registration. */
    public User(String email, String passwordHash, String firstName, String lastName, Role role, UUID createdBy) {
        this.id = UUID.randomUUID();
        this.email = normalizeEmail(email);
        this.passwordHash = passwordHash;
        this.status = UserStatus.ACTIVE;
        this.createdBy = createdBy;
        this.roles.add(role);
        rename(firstName, lastName);
    }

    /** Trims and lower-cases an email: the one form used for storage and lookups. */
    public static String normalizeEmail(String email) {
        return email == null ? null : email.trim().toLowerCase(Locale.ROOT);
    }

    @PrePersist
    void onCreate() {
        createdAt = Instant.now();
        updatedAt = createdAt;
    }

    @PreUpdate
    void onUpdate() {
        updatedAt = Instant.now();
    }

    public void rename(String firstName, String lastName) {
        this.firstName = firstName == null ? null : firstName.trim();
        this.lastName = lastName == null ? null : lastName.trim();
    }

    public boolean isActive() {
        return status == UserStatus.ACTIVE;
    }

    /** Locked while {@code lockedUntil} is in the future. */
    public boolean isLocked(Instant now) {
        return lockedUntil != null && lockedUntil.isAfter(now);
    }

    /**
     * Counts a wrong password. At {@code maxFailedLogins} the account is locked until
     * {@code now + lockDuration} and the count starts again from zero.
     *
     * @return true if this failure locked the account
     */
    public boolean recordFailedLogin(Instant now, int maxFailedLogins, Duration lockDuration) {
        failedLoginCount++;
        if (failedLoginCount < maxFailedLogins) {
            return false;
        }
        failedLoginCount = 0;
        lockedUntil = now.plus(lockDuration);
        return true;
    }

    /** Clears the failure count and any expired lock, and records the login time. */
    public void recordSuccessfulLogin(Instant now) {
        failedLoginCount = 0;
        lockedUntil = null;
        lastLoginAt = now;
    }

    public void changePasswordHash(String passwordHash) {
        this.passwordHash = passwordHash;
    }

    /** Replaces the whole role set (an admin action). Callers check it is not empty. */
    public void replaceRoles(Collection<Role> newRoles) {
        roles.clear();
        roles.addAll(newRoles);
        // Touch the row so its version goes up even if only the join table changed.
        updatedAt = Instant.now();
    }

    /** Changes the status. Activating an account also clears any login lockout. */
    public void changeStatus(UserStatus newStatus) {
        status = newStatus;
        if (newStatus == UserStatus.ACTIVE) {
            failedLoginCount = 0;
            lockedUntil = null;
        }
    }

    /** The role names, in enum order (ADMIN, TRAINER, LEARNER). */
    public Set<RoleName> roleNames() {
        Set<RoleName> names = EnumSet.noneOf(RoleName.class);
        roles.forEach(role -> names.add(role.getName()));
        return names;
    }

    public boolean hasRole(RoleName role) {
        return roleNames().contains(role);
    }

    public UUID getId() {
        return id;
    }

    public String getEmail() {
        return email;
    }

    /** The BCrypt hash, only for password checks inside identity-service. */
    public String passwordHash() {
        return passwordHash;
    }

    public String getFirstName() {
        return firstName;
    }

    public String getLastName() {
        return lastName;
    }

    public UserStatus getStatus() {
        return status;
    }

    public int getFailedLoginCount() {
        return failedLoginCount;
    }

    public Instant getLockedUntil() {
        return lockedUntil;
    }

    public Instant getLastLoginAt() {
        return lastLoginAt;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public UUID getCreatedBy() {
        return createdBy;
    }

    public Long getVersion() {
        return version;
    }
}
