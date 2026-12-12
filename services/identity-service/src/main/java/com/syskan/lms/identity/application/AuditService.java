package com.syskan.lms.identity.application;

import java.sql.Timestamp;
import java.time.Clock;
import java.time.Instant;
import java.util.Locale;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;

import com.syskan.lms.identity.domain.AuditAction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.slf4j.MDC;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/**
 * Audit trail (NFR-017): one {@code audit_log} row plus one line on the dedicated {@value #LOGGER_NAME}
 * logger (HLD §4.11) per action. Runs inside the caller's transaction, so the row exists only if the
 * change it describes was committed (failed logins commit on purpose: see {@code AuthService}).
 *
 * <p>Details hold ids, emails, role and status names and reasons only: never passwords, hashes or
 * tokens. A details key that looks like one of those is refused, so a mistake fails a test instead
 * of leaking a secret into the log.
 */
@Service
public class AuditService {

    public static final String LOGGER_NAME = "AUDIT";
    public static final String TARGET_USER = "USER";

    private static final Logger AUDIT = LoggerFactory.getLogger(LOGGER_NAME);
    private static final String[] SECRET_KEY_PARTS = {"password", "hash", "token", "secret"};

    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final Clock clock;

    public AuditService(JdbcTemplate jdbc, JsonMapper json, Clock clock) {
        this.jdbc = jdbc;
        this.json = json;
        this.clock = clock;
    }

    /**
     * @param actorId    who did it; null for an anonymous caller (a failed login with an unknown email)
     * @param targetType what it was done to, e.g. {@value #TARGET_USER}
     * @param targetId   the target's id; null when there is none
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void record(AuditAction action, UUID actorId, String targetType, UUID targetId, Map<String, ?> details) {
        Map<String, Object> sorted = new TreeMap<>();
        details.forEach((key, value) -> {
            requireNotSecret(key);
            sorted.put(key, value);
        });
        String detailsJson = json.writeValueAsString(sorted);
        String traceId = MDC.get("traceId");
        Timestamp now = Timestamp.from(Instant.now(clock));
        jdbc.update("""
                INSERT INTO audit_log (id, actor_id, action, target_type, target_id, details, trace_id,
                                       created_at, updated_at, created_by)
                VALUES (?, ?, ?, ?, ?, ?::jsonb, ?, ?, ?, ?)""",
                UUID.randomUUID(), actorId, action.name(), targetType, targetId, detailsJson, traceId,
                now, now, actorId);
        AUDIT.info("action={} actor={} target={}:{} details={} traceId={}", action, orDash(actorId), targetType,
                orDash(targetId), detailsJson, traceId == null ? "-" : traceId);
    }

    private static void requireNotSecret(String key) {
        String lower = key.toLowerCase(Locale.ROOT);
        for (String part : SECRET_KEY_PARTS) {
            if (lower.contains(part)) {
                throw new IllegalArgumentException("Audit details must not contain secrets: " + key);
            }
        }
    }

    private static Object orDash(UUID id) {
        return id == null ? "-" : id;
    }
}
