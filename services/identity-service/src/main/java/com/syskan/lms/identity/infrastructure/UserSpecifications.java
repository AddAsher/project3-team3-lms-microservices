package com.syskan.lms.identity.infrastructure;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.syskan.lms.identity.domain.Role;
import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Predicate;
import org.springframework.data.jpa.domain.Specification;

/** Filters for the admin user list ({@code GET /api/v1/admin/users}). */
public final class UserSpecifications {

    private static final char ESCAPE = '\\';

    private UserSpecifications() {
    }

    /**
     * Every filter is optional. {@code term} matches "first last email" (case-insensitive contains),
     * {@code role} one of the user's roles, {@code status} the account status. Joining one role name
     * gives at most one row per user, so no duplicates.
     */
    public static Specification<User> search(String term, RoleName role, UserStatus status) {
        return (root, query, cb) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (term != null && !term.isBlank()) {
                Expression<String> haystack = cb.lower(cb.concat(cb.concat(cb.concat(cb.concat(
                        root.get("firstName"), " "), root.get("lastName")), " "), root.get("email")));
                predicates.add(cb.like(haystack,
                        "%" + escapeLike(term.trim().toLowerCase(Locale.ROOT)) + "%", ESCAPE));
            }
            if (role != null) {
                Join<User, Role> roles = root.join("roles");
                predicates.add(cb.equal(roles.get("name"), role));
            }
            if (status != null) {
                predicates.add(cb.equal(root.get("status"), status));
            }
            return cb.and(predicates.toArray(Predicate[]::new));
        };
    }

    /** Treats {@code %}, {@code _} and the escape character in a search term as plain text. */
    static String escapeLike(String term) {
        return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
