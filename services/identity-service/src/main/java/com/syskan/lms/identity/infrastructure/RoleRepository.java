package com.syskan.lms.identity.infrastructure;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import org.springframework.data.jpa.repository.JpaRepository;

/** The three reference roles (created by V2). */
public interface RoleRepository extends JpaRepository<Role, UUID> {

    Optional<Role> findByName(RoleName name);

    List<Role> findByNameIn(Collection<RoleName> names);
}
