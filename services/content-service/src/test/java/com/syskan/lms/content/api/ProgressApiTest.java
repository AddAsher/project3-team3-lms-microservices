package com.syskan.lms.content.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.content.application.CourseAccess;
import com.syskan.lms.content.common.ForbiddenException;
import com.syskan.lms.content.infrastructure.OutboxWriter;
import com.syskan.lms.content.security.Caller;
import com.syskan.lms.content.ContentIntegrationTest;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.IllegalTransactionStateException;

/** P3-CN-001 progress and completion (FR-010), including the events written to the outbox. */
class ProgressApiTest extends ContentIntegrationTest {

    static final UUID TRAINER = UUID.randomUUID();
    static final UUID LEARNER = UUID.randomUUID();

    @Autowired
    OutboxWriter outbox;

    @Autowired
    CourseAccess access;

    UUID courseId;
    UUID required1;
    UUID required2;
    UUID optional;

    /** Course: module 1 has required1 and optional; module 2 has required2. Learner is enrolled. */
    @BeforeEach
    void courseWithLessons() {
        courseId = givenCourse("PUBLISHED", TRAINER);
        UUID m1 = givenModule(courseId, 1);
        UUID m2 = givenModule(courseId, 2);
        required1 = givenLesson(m1, 1, true);
        optional = givenLesson(m1, 2, false);
        required2 = givenLesson(m2, 1, true);
        givenEnrolment(courseId, LEARNER, "CONFIRMED");
    }

    ResultActions record(UUID lesson, String status) throws Exception {
        return record(lesson, status, LEARNER, "LEARNER");
    }

