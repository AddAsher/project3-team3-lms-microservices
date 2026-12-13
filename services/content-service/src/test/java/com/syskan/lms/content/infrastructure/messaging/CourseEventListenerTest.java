package com.syskan.lms.content.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.ContentIntegrationTest;
import com.syskan.lms.content.application.CourseSyncService;
import com.syskan.lms.content.application.SyncResult;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import tools.jackson.databind.json.JsonMapper;

/**
 * The course-events consumer against the real database. The listener is called directly (no
 * broker); ContentKafkaIntegrationTest covers the Kafka wiring.
 */
class CourseEventListenerTest extends ContentIntegrationTest {

    static final Instant T1 = Instant.parse("2026-12-10T10:00:00Z");
    static final Instant T2 = Instant.parse("2026-12-11T10:00:00Z");

    @Autowired
    CourseSyncService sync;

    @Autowired
    JsonMapper json;

    CourseEventListener listener;
    final UUID course = UUID.randomUUID();
    final UUID trainer = UUID.randomUUID();

    @BeforeEach
    void listener() {
        listener = new CourseEventListener(sync, json);
    }

    static String event(UUID eventId, String type, Instant at, UUID courseId, UUID trainerId, String status) {
        return """
                {"eventId":"%s","eventType":"%s","schemaVersion":1,"occurredAt":"%s","traceId":null,
                 "payload":{"courseId":"%s","trainerId":"%s","status":"%s"}}"""
                .formatted(eventId, type, at, courseId, trainerId, status);
    }

    void deliver(String value) {
        deliver(course.toString(), value);
    }

    void deliver(String key, String value) {
        listener.handle(new ConsumerRecord<>(CourseEventListener.TOPIC, 0, 0, key, value));
    }

    Map<String, Object> courseRow() {
        return jdbc.queryForMap("SELECT status, trainer_id, synced_at, version FROM course_ref WHERE course_id = ?",
                course);
    }

    int count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Integer.class);
    }

    @Test
    void publishedCourseBecomesKnownAndItsTrainerCanAddContent() throws Exception {
        deliver(event(UUID.randomUUID(), "CoursePublished", T1, course, trainer, "PUBLISHED"));

        assertThat(courseRow()).containsEntry("status", "PUBLISHED").containsEntry("trainer_id", trainer);
        mockMvc.perform(post("/api/v1/courses/{id}/modules", course).with(as(trainer, "TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Basics\"}"))
                .andExpect(status().isCreated());
    }

    @Test
    void archivedCourseBecomesReadOnly() throws Exception {
        deliver(event(UUID.randomUUID(), "CoursePublished", T1, course, trainer, "PUBLISHED"));
        deliver(event(UUID.randomUUID(), "CourseArchived", T2, course, trainer, "ARCHIVED"));

        assertThat(courseRow()).containsEntry("status", "ARCHIVED");
        mockMvc.perform(post("/api/v1/courses/{id}/modules", course).with(as(trainer, "TRAINER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"title\":\"Late\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("COURSE_ARCHIVED"));
    }

    @Test
    void aRedeliveredEventChangesNothing() {
        UUID eventId = UUID.randomUUID();
        String published = event(eventId, "CoursePublished", T1, course, trainer, "PUBLISHED");
        assertThat(sync.apply(listener.parse(course.toString(), published).orElseThrow()))
                .isEqualTo(SyncResult.APPLIED);
        Object version = courseRow().get("version");

        assertThat(sync.apply(listener.parse(course.toString(), published).orElseThrow()))
                .isEqualTo(SyncResult.DUPLICATE);
        assertThat(courseRow().get("version")).isEqualTo(version);
        assertThat(count("processed_events")).isEqualTo(1);
    }

    @Test
    void anOlderEventDoesNotUndoANewerOne() {
        deliver(event(UUID.randomUUID(), "CourseArchived", T2, course, trainer, "ARCHIVED"));
        String late = event(UUID.randomUUID(), "CoursePublished", T1, course, trainer, "PUBLISHED");

        assertThat(sync.apply(listener.parse(course.toString(), late).orElseThrow()))
                .isEqualTo(SyncResult.STALE);
        assertThat(courseRow()).containsEntry("status", "ARCHIVED");
        assertThat(count("processed_events")).isEqualTo(2);
    }

    @Test
    void aNewTrainerReplacesTheOldOne() {
        UUID newTrainer = UUID.randomUUID();
        deliver(event(UUID.randomUUID(), "CoursePublished", T1, course, trainer, "PUBLISHED"));
        deliver(event(UUID.randomUUID(), "CoursePublished", T2, course, newTrainer, "PUBLISHED"));
        assertThat(courseRow()).containsEntry("trainer_id", newTrainer);
    }

    @Test
    void otherEventTypesAreIgnored() {
        deliver(event(UUID.randomUUID(), "CourseRenamed", T1, course, trainer, "PUBLISHED"));
        assertThat(count("course_ref")).isZero();
        assertThat(count("processed_events")).isZero();
    }

    @Test
    void malformedEventsAreRejectedAndChangeNothing() {
        String good = event(UUID.randomUUID(), "CoursePublished", T1, course, trainer, "PUBLISHED");
        String[] bad = {
            "{broken",
            "[1,2]",
            "",
            "{\"schemaVersion\":1}",
            good.replace("\"schemaVersion\":1", "\"schemaVersion\":2"),
            good.replace("\"schemaVersion\":1", "\"schemaVersion\":\"1\""),
            good.replace("\"schemaVersion\":1,", ""),
            good.replaceAll("\"payload\":\\{[^}]*}", "\"payload\":null"),
            good.replaceAll(",\\s*\"payload\":\\{[^}]*}", ""),
            good.replace("\"status\":\"PUBLISHED\"", "\"status\":\"ARCHIVED\""),
            good.replace("\"trainerId\":\"" + trainer + "\"", "\"trainerId\":\"not-a-uuid\""),
            good.replace("\"trainerId\":\"" + trainer + "\"", "\"trainerId\":42"),
            good.replace(T1.toString(), "yesterday"),
        };
        for (String value : bad) {
            assertThatThrownBy(() -> deliver(value)).as(value).isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> deliver(UUID.randomUUID().toString(), good))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("is not the courseId");
        assertThatThrownBy(() -> listener.handle(new ConsumerRecord<>(CourseEventListener.TOPIC, 0, 0,
                course.toString(), null))).isInstanceOf(IllegalArgumentException.class);

        assertThat(count("course_ref")).isZero();
        assertThat(count("processed_events")).isZero();
    }
}
