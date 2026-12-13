package com.syskan.lms.enrolment.infrastructure;

import com.syskan.lms.enrolment.application.EnrolmentService;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class EnrolmentSagaTimeoutJob {
    private final JdbcTemplate jdbc;
    private final EnrolmentService enrolments;
    private final int timeoutSeconds;

    public EnrolmentSagaTimeoutJob(JdbcTemplate jdbc, EnrolmentService enrolments,
            @Value("${lms.enrolment.kafka.timeout-seconds:30}") int timeoutSeconds) {
        this.jdbc = jdbc;
        this.enrolments = enrolments;
        this.timeoutSeconds = timeoutSeconds;
    }

    @Scheduled(fixedDelayString = "${lms.enrolment.saga.timeout-check-delay:5000}")
    @Transactional
    public void rejectTimedOut() {
        var timedOut = jdbc.query("""
                SELECT e.id FROM enrolments e
                JOIN saga_state s ON s.enrolment_id = e.id
                WHERE e.status = 'PENDING'
                  AND s.status IN ('STARTED','VALIDATING')
                  AND e.requested_at < now() - (? * interval '1 second')
                """, (row, index) -> row.getObject("id", UUID.class), timeoutSeconds);
        for (UUID enrolmentId : timedOut) {
            enrolments.rejectTimedOut(enrolmentId);
        }
    }
}
