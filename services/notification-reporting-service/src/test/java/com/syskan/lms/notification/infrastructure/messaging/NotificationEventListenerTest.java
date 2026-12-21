package com.syskan.lms.notification.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatIllegalStateException;

import com.syskan.lms.notification.application.EventNotificationService;
import com.syskan.lms.notification.application.NotificationService;
import com.syskan.lms.notification.application.NotificationService.NotificationView;
import com.syskan.lms.notification.support.AbstractIntegrationTest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import tools.jackson.databind.json.JsonMapper;

/**
 * Every consumed event against the real database, called directly (no broker);
 * NotificationKafkaIntegrationTest covers the Kafka wiring.
 */
class NotificationEventListenerTest extends AbstractIntegrationTest {
    private static final String AT = "2026-12-15T10:00:00Z";

    @Autowired EventNotificationService service;
    @Autowired NotificationService notifications;
    @Autowired JsonMapper json;
    @Autowired JdbcTemplate jdbc;

    private final UUID user = UUID.randomUUID();
    private final UUID course = UUID.randomUUID();
    private NotificationEventListener listener;

    @BeforeEach
    void setUp() {
        listener = new NotificationEventListener(service, json);
    }

    @Test
    void aConfirmedEnrolmentNotifiesTheLearnerOnceEvenWhenRedelivered() {
        String event = event("EnrolmentConfirmed", enrolment(user));
        listener.onEvent(event);
        listener.onEvent(event);

        NotificationView notification = only(user);
        assertThat(notification.type()).isEqualTo("ENROLLMENT");
        assertThat(notification.message()).isEqualTo("Your enrolment is confirmed. You can start learning now.");
        assertThat(notification.createdAt()).isEqualTo(Instant.parse(AT));
        assertThat(notification.read()).isFalse();
    }

    @Test
    void messagesNameTheCourseOnceItsTitleIsKnown() {
        UUID trainer = UUID.randomUUID();
        UUID other = UUID.randomUUID();
        listener.onCourseEvent(event("CoursePublished", titled(trainer, "\"Java 100%\"")));
        // An event without a title (from before the field existed) keeps the one already known.
        listener.onCourseEvent(event("CoursePublished", course(trainer, "PUBLISHED")));

        listener.onEvent(event("EnrolmentConfirmed", enrolment(user)));
        listener.onEvent(event("EnrolmentConfirmed", enrolment(other)));
        listener.onEvent(event("EnrolmentRejected", rejected("COURSE_NOT_PUBLISHED")));
        listener.onEvent(event("EnrolmentRejected", rejected("VALIDATION_TIMEOUT")));
        listener.onEvent(event("EnrolmentCompleted", enrolment(user)));
        listener.onEvent(event("ReviewCreated", review(4)));
        listener.onCourseEvent(event("CourseArchived", course(trainer, "ARCHIVED")));

        assertThat(messages(user)).containsExactlyInAnyOrder(
                "Your enrolment in Java 100% is confirmed. You can start learning now.",
                "Your enrolment in Java 100% was not accepted because the course is not available.",
                "Your enrolment in Java 100% could not be confirmed in time. Please try again.",
                "You completed Java 100%. Well done! You can now review it.");
        assertThat(messages(other)).containsExactlyInAnyOrder(
                "Your enrolment in Java 100% is confirmed. You can start learning now.",
                "Java 100%, which you are enrolled in, was archived.");
        assertThat(messages(trainer)).containsExactly("A learner left a 4-star review on Java 100%.");
    }

    @Test
    void anArchivedCourseIsNamedFromItsOwnEvent() {
        listener.onEvent(event("EnrolmentConfirmed", enrolment(user)));
        listener.onCourseEvent(event("CourseArchived", titled(UUID.randomUUID(), "\"Old Course\"")));
        assertThat(messages(user)).contains("Old Course, which you are enrolled in, was archived.");
    }

    @Test
    void aRejectedEnrolmentSaysWhy() {
        listener.onEvent(event("EnrolmentRejected", rejected("COURSE_NOT_PUBLISHED")));
        assertThat(only(user).type()).isEqualTo("ENROLLMENT_REJECTED");
        assertThat(only(user).message())
                .isEqualTo("Your enrolment was not accepted because the course is not available.");

        listener.onEvent(event("EnrolmentRejected", rejected("VALIDATION_TIMEOUT")));
        assertThat(messages(user)).contains("Your enrolment could not be confirmed in time. Please try again.");
    }

    @Test
    void aCompletedEnrolmentNotifiesTheLearner() {
        listener.onEvent(event("EnrolmentCompleted", enrolment(user)));
        assertThat(only(user).type()).isEqualTo("COURSE_COMPLETION");
        assertThat(only(user).message()).isEqualTo("You completed a course. Well done! You can now review it.");
    }

