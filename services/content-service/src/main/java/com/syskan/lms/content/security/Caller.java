package com.syskan.lms.content.security;

import com.syskan.lms.content.common.UnauthorizedException;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;

/**
 * The authenticated user making the request: the JWT {@code sub} as a user id, and their roles
 * (from {@code ROLE_*} authorities, without the prefix).
 */
public record Caller(UUID userId, Set<String> roles) {

    public static final String ADMIN = "ADMIN";
    public static final String TRAINER = "TRAINER";
    public static final String LEARNER = "LEARNER";

    public static Caller from(Authentication authentication) {
        UUID id;
        try {
            id = UUID.fromString(authentication.getName());
        } catch (IllegalArgumentException e) {
            throw new UnauthorizedException("UNAUTHORIZED", "Token subject is not a user id");
        }
        Set<String> roles = authentication.getAuthorities().stream()
                .map(GrantedAuthority::getAuthority)
                .filter(a -> a.startsWith("ROLE_"))
                .map(a -> a.substring("ROLE_".length()))
                .collect(Collectors.toUnmodifiableSet());
        return new Caller(id, roles);
    }

    public boolean isAdmin() {
        return roles.contains(ADMIN);
    }

    public boolean isTrainer() {
        return roles.contains(TRAINER);
    }

    public boolean isLearner() {
        return roles.contains(LEARNER);
    }
}
