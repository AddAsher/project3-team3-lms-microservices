package com.syskan.lms.course;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.syskan.lms.course.api.dto.CourseRequest;
import com.syskan.lms.course.application.CatalogueService;
import com.syskan.lms.course.application.CourseValidationService;
import com.syskan.lms.course.infrastructure.CourseOutboxRelay;
import com.syskan.lms.course.infrastructure.CourseValidationListener;
import com.syskan.lms.course.support.AbstractIntegrationTest;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

class CourseKafkaIntegrationTest extends AbstractIntegrationTest {
    @Autowired private CourseValidationService validation;
    @Autowired private CatalogueService catalogue;
    @Autowired private JdbcTemplate jdbc;
    @Autowired private JsonMapper json;
    @Autowired private PlatformTransactionManager transactions;

    @Test
    void duplicateCommandsReuseTheOriginalReplyAfterCatalogueChanges() throws Exception {
        UUID trainer = UUID.randomUUID();
        UUID id = catalogue.create(trainer, new CourseRequest("Kafka", "Course", "BEGINNER", null)).getId();
        UUID enrolmentId = UUID.randomUUID();
        String key = enrolmentId.toString();
        String draft = command(UUID.randomUUID(), id, enrolmentId);
        String original = validation.validate(key, draft).value();
        assertThat(json.readTree(original).path("payload").path("reason").asText()).isEqualTo("COURSE_NOT_PUBLISHED");

        catalogue.publish(id, trainer, false);
        assertThat(validation.validate(key, draft).value()).isEqualTo(original);

        String published = command(UUID.randomUUID(), id, enrolmentId);
        KafkaTemplate<String, String> kafka = kafka();
        when(kafka.send(eq("lms.saga.enrolment.replies"), eq(key), anyString()))
                .thenReturn(CompletableFuture.completedFuture(null));
        new CourseValidationListener(validation, kafka)
                .handle(new ConsumerRecord<>("lms.saga.enrolment.commands", 0, 0, key, published));
        String reply = validation.validate(key, published).value();
        assertThat(json.readTree(reply).path("eventType").asText()).isEqualTo("CourseValidated");
        verify(kafka).send("lms.saga.enrolment.replies", key, reply);

        String missing = validation.validate(key, command(UUID.randomUUID(), UUID.randomUUID(), enrolmentId)).value();
        assertThat(json.readTree(missing).path("eventType").asText()).isEqualTo("CourseRejected");
        assertThat(json.readTree(missing).path("payload").path("reason").asText()).isEqualTo("COURSE_NOT_FOUND");
    }

