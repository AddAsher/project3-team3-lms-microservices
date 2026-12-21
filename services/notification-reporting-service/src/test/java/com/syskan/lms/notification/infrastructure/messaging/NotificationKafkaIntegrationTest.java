package com.syskan.lms.notification.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.notification.support.AbstractIntegrationTest;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * The Kafka wiring end to end, against a real broker (same image as the compose stack): an event on each
 * topic becomes a notification the recipient reads through the API, and a bad event is dead-lettered.
 */
@DirtiesContext
@TestPropertySource(properties = "lms.notification.kafka.enabled=true")
class NotificationKafkaIntegrationTest extends AbstractIntegrationTest {
    private static final KafkaContainer KAFKA = new KafkaContainer(DockerImageName.parse("apache/kafka:4.4.0"));
    private static final Duration WAIT = Duration.ofSeconds(30);

    static {
        KAFKA.start();
        // As infra/kafka/create-topics.sh does in the stack: every topic plus its dead-letter topic.
        try (Admin admin = Admin.create(Map.of("bootstrap.servers", KAFKA.getBootstrapServers()))) {
            admin.createTopics(Stream.of(NotificationEventListener.COURSE_EVENTS,
                            NotificationEventListener.ENROLMENT_EVENTS, NotificationEventListener.ASSESSMENT_EVENTS,
                            NotificationEventListener.REVIEW_EVENTS, NotificationEventListener.IDENTITY_EVENTS)
                    .flatMap(topic -> Stream.of(topic, topic + ".DLT"))
                    .map(topic -> new NewTopic(topic, 1, (short) 1)).toList()).all().get(30, TimeUnit.SECONDS);
        } catch (Exception ex) {
            throw new IllegalStateException("Could not create test topics", ex);
        }
    }

    @DynamicPropertySource
    static void kafkaProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
    }

    @Autowired KafkaTemplate<String, String> kafka;

    @Test
    void eventsFromEveryTopicReachTheRecipientsInbox() throws Exception {
        UUID learner = UUID.randomUUID();
        UUID trainer = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        String enrolment = "{\"enrolmentId\":\"%s\",\"learnerId\":\"%s\",\"courseId\":\"%s\"}"
                .formatted(UUID.randomUUID(), learner, course);

        send(NotificationEventListener.COURSE_EVENTS, course, "CoursePublished",
                "{\"courseId\":\"%s\",\"trainerId\":\"%s\",\"status\":\"PUBLISHED\"}".formatted(course, trainer));
        send(NotificationEventListener.ENROLMENT_EVENTS, learner, "EnrolmentConfirmed", enrolment);
        send(NotificationEventListener.ASSESSMENT_EVENTS, learner, "AssessmentGraded", """
                {"attemptId":"%s","assessmentId":"%s","learnerId":"%s","score":8,"maximumScore":10,"passed":true}"""
                .formatted(UUID.randomUUID(), UUID.randomUUID(), learner));
        send(NotificationEventListener.ENROLMENT_EVENTS, learner, "EnrolmentCompleted", enrolment);
        send(NotificationEventListener.IDENTITY_EVENTS, learner, "UserRolesChanged", """
                {"userId":"%s","oldRoles":["LEARNER"],"newRoles":["LEARNER","TRAINER"],"changedBy":"%s"}"""
                .formatted(learner, UUID.randomUUID()));
        send(NotificationEventListener.REVIEW_EVENTS, course, "ReviewCreated", """
                {"reviewId":"%s","enrolmentId":"%s","learnerId":"%s","courseId":"%s","rating":5}"""
                .formatted(UUID.randomUUID(), UUID.randomUUID(), learner, course));

        await().atMost(WAIT).untilAsserted(() -> {
            expectInbox(learner, "ENROLLMENT", "ASSESSMENT", "COURSE_COMPLETION", "ACCOUNT");
            expectInbox(trainer, "REVIEW");
        });
    }

    @Test
    void anEventThatCannotBeHandledGoesToTheDeadLetterTopic() throws Exception {
        String malformed = UUID.randomUUID().toString();
        kafka.send(NotificationEventListener.IDENTITY_EVENTS, malformed, "{broken").get(10, TimeUnit.SECONDS);
        assertThat(deadLetter(NotificationEventListener.IDENTITY_EVENTS, malformed).value()).isEqualTo("{broken");

        // A review of a course whose trainer never becomes known: retried, then kept in the DLT, not lost.
        UUID course = UUID.randomUUID();
        send(NotificationEventListener.REVIEW_EVENTS, course, "ReviewCreated",
                "{\"courseId\":\"%s\",\"rating\":5}".formatted(course));
        assertThat(deadLetter(NotificationEventListener.REVIEW_EVENTS, course.toString()).value())
                .contains("ReviewCreated");
    }

    private void send(String topic, UUID key, String type, String payload) throws Exception {
        kafka.send(topic, key.toString(), NotificationEventListenerTest.event(type, payload))
                .get(10, TimeUnit.SECONDS);
    }

    private void expectInbox(UUID recipient, String... types) throws Exception {
        mockMvc.perform(get("/api/v1/notifications")
                        .with(jwt().jwt(token -> token.subject(recipient.toString()))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[*].type").value(org.hamcrest.Matchers.containsInAnyOrder(types)));
    }

    private static ConsumerRecord<String, String> deadLetter(String topic, String key) {
        try (var consumer = new KafkaConsumer<>(Map.<String, Object>of(
                "bootstrap.servers", KAFKA.getBootstrapServers(),
                "group.id", "test-" + UUID.randomUUID(), "auto.offset.reset", "earliest"),
                new StringDeserializer(), new StringDeserializer())) {
            consumer.subscribe(List.of(topic + ".DLT"));
            long deadline = System.nanoTime() + WAIT.toNanos();
            while (System.nanoTime() < deadline) {
                for (var record : consumer.poll(Duration.ofMillis(500))) {
                    if (key.equals(record.key())) return record;
                }
            }
        }
        throw new AssertionError("Nothing with key " + key + " in " + topic + ".DLT within " + WAIT);
    }
}
