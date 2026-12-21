package com.syskan.lms.content.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.ContentIntegrationTest;
import com.syskan.lms.content.application.CourseAccess;
import com.syskan.lms.content.application.EnrolmentSyncService;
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
 * The enrolment-events consumer against the real database. The listener is called directly (no
 * broker); ContentKafkaIntegrationTest covers the Kafka wiring.
 */
class EnrolmentEventListenerTest extends ContentIntegrationTest {

    static final Instant T1 = Instant.parse("2026-12-10T10:00:00Z");
    static final Instant T2 = Instant.parse("2026-12-11T10:00:00Z");
    static final Instant T3 = Instant.parse("2026-12-12T10:00:00Z");

    @Autowired
    EnrolmentSyncService sync;

    @Autowired
    JsonMapper json;

    EnrolmentEventListener listener;
    final UUID learner = UUID.randomUUID();
    final UUID enrolment = UUID.randomUUID();
    UUID course;
    UUID lesson;

    @BeforeEach
    void setUp() {
        listener = new EnrolmentEventListener(sync, json);
        course = givenCourse("PUBLISHED", UUID.randomUUID());
        lesson = givenLesson(givenModule(course, 1), 1, true);
    }

    String event(UUID eventId, String type, Instant at) {
        return event(eventId, type, at, enrolment, learner, course);
    }

    static String event(UUID eventId, String type, Instant at, UUID enrolmentId, UUID learnerId, UUID courseId) {
        return """
                {"eventId":"%s","eventType":"%s","schemaVersion":1,"occurredAt":"%s","traceId":null,
                 "payload":{"enrolmentId":"%s","learnerId":"%s","courseId":"%s"}}"""
                .formatted(eventId, type, at, enrolmentId, learnerId, courseId);
    }

    void deliver(String value) {
        deliver(learner.toString(), value);
    }

    void deliver(String key, String value) {
        listener.handle(new ConsumerRecord<>(EnrolmentEventListener.TOPIC, 0, 0, key, value));
    }

    SyncResult apply(String value) {
        return sync.apply(listener.parse(learner.toString(), value).orElseThrow());
    }

    Map<String, Object> enrolmentRow() {
        return jdbc.queryForMap("""
                SELECT status, enrolment_id, synced_at FROM course_enrolment
                 WHERE course_id = ? AND learner_id = ?""", course, learner);
    }

    int count(String table) {
        return jdbc.queryForObject("SELECT count(*) FROM " + table, Integer.class);
    }

