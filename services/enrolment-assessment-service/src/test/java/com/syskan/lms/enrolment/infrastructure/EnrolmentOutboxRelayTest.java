package com.syskan.lms.enrolment.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.sql.ResultSet;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.kafka.core.KafkaTemplate;

class EnrolmentOutboxRelayTest {
    @Test
    void routesEveryEventTypeAndMarksRowsPublished() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(eq("SELECT pg_try_advisory_xact_lock(401, 1)"), eq(Boolean.class)))
                .thenReturn(true);

        UUID enrolment = UUID.randomUUID();
        UUID assessment = UUID.randomUUID();
        UUID requested = UUID.randomUUID();
        UUID command = UUID.randomUUID();
        UUID graded = UUID.randomUUID();
        UUID confirmed = UUID.randomUUID();

        when(jdbc.query(anyString(), any(RowMapper.class))).thenAnswer(invocation -> {
            RowMapper<?> mapper = invocation.getArgument(1);
            ResultSet row = mock(ResultSet.class);
            when(row.getObject("id", UUID.class)).thenReturn(requested);
            when(row.getString("event_key")).thenReturn(enrolment.toString());
            when(row.getString("event_type")).thenReturn("EnrolmentRequested");
            when(row.getString("envelope")).thenReturn("{\"eventType\":\"EnrolmentRequested\"}");
            Object first = mapper.mapRow(row, 0);

            ResultSet commandRow = mock(ResultSet.class);
            when(commandRow.getObject("id", UUID.class)).thenReturn(command);
            when(commandRow.getString("event_key")).thenReturn(enrolment.toString());
            when(commandRow.getString("event_type")).thenReturn("ValidateCourse");
            when(commandRow.getString("envelope")).thenReturn("{\"eventType\":\"ValidateCourse\"}");
            Object second = mapper.mapRow(commandRow, 1);

            ResultSet gradedRow = mock(ResultSet.class);
            when(gradedRow.getObject("id", UUID.class)).thenReturn(graded);
            when(gradedRow.getString("event_key")).thenReturn(assessment.toString());
            when(gradedRow.getString("event_type")).thenReturn("AssessmentGraded");
            when(gradedRow.getString("envelope")).thenReturn("{\"eventType\":\"AssessmentGraded\"}");
            Object third = mapper.mapRow(gradedRow, 2);

            ResultSet confirmedRow = mock(ResultSet.class);
            when(confirmedRow.getObject("id", UUID.class)).thenReturn(confirmed);
            when(confirmedRow.getString("event_key")).thenReturn(enrolment.toString());
            when(confirmedRow.getString("event_type")).thenReturn("EnrolmentConfirmed");
            when(confirmedRow.getString("envelope")).thenReturn("{\"eventType\":\"EnrolmentConfirmed\"}");
            Object fourth = mapper.mapRow(confirmedRow, 3);
            return List.of(first, second, third, fourth);
        });
        when(jdbc.update(anyString(), any(Object[].class))).thenReturn(1);

        @SuppressWarnings("unchecked")
        KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);
        when(kafka.send(anyString(), anyString(), anyString()))
                .thenReturn(CompletableFuture.completedFuture(null));

        EnrolmentOutboxRelay relay = new EnrolmentOutboxRelay(jdbc, kafka);
        assertThat(relay.publishPending()).isEqualTo(4);
        verify(kafka).send("lms.enrolment.events", enrolment.toString(), "{\"eventType\":\"EnrolmentRequested\"}");
        verify(kafka).send("lms.saga.enrolment.commands", enrolment.toString(), "{\"eventType\":\"ValidateCourse\"}");
        verify(kafka).send("lms.assessment.events", assessment.toString(), "{\"eventType\":\"AssessmentGraded\"}");
        verify(kafka).send("lms.enrolment.events", enrolment.toString(), "{\"eventType\":\"EnrolmentConfirmed\"}");
    }

    @Test
    void returnsWithoutPollingWhenAdvisoryLockIsUnavailable() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject(eq("SELECT pg_try_advisory_xact_lock(401, 1)"), eq(Boolean.class)))
                .thenReturn(false);
        KafkaTemplate<String, String> kafka = mock(KafkaTemplate.class);

        assertThat(new EnrolmentOutboxRelay(jdbc, kafka).publishPending()).isZero();
    }
}