    @Test
    void aGradedAssessmentShowsTheScore() {
        listener.onEvent(event("AssessmentGraded", graded(8, true)));
        assertThat(only(user).type()).isEqualTo("ASSESSMENT");
        assertThat(only(user).message()).isEqualTo("Your assessment was graded: 8/10 (passed).");

        listener.onEvent(event("AssessmentGraded", graded(3, false)));
        assertThat(messages(user)).contains("Your assessment was graded: 3/10 (not passed).");

        String withCourse = graded(9, true).replace("}", ",\"courseId\":\"" + course + "\"}");
        listener.onCourseEvent(event("CoursePublished", titled(UUID.randomUUID(), "\"Java\"")));
        listener.onEvent(event("AssessmentGraded", withCourse));
        assertThat(messages(user)).contains("Your assessment in Java was graded: 9/10 (passed).");
    }

    @Test
    void anArchivedCourseNotifiesOnlyLearnersStillTakingIt() {
        UUID finished = UUID.randomUUID();
        UUID withdrawn = UUID.randomUUID();
        for (UUID learner : List.of(user, finished, withdrawn)) {
            listener.onEvent(event("EnrolmentConfirmed", enrolment(learner)));
        }
        listener.onEvent(event("EnrolmentCompleted", enrolment(finished)));
        String withdrawal = event("EnrolmentWithdrawn", enrolment(withdrawn));
        listener.onEvent(withdrawal);
        listener.onEvent(withdrawal);

        listener.onCourseEvent(event("CourseArchived", course(UUID.randomUUID(), "ARCHIVED")));

        assertThat(types(user)).containsExactlyInAnyOrder("ENROLLMENT", "COURSE_ARCHIVED");
        assertThat(messages(user)).contains("A course you are enrolled in was archived.");
        assertThat(types(finished)).containsExactlyInAnyOrder("ENROLLMENT", "COURSE_COMPLETION");
        assertThat(types(withdrawn)).containsExactly("ENROLLMENT");
    }

    @Test
    void aReviewNotifiesTheCoursesTrainerNotTheReviewer() {
        UUID trainer = UUID.randomUUID();
        listener.onCourseEvent(event("CoursePublished", course(UUID.randomUUID(), "PUBLISHED")));
        listener.onCourseEvent(event("CoursePublished", course(trainer, "PUBLISHED")));

        listener.onEvent(event("ReviewCreated", review(4)));

        assertThat(only(trainer).type()).isEqualTo("REVIEW");
        assertThat(only(trainer).message()).isEqualTo("A learner left a 4-star review on one of your courses.");
        assertThat(notifications.listFor(user)).isEmpty();
    }

    @Test
    void aReviewThatArrivesBeforeItsCourseIsRetried() {
        UUID trainer = UUID.randomUUID();
        String review = event("ReviewCreated", review(5));
        assertThatIllegalStateException().isThrownBy(() -> listener.onEvent(review));

        // The failed attempt rolled back, so the retry is not taken for a duplicate.
        listener.onCourseEvent(event("CoursePublished", course(trainer, "PUBLISHED")));
        listener.onEvent(review);
        assertThat(only(trainer).type()).isEqualTo("REVIEW");
    }

    @Test
    void roleAndStatusChangesNotifyTheUser() {
        listener.onEvent(event("UserRolesChanged", """
                {"userId":"%s","oldRoles":["LEARNER"],"newRoles":["LEARNER","TRAINER"],"changedBy":"%s"}
                """.formatted(user, UUID.randomUUID())));
        assertThat(only(user).type()).isEqualTo("ACCOUNT");
        assertThat(only(user).message()).isEqualTo("Your account roles changed from LEARNER to LEARNER, TRAINER.");

        listener.onEvent(event("UserStatusChanged", status("ACTIVE", "INACTIVE")));
        listener.onEvent(event("UserStatusChanged", status("INACTIVE", "ACTIVE")));
        assertThat(messages(user)).contains("Your account was deactivated by an administrator.",
                "Your account was activated by an administrator.");
    }

    @Test
    void redeliveredEventsOfEveryTypeAreAppliedOnce() {
        UUID trainer = UUID.randomUUID();
        List<String> events = List.of(
                event("CoursePublished", course(trainer, "PUBLISHED")),
                event("EnrolmentRejected", rejected("COURSE_NOT_FOUND")),
                event("EnrolmentCompleted", enrolment(user)),
                event("AssessmentGraded", graded(8, true)),
                event("ReviewCreated", review(5)),
                event("UserRolesChanged", """
                        {"userId":"%s","oldRoles":["LEARNER"],"newRoles":["TRAINER"],"changedBy":"%s"}
                        """.formatted(user, UUID.randomUUID())),
                event("UserStatusChanged", status("INACTIVE", "ACTIVE")),
                event("CourseArchived", course(trainer, "ARCHIVED")));
        events.forEach(listener::handle);
        events.forEach(listener::handle);

        assertThat(types(user)).containsExactlyInAnyOrder("ENROLLMENT_REJECTED", "COURSE_COMPLETION", "ASSESSMENT",
                "ACCOUNT", "ACCOUNT");
        assertThat(types(trainer)).containsExactly("REVIEW");
    }