    @Test
    void rejectsMalformedCommandsBeforeWritingAReply() {
        UUID enrolmentId = UUID.randomUUID();
        String key = enrolmentId.toString();
        String valid = command(UUID.randomUUID(), UUID.randomUUID(), enrolmentId);
        assertThatThrownBy(() -> validation.validate(key, valid.replace("ValidateCourse", "Other")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> validation.validate(key, valid.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\"")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> validation.validate(key, valid.replace("\"schemaVersion\":1", "\"schemaVersion\":2")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> validation.validate("different", valid)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> validation.validate(key, "{broken")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void publishesTheOutboxOnlyAfterKafkaAcknowledges() throws Exception {
        // Each catalogue test may have produced events. Drain the actual outbox without deleting its rows.
        KafkaTemplate<String, String> kafka = kafka();
        when(kafka.send(eq("lms.course.events"), anyString(), anyString()))
                .thenReturn(CompletableFuture.completedFuture(null));
        CourseOutboxRelay relay = new CourseOutboxRelay(jdbc, kafka);
        int pending = jdbc.queryForObject("SELECT count(*) FROM outbox WHERE published_at IS NULL", Integer.class);
        for (int index = 0; index <= pending; index++) {
            runRelay(relay);
        }

        UUID trainer = UUID.randomUUID();
        UUID id = catalogue.create(trainer, new CourseRequest("Outbox", "Course", "BEGINNER", null)).getId();
        catalogue.publish(id, trainer, false);
        String key = id.toString();
        String event = jdbc.queryForObject("SELECT payload::text FROM outbox WHERE event_key = ?", String.class, key);
        when(kafka.send("lms.course.events", key, event))
                .thenReturn(CompletableFuture.failedFuture(new IllegalStateException("Broker unavailable")))
                .thenReturn(CompletableFuture.completedFuture(null));
        assertThatThrownBy(() -> runRelay(relay)).hasCauseInstanceOf(ExecutionException.class);
        assertThat(jdbc.queryForObject("SELECT published_at IS NULL FROM outbox WHERE event_key = ?", Boolean.class, key))
                .isTrue();
        runRelay(relay);
        assertThat(jdbc.queryForObject("SELECT published_at IS NOT NULL FROM outbox WHERE event_key = ?", Boolean.class, key))
                .isTrue();
        assertThat(json.readTree(event).path("eventType").asText()).isEqualTo("CoursePublished");
        assertThat(json.readTree(event).path("payload").path("title").asText()).isEqualTo("Outbox");
        catalogue.archive(id, trainer, false);
        String archived = jdbc.queryForObject("""
                SELECT payload::text FROM outbox WHERE event_key = ? AND event_type = 'CourseArchived'
                """, String.class, key);
        assertThat(json.readTree(archived).path("payload").path("title").asText()).isEqualTo("Outbox");
        runRelay(relay);
    }

    private void runRelay(CourseOutboxRelay relay) {
        new TransactionTemplate(transactions).executeWithoutResult(status -> {
            try {
                relay.publishNext();
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(ex);
            } catch (ExecutionException | java.util.concurrent.TimeoutException ex) {
                throw new IllegalStateException(ex);
            }
        });
    }

    @Test
    void capsEachRelayRunAtOneHundredAndPreservesOrder() {
        KafkaTemplate<String, String> kafka = kafka();
        var sentKeys = new java.util.ArrayList<String>();
        when(kafka.send(eq("lms.course.events"), anyString(), anyString())).thenAnswer(call -> {
            sentKeys.add(call.getArgument(1));
            return CompletableFuture.completedFuture(null);
        });
        CourseOutboxRelay relay = new CourseOutboxRelay(jdbc, kafka);
        int pending = jdbc.queryForObject("SELECT count(*) FROM outbox WHERE published_at IS NULL", Integer.class);
        for (int count = 0; count < pending; count += 100) {
            runRelay(relay);
        }
        sentKeys.clear();
        String prefix = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, payload, occurred_at)
                SELECT gen_random_uuid(), 'Course', gen_random_uuid(), 'CoursePublished',
                       ? || n::text, '{}'::jsonb, now() + n * interval '1 millisecond'
                FROM generate_series(1, 101) n
                """, prefix);
        var expected = java.util.stream.IntStream.rangeClosed(1, 101).mapToObj(n -> prefix + n).toList();

        runRelay(relay);
        assertThat(sentKeys).containsExactlyElementsOf(expected.subList(0, 100));
        assertThat(jdbc.queryForList(
                "SELECT event_key FROM outbox WHERE published_at IS NULL AND event_key LIKE ?", String.class, prefix + "%"))
                .containsExactly(prefix + "101");
        runRelay(relay);
        assertThat(sentKeys).containsExactlyElementsOf(expected);
    }

    private static String command(UUID eventId, UUID courseId, UUID enrolmentId) {
        return """
                {"eventId":"%s","eventType":"ValidateCourse","schemaVersion":1,"traceId":"test-trace",
                 "payload":{"courseId":"%s","enrolmentId":"%s"}}
                """.formatted(eventId, courseId, enrolmentId);
    }

    @SuppressWarnings("unchecked")
    private static KafkaTemplate<String, String> kafka() {
        return mock(KafkaTemplate.class);
    }
}
