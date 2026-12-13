package com.syskan.lms.course.infrastructure;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
@ConditionalOnProperty(name = "lms.course.kafka.enabled", havingValue = "true", matchIfMissing = true)
public class CourseOutboxRelay {
    private final JdbcTemplate jdbc;
    private final KafkaTemplate<String, String> kafka;

    public CourseOutboxRelay(JdbcTemplate jdbc, KafkaTemplate<String, String> kafka) {
        this.jdbc = jdbc;
        this.kafka = kafka;
    }

    @Scheduled(fixedDelayString = "${lms.course.kafka.relay-delay:1000}")
    @Transactional(rollbackFor = Exception.class)
    public void publishNext() throws ExecutionException, InterruptedException, TimeoutException {
        if (Boolean.FALSE.equals(jdbc.queryForObject(
                "SELECT pg_try_advisory_xact_lock(301, 1)", Boolean.class))) {
            return;
        }
        List<PendingEvent> events = jdbc.query("""
                SELECT id, event_key, payload::text FROM outbox
                WHERE published_at IS NULL ORDER BY occurred_at, id LIMIT 100
                """, (row, index) -> new PendingEvent(row.getObject("id", UUID.class),
                        row.getString("event_key"), row.getString("payload")));
        for (PendingEvent event : events) {
            kafka.send("lms.course.events", event.key(), event.value()).get(10, TimeUnit.SECONDS);
            jdbc.update("UPDATE outbox SET published_at = now() WHERE id = ?", event.id());
        }
    }

    private record PendingEvent(UUID id, String key, String value) {}
}
