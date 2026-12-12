package com.syskan.lms.identity.application;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.syskan.lms.identity.domain.RoleName;
import com.syskan.lms.identity.domain.User;
import com.syskan.lms.identity.domain.UserStatus;
import com.syskan.lms.identity.infrastructure.OutboxWriter;
import org.springframework.stereotype.Component;

/**
 * identity-service's events on {@code lms.identity.events} (HLD §4.7), key {@code userId}. Each is written
 * to the outbox in the caller's transaction; the relay publishes it after commit. Schemas:
 * {@code contracts/events/lms.identity.events/}.
 */
@Component
public class IdentityEvents {

    public static final String TOPIC = "lms.identity.events";
    static final String AGGREGATE_TYPE = "User";
    static final int SCHEMA_VERSION = 1;

    private final OutboxWriter outbox;

    public IdentityEvents(OutboxWriter outbox) {
        this.outbox = outbox;
    }

    public void userRegistered(User user) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("userId", user.getId());
        payload.put("email", user.getEmail());
        payload.put("firstName", user.getFirstName());
        payload.put("lastName", user.getLastName());
        payload.put("roles", names(user.roleNames()));
        append(user.getId(), "UserRegistered", payload);
    }

    public void userStatusChanged(UUID userId, UserStatus oldStatus, UserStatus newStatus, UUID changedBy) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("userId", userId);
        payload.put("oldStatus", oldStatus.name());
        payload.put("newStatus", newStatus.name());
        payload.put("changedBy", changedBy);
        append(userId, "UserStatusChanged", payload);
    }

    /** Not in the HLD event list: added for the gateway (M3) and notifications (ASSUMPTIONS D-16). */
    public void userRolesChanged(UUID userId, Collection<RoleName> oldRoles, Collection<RoleName> newRoles,
            UUID changedBy) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("userId", userId);
        payload.put("oldRoles", names(oldRoles));
        payload.put("newRoles", names(newRoles));
        payload.put("changedBy", changedBy);
        append(userId, "UserRolesChanged", payload);
    }

    private void append(UUID userId, String eventType, Map<String, Object> payload) {
        outbox.append(AGGREGATE_TYPE, userId, eventType, SCHEMA_VERSION, userId.toString(), payload);
    }

    private static List<String> names(Collection<RoleName> roles) {
        return roles.stream().sorted().map(Enum::name).toList();
    }
}