    void expectLearnerCanStudy() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", course).with(as(learner, "LEARNER")))
                .andExpect(status().isOk());
        mockMvc.perform(put("/api/v1/lessons/{id}/progress", lesson).with(as(learner, "LEARNER"))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"status\":\"COMPLETED\"}"))
                .andExpect(status().isOk());
    }

    void expectLearnerIsTurnedAway() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/modules", course).with(as(learner, "LEARNER")))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value(CourseAccess.ENROLMENT_CODE));
    }

    @Test
    void aConfirmedEnrolmentLetsTheLearnerStudyTheCourse() throws Exception {
        expectLearnerIsTurnedAway();

        deliver(event(UUID.randomUUID(), "EnrolmentConfirmed", T1));

        assertThat(enrolmentRow()).containsEntry("status", "CONFIRMED").containsEntry("enrolment_id", enrolment);
        expectLearnerCanStudy();
    }

    @Test
    void aRequestedOrRejectedEnrolmentGivesNoAccess() throws Exception {
        deliver(event(UUID.randomUUID(), "EnrolmentRequested", T1));
        assertThat(enrolmentRow()).containsEntry("status", "PENDING");
        expectLearnerIsTurnedAway();

        deliver(event(UUID.randomUUID(), "EnrolmentRejected", T2));
        assertThat(enrolmentRow()).containsEntry("status", "REJECTED");
        expectLearnerIsTurnedAway();
    }

    @Test
    void aCompletedEnrolmentKeepsAccess() throws Exception {
        deliver(event(UUID.randomUUID(), "EnrolmentConfirmed", T1));
        deliver(event(UUID.randomUUID(), "EnrolmentCompleted", T2));

        assertThat(enrolmentRow()).containsEntry("status", "COMPLETED");
        expectLearnerCanStudy();
    }

    @Test
    void aWithdrawnEnrolmentRevokesCourseAndProgressAccess() throws Exception {
        deliver(event(UUID.randomUUID(), "EnrolmentConfirmed", T1));
        deliver(event(UUID.randomUUID(), "EnrolmentWithdrawn", T2));

        assertThat(enrolmentRow()).containsEntry("status", "WITHDRAWN");
        expectLearnerIsTurnedAway();
        mockMvc.perform(get("/api/v1/content/my-courses").with(as(learner, "LEARNER")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void aRedeliveredEventChangesNothing() {
        String confirmed = event(UUID.randomUUID(), "EnrolmentConfirmed", T1);
        assertThat(apply(confirmed)).isEqualTo(SyncResult.APPLIED);

        assertThat(apply(confirmed)).isEqualTo(SyncResult.DUPLICATE);
        assertThat(count("course_enrolment")).isEqualTo(1);
        assertThat(count("processed_events")).isEqualTo(1);
    }

    @Test
    void anOlderEventDoesNotUndoANewerOne() {
        deliver(event(UUID.randomUUID(), "EnrolmentCompleted", T3));

        assertThat(apply(event(UUID.randomUUID(), "EnrolmentConfirmed", T2))).isEqualTo(SyncResult.STALE);
        assertThat(apply(event(UUID.randomUUID(), "EnrolmentRequested", T1))).isEqualTo(SyncResult.STALE);
        assertThat(enrolmentRow()).containsEntry("status", "COMPLETED");
        assertThat(count("processed_events")).isEqualTo(3);
    }

    @Test
    void anEventReplacesARowWrittenBeforeTheConsumerExisted() {
        givenEnrolment(course, learner, "PENDING");

        assertThat(apply(event(UUID.randomUUID(), "EnrolmentConfirmed", T1))).isEqualTo(SyncResult.APPLIED);
        assertThat(enrolmentRow()).containsEntry("status", "CONFIRMED").containsEntry("enrolment_id", enrolment);
    }

    @Test
    void enrolmentsInOtherCoursesAreKeptApart() throws Exception {
        UUID otherCourse = givenCourse("PUBLISHED", UUID.randomUUID());
        deliver(event(UUID.randomUUID(), "EnrolmentConfirmed", T1, UUID.randomUUID(), learner, otherCourse));

        assertThat(count("course_enrolment")).isEqualTo(1);
        expectLearnerIsTurnedAway();
    }

    @Test
    void otherEventTypesAreIgnored() {
        deliver(event(UUID.randomUUID(), "EnrolmentCancelled", T1));
        assertThat(count("course_enrolment")).isZero();
        assertThat(count("processed_events")).isZero();
    }

    @Test
    void malformedEventsAreRejectedAndChangeNothing() {
        String good = event(UUID.randomUUID(), "EnrolmentConfirmed", T1);
        String[] bad = {
            "{broken",
            "[1,2]",
            "",
            "{\"schemaVersion\":1}",
            good.replace("\"schemaVersion\":1", "\"schemaVersion\":2"),
            good.replace("\"schemaVersion\":1,", ""),
            good.replaceAll("\"payload\":\\{[^}]*}", "\"payload\":null"),
            good.replace("\"enrolmentId\":\"" + enrolment + "\"", "\"enrolmentId\":\"not-a-uuid\""),
            good.replace("\"courseId\":\"" + course + "\"", "\"courseId\":42"),
            good.replace(",\"courseId\":\"" + course + "\"", ""),
            good.replace("\"learnerId\":\"" + learner + "\"", "\"learnerId\":null"),
            good.replace(T1.toString(), "yesterday"),
            good.replaceAll("\"eventId\":\"[^\"]*\"", "\"eventId\":\"x\""),
        };
        for (String value : bad) {
            assertThatThrownBy(() -> deliver(value)).as(value).isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> deliver(UUID.randomUUID().toString(), good))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("is not the learnerId");
        assertThatThrownBy(() -> deliver(null, good)).isInstanceOf(IllegalArgumentException.class);

        assertThat(count("course_enrolment")).isZero();
        assertThat(count("processed_events")).isZero();
    }
}