    @Test
    void eventsThatNotifyNobodyAreIgnored() {
        listener.onEvent(event("EnrolmentRequested", enrolment(user)));
        listener.onEvent(event("UserRegistered", "{\"userId\":\"" + user + "\"}"));
        assertThat(notifications.listFor(user)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{broken",
        "[]",
        "{}",
        "{\"eventType\":7}",
        "{\"eventType\":\"EnrolmentConfirmed\"}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":\"1\"}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":2}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":1}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":1,\"payload\":[]}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":1,\"payload\":{},\"eventId\":\"nope\"}",
        "{\"eventType\":\"EnrolmentConfirmed\",\"schemaVersion\":1,\"payload\":{},"
                + "\"eventId\":\"7f3c2a1e-1b2d-4c3f-9a10-0a1b2c3d4e5f\",\"occurredAt\":\"yesterday\"}",
    })
    void aMalformedEnvelopeIsRejected(String value) {
        assertThatIllegalArgumentException().isThrownBy(() -> listener.onEvent(value));
    }

    @Test
    void aMalformedPayloadIsRejected() {
        String learner = "\"learnerId\":\"" + user + "\"";
        for (String value : List.of(
                event("EnrolmentConfirmed", "{" + learner + "}"),
                event("EnrolmentRejected", "{" + learner + "}"),
                event("CoursePublished", titled(user, "7")),
                event("AssessmentGraded", "{" + learner + ",\"score\":\"8\"}"),
                event("AssessmentGraded", "{" + learner + ",\"score\":8,\"maximumScore\":10}"),
                event("UserRolesChanged", "{\"userId\":\"" + user + "\",\"oldRoles\":[]}"))) {
            assertThatIllegalArgumentException().isThrownBy(() -> listener.onEvent(value));
        }
        assertThatIllegalArgumentException().isThrownBy(() -> listener.onEvent(null));
        assertThat(notifications.listFor(user)).isEmpty();
    }

    @Test
    void theDemoSeedKnowsTheTrainerTitleAndLearnersOfSeededCourses() {
        var seed = new ResourceDatabasePopulator(new ClassPathResource("db/seed/dev/R__seed_course_recipients.sql"),
                new ClassPathResource("db/seed/dev/R__seed_course_titles.sql"));
        seed.execute(jdbc.getDataSource());
        seed.execute(jdbc.getDataSource());

        assertThat(jdbc.queryForObject("SELECT count(title) FROM course_trainer WHERE course_id::text LIKE "
                + "'00000000-0000-4000-8100-%'", Long.class)).isEqualTo(11L);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM course_learner WHERE course_id::text LIKE "
                + "'00000000-0000-4000-8100-%'", Long.class)).isEqualTo(6L);
    }

    static String event(String type, String payload) {
        return """
                {"eventId":"%s","eventType":"%s","schemaVersion":1,"occurredAt":"%s","traceId":null,"payload":%s}"""
                .formatted(UUID.randomUUID(), type, AT, payload);
    }

    private String enrolment(UUID learner) {
        return "{\"enrolmentId\":\"%s\",\"learnerId\":\"%s\",\"courseId\":\"%s\"}"
                .formatted(UUID.randomUUID(), learner, course);
    }

    private String rejected(String reason) {
        return "{\"enrolmentId\":\"%s\",\"learnerId\":\"%s\",\"courseId\":\"%s\",\"reason\":\"%s\"}"
                .formatted(UUID.randomUUID(), user, course, reason);
    }

    private String graded(int score, boolean passed) {
        return """
                {"attemptId":"%s","assessmentId":"%s","learnerId":"%s","score":%d,"maximumScore":10,"passed":%b}"""
                .formatted(UUID.randomUUID(), UUID.randomUUID(), user, score, passed);
    }

    private String course(UUID trainer, String status) {
        return "{\"courseId\":\"%s\",\"trainerId\":\"%s\",\"status\":\"%s\"}".formatted(course, trainer, status);
    }

    private String titled(UUID trainer, String titleJson) {
        return "{\"courseId\":\"%s\",\"trainerId\":\"%s\",\"status\":\"PUBLISHED\",\"title\":%s}"
                .formatted(course, trainer, titleJson);
    }

    private String review(int rating) {
        return "{\"reviewId\":\"%s\",\"enrolmentId\":\"%s\",\"learnerId\":\"%s\",\"courseId\":\"%s\",\"rating\":%d}"
                .formatted(UUID.randomUUID(), UUID.randomUUID(), user, course, rating);
    }

    private String status(String from, String to) {
        return "{\"userId\":\"%s\",\"oldStatus\":\"%s\",\"newStatus\":\"%s\",\"changedBy\":\"%s\"}"
                .formatted(user, from, to, UUID.randomUUID());
    }

    private NotificationView only(UUID recipient) {
        List<NotificationView> found = notifications.listFor(recipient);
        assertThat(found).hasSize(1);
        return found.getFirst();
    }

    private List<String> messages(UUID recipient) {
        return notifications.listFor(recipient).stream().map(NotificationView::message).toList();
    }

    private List<String> types(UUID recipient) {
        return notifications.listFor(recipient).stream().map(NotificationView::type).toList();
    }
}