    ResultActions record(UUID lesson, String status, UUID user, String... roles) throws Exception {
        return mockMvc.perform(put("/api/v1/lessons/{id}/progress", lesson).with(as(user, roles))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"status\":\"" + status + "\"}"));
    }

    List<String> eventTypes() {
        return jdbc.queryForList("SELECT event_type FROM outbox ORDER BY occurred_at, event_type DESC", String.class);
    }

    // ---- the learner's courses (GET /content/my-courses) -----------------------------------

    ResultActions myCourses(UUID user, String... roles) throws Exception {
        return mockMvc.perform(get("/api/v1/content/my-courses").with(as(user, roles)));
    }

    @Test
    void myCoursesListsTheCoursesTheLearnerMayStudyWithProgress() throws Exception {
        record(required1, "COMPLETED");
        myCourses(LEARNER, "LEARNER")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$", hasSize(1)))
            .andExpect(jsonPath("$[0].courseId").value(courseId.toString()))
            .andExpect(jsonPath("$[0].courseStatus").value("PUBLISHED"))
            .andExpect(jsonPath("$[0].enrolmentStatus").value("CONFIRMED"))
            .andExpect(jsonPath("$[0].requiredLessons").value(2))
            .andExpect(jsonPath("$[0].completedRequiredLessons").value(1))
            .andExpect(jsonPath("$[0].percentComplete").value(50))
            .andExpect(jsonPath("$[0].courseCompleted").value(false))
            .andExpect(jsonPath("$[0].completedAt").value(nullValue()));
    }

    @Test
    void myCoursesKeepsCompletedAndArchivedCoursesAndLeavesOutTheRest() throws Exception {
        UUID archived = givenCourse("ARCHIVED", TRAINER);
        givenEnrolment(archived, LEARNER, "COMPLETED");
        givenEnrolment(givenCourse("PUBLISHED", TRAINER), LEARNER, "PENDING");
        givenEnrolment(givenCourse("PUBLISHED", TRAINER), LEARNER, "REJECTED");
        givenEnrolment(givenCourse("PUBLISHED", TRAINER), UUID.randomUUID(), "CONFIRMED");
        // an enrolment event that arrived before its course's event: no course to show yet
        givenEnrolment(UUID.randomUUID(), LEARNER, "CONFIRMED");
        jdbc.update("UPDATE course_enrolment SET updated_at = now() - interval '1 day' WHERE course_id = ?", courseId);

        myCourses(LEARNER, "LEARNER")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$[*].courseId", contains(archived.toString(), courseId.toString())))
            .andExpect(jsonPath("$[0].courseStatus").value("ARCHIVED"))
            .andExpect(jsonPath("$[0].enrolmentStatus").value("COMPLETED"))
            .andExpect(jsonPath("$[0].requiredLessons").value(0))
            .andExpect(jsonPath("$[0].percentComplete").value(0));
    }

    @Test
    void myCoursesShowsWhenTheCourseWasCompleted() throws Exception {
        record(required1, "COMPLETED");
        record(required2, "COMPLETED");
        myCourses(LEARNER, "LEARNER")
            .andExpect(jsonPath("$[0].percentComplete").value(100))
            .andExpect(jsonPath("$[0].courseCompleted").value(true))
            .andExpect(jsonPath("$[0].completedAt").isNotEmpty());
    }

    @Test
    void myCoursesIsEmptyForALearnerWithNoEnrolment() throws Exception {
        myCourses(UUID.randomUUID(), "LEARNER")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$", hasSize(0)));
    }

    @Test
    void myCoursesIsForLearnersOnly() throws Exception {
        myCourses(TRAINER, "TRAINER").andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/content/my-courses")).andExpect(status().isUnauthorized());
    }

    // ---- recording progress -------------------------------------------------------------

    @Test
    void startingALessonWritesNoEvent() throws Exception {
        record(required1, "IN_PROGRESS")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.lessonId").value(required1.toString()))
            .andExpect(jsonPath("$.learnerId").value(LEARNER.toString()))
            .andExpect(jsonPath("$.status").value("IN_PROGRESS"))
            .andExpect(jsonPath("$.completedAt").value(nullValue()))
            .andExpect(jsonPath("$.course.requiredLessons").value(2))
            .andExpect(jsonPath("$.course.completedRequiredLessons").value(0));
        assertThat(eventTypes()).isEmpty();
    }

    @Test
    void completingARequiredLessonWritesLessonCompleted() throws Exception {
        record(required1, "COMPLETED")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("COMPLETED"))
            .andExpect(jsonPath("$.completedAt").isNotEmpty())
            .andExpect(jsonPath("$.course.courseId").value(courseId.toString()))
            .andExpect(jsonPath("$.course.completedRequiredLessons").value(1))
            .andExpect(jsonPath("$.course.percentComplete").value(50))
            .andExpect(jsonPath("$.course.courseCompleted").value(false));

        Map<String, Object> row = jdbc.queryForMap("""
                SELECT event_key, aggregate_type, payload->>'eventType' AS type, payload->>'schemaVersion' AS version,
                       payload->>'eventId' AS event_id, id::text AS id, payload ? 'traceId' AS has_trace,
                       payload->'payload'->>'lessonId' AS lesson, payload->'payload'->>'courseId' AS course,
                       payload->'payload'->>'required' AS required, published_at
                FROM outbox""");
        assertThat(row.get("type")).isEqualTo("LessonCompleted");
        assertThat(row.get("event_key")).isEqualTo(LEARNER.toString());
        assertThat(row.get("aggregate_type")).isEqualTo("LessonProgress");
        assertThat(row.get("version")).isEqualTo("1");
        assertThat(row.get("event_id")).isEqualTo(row.get("id"));
        assertThat(row.get("has_trace")).isEqualTo(true);
        assertThat(row.get("lesson")).isEqualTo(required1.toString());
        assertThat(row.get("course")).isEqualTo(courseId.toString());
        assertThat(row.get("required")).isEqualTo("true");
        assertThat(row.get("published_at")).isNull();
    }

    @Test
    void completingTheLastRequiredLessonCompletesTheCourse() throws Exception {
        record(required1, "COMPLETED");
        record(required2, "COMPLETED")
            .andExpect(jsonPath("$.course.completedRequiredLessons").value(2))
            .andExpect(jsonPath("$.course.percentComplete").value(100))
            .andExpect(jsonPath("$.course.courseCompleted").value(true))
            .andExpect(jsonPath("$.course.completedAt").isNotEmpty());

        assertThat(eventTypes()).containsExactlyInAnyOrder("LessonCompleted", "LessonCompleted", "CourseCompleted");
        Map<String, Object> done = jdbc.queryForMap("""
                SELECT aggregate_id::text AS aggregate, payload->'payload'->>'requiredLessons' AS required
                FROM outbox WHERE event_type = 'CourseCompleted'""");
        assertThat(done.get("aggregate")).isEqualTo(courseId.toString());
        assertThat(done.get("required")).isEqualTo("2");
    }

    @Test
    void optionalLessonDoesNotCompleteTheCourse() throws Exception {
        record(required1, "COMPLETED");
        record(required2, "COMPLETED");
        record(optional, "COMPLETED")
            .andExpect(jsonPath("$.course.courseCompleted").value(true));

        assertThat(eventTypes()).filteredOn("CourseCompleted"::equals).hasSize(1);
        assertThat(jdbc.queryForObject("""
                SELECT payload->'payload'->>'required' FROM outbox
                WHERE payload->'payload'->>'lessonId' = ?""", String.class, optional.toString()))
                .isEqualTo("false");
    }

    @Test
    void completingTwiceIsIdempotent() throws Exception {
        record(required1, "COMPLETED");
        record(required1, "COMPLETED").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("COMPLETED"));
        assertThat(eventTypes()).containsExactly("LessonCompleted");
    }

    @Test
    void startingTwiceIsIdempotent() throws Exception {
        record(required1, "IN_PROGRESS");
        record(required1, "IN_PROGRESS").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("IN_PROGRESS"));
    }

    @Test
    void aCompletedLessonCanBeMovedBackAndCompletedAgain() throws Exception {
        record(required1, "COMPLETED");
        record(required1, "IN_PROGRESS")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("IN_PROGRESS"))
            .andExpect(jsonPath("$.completedAt").value(nullValue()))
            .andExpect(jsonPath("$.course.completedRequiredLessons").value(0));
        record(required1, "NOT_STARTED")
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.status").value("NOT_STARTED"));
        record(required1, "COMPLETED").andExpect(jsonPath("$.completedAt").isNotEmpty());

        assertThat(eventTypes()).containsExactly("LessonCompleted", "LessonCompleted");
    }

    @Test
    void updatingProgressAgainChangesTheSameRow() throws Exception {
        record(required1, "IN_PROGRESS");
        record(required1, "COMPLETED");
        assertThat(jdbc.queryForObject("SELECT count(*) FROM lesson_progress", Integer.class)).isEqualTo(1);
    }

    @Test
    void rejectsBadProgressUpdates() throws Exception {
        mockMvc.perform(put("/api/v1/lessons/{id}/progress", required1).with(as(LEARNER, "LEARNER"))
                .contentType(MediaType.APPLICATION_JSON).content("{}"))
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"))
            .andExpect(jsonPath("$.fieldErrors[0].field").value("status"))
            .andExpect(jsonPath("$.fieldErrors[0].message").value("status is required"));
        record(required1, "DONE")
            .andExpect(status().isBadRequest())
            .andExpect(jsonPath("$.code").value("MALFORMED_REQUEST"));
    }

    @Test
    void deletedLessonsAreNotTrackedOrCounted() throws Exception {
        record(required1, "COMPLETED");
        jdbc.update("UPDATE lesson SET is_active = FALSE WHERE id = ?", required2);
        record(required2, "COMPLETED").andExpect(status().isNotFound());
        mockMvc.perform(get("/api/v1/courses/{id}/progress", courseId).with(as(LEARNER, "LEARNER")))
            .andExpect(jsonPath("$.requiredLessons").value(1))
            .andExpect(jsonPath("$.completionPercent").value(100));
    }

    @Test
    void unknownLessonIs404() throws Exception {
        record(UUID.randomUUID(), "COMPLETED").andExpect(status().isNotFound());
    }

    @Test
    void learnerNotEnrolledIs403() throws Exception {
        record(required1, "COMPLETED", UUID.randomUUID(), "LEARNER")
            .andExpect(status().isForbidden())
            .andExpect(jsonPath("$.code").value("ACTIVE_ENROLLMENT_REQUIRED"));
    }

    @Test
    void pendingEnrolmentIs403() throws Exception {
        UUID pending = UUID.randomUUID();
        givenEnrolment(courseId, pending, "PENDING");
        record(required1, "COMPLETED", pending, "LEARNER").andExpect(status().isForbidden());
    }

    @Test
    void trainerRoleIs403() throws Exception {
        record(required1, "COMPLETED", TRAINER, "TRAINER").andExpect(status().isForbidden());
    }

    @Test
    void owningTrainerWhoIsAlsoALearnerStillNeedsEnrolment() throws Exception {
        record(required1, "COMPLETED", TRAINER, "TRAINER", "LEARNER").andExpect(status().isForbidden());
    }

    @Test
    void nonLearnerCannotStudyEvenIfControllerCheckIsBypassed() {
        Caller admin = new Caller(UUID.randomUUID(), Set.of(Caller.ADMIN));
        assertThatThrownBy(() -> access.forStudy(courseId, admin)).isInstanceOf(ForbiddenException.class);
    }

    @Test
    void outboxRefusesToWriteOutsideATransaction() {
        assertThatThrownBy(() -> outbox.append("X", UUID.randomUUID(), "Test", 1, "k", Map.of()))
                .isInstanceOf(IllegalTransactionStateException.class);
    }

    // ---- reading progress ---------------------------------------------------------------

    @Test
    void courseProgressListsStartedLessonsInOutlineOrder() throws Exception {
        record(required2, "COMPLETED");
        record(optional, "IN_PROGRESS");
        mockMvc.perform(get("/api/v1/courses/{id}/progress", courseId).with(as(LEARNER, "LEARNER")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.courseId").value(courseId.toString()))
            .andExpect(jsonPath("$.learnerId").value(LEARNER.toString()))
            .andExpect(jsonPath("$.completionPercent").value(50))
            .andExpect(jsonPath("$.requiredLessons").value(2))
            .andExpect(jsonPath("$.completedRequiredLessons").value(1))
            .andExpect(jsonPath("$.courseCompleted").value(false))
            .andExpect(jsonPath("$.completedAt").value(nullValue()))
            .andExpect(jsonPath("$.lessons[*].lessonId").value(contains(optional.toString(), required2.toString())))
            .andExpect(jsonPath("$.lessons[*].status").value(contains("IN_PROGRESS", "COMPLETED")))
            .andExpect(jsonPath("$.lessons[0].learnerId").value(LEARNER.toString()))
            .andExpect(jsonPath("$.lessons[0].completedAt").value(nullValue()))
            .andExpect(jsonPath("$.lessons[1].completedAt").isNotEmpty());
    }

    @Test
    void courseWithoutLessonsHasNothingToComplete() throws Exception {
        UUID empty = givenCourse("PUBLISHED", TRAINER);
        givenEnrolment(empty, LEARNER, "CONFIRMED");
        mockMvc.perform(get("/api/v1/courses/{id}/progress", empty).with(as(LEARNER, "LEARNER")))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.requiredLessons").value(0))
            .andExpect(jsonPath("$.courseCompleted").value(false))
            .andExpect(jsonPath("$.lessons", hasSize(0)));
    }

    @Test
    void courseProgressNeedsEnrolment() throws Exception {
        mockMvc.perform(get("/api/v1/courses/{id}/progress", courseId).with(as(UUID.randomUUID(), "LEARNER")))
            .andExpect(status().isForbidden());
    }

    @Test
    void courseProgressForUnknownCourseIs404() throws Exception {
        // An enrolment can arrive before the course it belongs to; the course is then unknown here.
        UUID unknown = UUID.randomUUID();
        givenEnrolment(unknown, LEARNER, "CONFIRMED");
        mockMvc.perform(get("/api/v1/courses/{id}/progress", unknown).with(as(LEARNER, "LEARNER")))
            .andExpect(status().isNotFound())
            .andExpect(jsonPath("$.code").value("COURSE_NOT_FOUND"));
    }
}
