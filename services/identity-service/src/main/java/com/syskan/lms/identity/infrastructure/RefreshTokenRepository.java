package com.syskan.lms.identity.infrastructure;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.domain.RefreshToken;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/**
 * Refresh tokens, looked up by the SHA-256 hash of their value. Bulk revocations bump the row version.
 * They flush pending changes first but do not clear the persistence context, so entities the caller
 * already loaded (the user being changed) stay attached.
 */
public interface RefreshTokenRepository extends JpaRepository<RefreshToken, UUID> {

    Optional<RefreshToken> findByTokenHash(String tokenHash);

    /** Revokes every still-valid token in a family (reuse detected, or the user became inactive). */
    @Modifying(flushAutomatically = true)
    @Query("""
            update RefreshToken t set t.revokedAt = :now, t.updatedAt = :now, t.version = t.version + 1
            where t.familyId = :familyId and t.revokedAt is null
            """)
    int revokeFamily(@Param("familyId") UUID familyId, @Param("now") Instant now);

    /** Revokes every still-valid token of a user (role or status change). */
    @Modifying(flushAutomatically = true)
    @Query("""
            update RefreshToken t set t.revokedAt = :now, t.updatedAt = :now, t.version = t.version + 1
            where t.userId = :userId and t.revokedAt is null
            """)
    int revokeAllForUser(@Param("userId") UUID userId, @Param("now") Instant now);

    /** Revokes a user's still-valid tokens except those of one family, the session that asked (password change). */
    @Modifying(flushAutomatically = true)
    @Query("""
            update RefreshToken t set t.revokedAt = :now, t.updatedAt = :now, t.version = t.version + 1
            where t.userId = :userId and t.revokedAt is null and t.familyId <> :keepFamilyId
            """)
    int revokeAllForUserExceptFamily(@Param("userId") UUID userId, @Param("keepFamilyId") UUID keepFamilyId,
            @Param("now") Instant now);
}
