package com.syskan.lms.enrolment.infrastructure;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class ProcessedEventStore {
    private final JdbcTemplate jdbc;

    public ProcessedEventStore(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public boolean markIfNew(UUID eventId, String eventType) {
        return jdbc.update("""
                INSERT INTO processed_event (event_id, event_type)
                VALUES (?, ?)
                ON CONFLICT (event_id) DO NOTHING
                """, eventId, eventType) == 1;
    }
}
