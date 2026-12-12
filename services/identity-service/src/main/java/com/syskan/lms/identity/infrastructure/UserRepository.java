package com.syskan.lms.identity.infrastructure;

import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** Users with their roles. Paged admin search: {@code findAll(UserSpecifications.search(...), pageable)}. */
public interface UserRepository extends JpaRepository<User, UUID>, JpaSpecificationExecutor<User> {

    /** {@code email} must already be normalized ({@link User#normalizeEmail}). */
    @EntityGraph(attributePaths = "roles")
    Optional<User> findByEmail(String email);

    boolean existsByEmail(String email);

    @EntityGraph(attributePaths = "roles")
    Optional<User> findWithRolesById(UUID id);

    /** Active users that have {@code role}: protects the last active admin. */
    @Query("""
            select count(distinct u) from User u join u.roles r
            where r.name = :role and u.status = com.syskan.lms.identity.domain.UserStatus.ACTIVE
            """)
    long countActiveUsersWithRole(@Param("role") RoleName role);
}
