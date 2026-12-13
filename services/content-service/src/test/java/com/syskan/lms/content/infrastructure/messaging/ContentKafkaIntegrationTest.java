package com.syskan.lms.content.infrastructure.messaging;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.syskan.lms.content.ContentIntegrationTest;
import com.syskan.lms.content.domain.ContentEvents;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.ConsumerConfig;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.clients.producer.KafkaProducer;
import org.apache.kafka.clients.producer.ProducerConfig;
import org.apache.kafka.clients.producer.ProducerRecord;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.apache.kafka.common.serialization.StringSerializer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * The Kafka wiring end to end, against a real broker (same image as the compose stack): the
 * course-events and enrolment-events listeners, the dead-letter topics and the outbox relay.
 *
 * <p>This class gets its own Spring context (Kafka switched on). It is not closed afterwards:
 * closing a context also stops the shared Postgres container, which the other test classes still
 * use. Instead {@link #stopKafkaParts} stops this context's listener and relay, so they can't
 * touch the other tests' rows.
 */
@TestPropertySource(properties = {"lms.content.kafka.enabled=true", "lms.content.kafka.relay-delay=200"})
class ContentKafkaIntegrationTest extends ContentIntegrationTest {

    static final KafkaContainer KAFKA = new KafkaContainer(DockerImageName.parse("apache/kafka:4.4.0"));

    static final Duration WAIT = Duration.ofSeconds(30);

    static {
        KAFKA.start();
        // As infra/kafka/create-topics.sh does in the stack: every topic plus its dead-letter topic.
        try (Admin admin = Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers()))) {
            admin.createTopics(List.of(
                    new NewTopic(CourseEventListener.TOPIC, 1, (short) 1),
                    new NewTopic(CourseEventListener.TOPIC + ".DLT", 1, (short) 1),
                    new NewTopic(EnrolmentEventListener.TOPIC, 1, (short) 1),
                    new NewTopic(EnrolmentEventListener.TOPIC + ".DLT", 1, (short) 1),
                    new NewTopic(ContentEvents.TOPIC, 1, (short) 1))).all().get(30, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new IllegalStateException("Could not create test topics", e);
        }
    }

    @AfterAll
    static void stopKafkaParts(@Autowired ApplicationContext context) {
        context.getBean(KafkaListenerEndpointRegistry.class).stop();
        context.getBeansOfType(ScheduledTaskHolder.class).values()
                .forEach(holder -> holder.getScheduledTasks().forEach(ScheduledTask::cancel));
    }

    @DynamicPropertySource
    static void kafka(DynamicPropertyRegistry registry) {
        registry.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
    }

    static void produce(String topic, String key, String value) throws Exception {
        Properties props = new Properties();
        props.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        props.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        try (KafkaProducer<String, String> producer = new KafkaProducer<>(props)) {
            producer.send(new ProducerRecord<>(topic, key, value)).get(10, TimeUnit.SECONDS);
        }
    }

    /** Reads {@code topic} from the start until a record with {@code key} arrives. */
    static ConsumerRecord<String, String> consumeKey(String topic, String key) {
        Properties props = new Properties();
        props.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        props.put(ConsumerConfig.GROUP_ID_CONFIG, "test-" + UUID.randomUUID());
        props.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        props.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        props.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(props)) {
            consumer.subscribe(List.of(topic));
            long deadline = System.nanoTime() + WAIT.toNanos();
            while (System.nanoTime() < deadline) {
                for (ConsumerRecord<String, String> record : consumer.poll(Duration.ofMillis(500))) {
                    if (key.equals(record.key())) {
                        return record;
                    }
                }
            }
        }
        throw new AssertionError("No record with key " + key + " on " + topic + " within " + WAIT);
    }

    static String courseEvent(String type, UUID courseId, UUID trainerId, String status) {
        return """
                {"eventId":"%s","eventType":"%s","schemaVersion":1,"occurredAt":"%s","traceId":null,
                 "payload":{"courseId":"%s","trainerId":"%s","status":"%s"}}"""
                .formatted(UUID.randomUUID(), type, Instant.now(), courseId, trainerId, status);
    }

    String courseStatus(UUID courseId) {
        List<String> rows = jdbc.queryForList("SELECT status FROM course_ref WHERE course_id = ?", String.class,
                courseId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    @Test
    void courseEventsFromKafkaUpdateTheLocalCourseCopy() throws Exception {
        UUID course = UUID.randomUUID();
        UUID trainer = UUID.randomUUID();

        produce(CourseEventListener.TOPIC, course.toString(),
                courseEvent("CoursePublished", course, trainer, "PUBLISHED"));
        await().atMost(WAIT).until(() -> "PUBLISHED".equals(courseStatus(course)));
        assertThat(jdbc.queryForObject("SELECT trainer_id FROM course_ref WHERE course_id = ?", UUID.class, course))
                .isEqualTo(trainer);

        produce(CourseEventListener.TOPIC, course.toString(),
                courseEvent("CourseArchived", course, trainer, "ARCHIVED"));
        await().atMost(WAIT).until(() -> "ARCHIVED".equals(courseStatus(course)));
    }

    @Test
    void aMalformedCourseEventGoesToTheDeadLetterTopic() throws Exception {
        String key = UUID.randomUUID().toString();
        produce(CourseEventListener.TOPIC, key, "{broken");

        ConsumerRecord<String, String> dead = consumeKey(CourseEventListener.TOPIC + ".DLT", key);
        assertThat(dead.value()).isEqualTo("{broken");
        assertThat(courseStatus(UUID.fromString(key))).isNull();
    }

    @Test
    void enrolmentEventsFromKafkaUpdateTheLocalEnrolmentCopy() throws Exception {
        UUID course = givenCourse("PUBLISHED", UUID.randomUUID());
        UUID learner = UUID.randomUUID();

        produce(EnrolmentEventListener.TOPIC, learner.toString(),
                EnrolmentEventListenerTest.event(UUID.randomUUID(), "EnrolmentConfirmed", Instant.now(),
                        UUID.randomUUID(), learner, course));

        await().atMost(WAIT).until(() -> "CONFIRMED".equals(enrolmentStatus(course, learner)));
    }

    @Test
    void aMalformedEnrolmentEventGoesToTheDeadLetterTopic() throws Exception {
        String key = UUID.randomUUID().toString();
        produce(EnrolmentEventListener.TOPIC, key, "{\"eventType\":\"EnrolmentConfirmed\"}");

        ConsumerRecord<String, String> dead = consumeKey(EnrolmentEventListener.TOPIC + ".DLT", key);
        assertThat(dead.value()).isEqualTo("{\"eventType\":\"EnrolmentConfirmed\"}");
    }

    String enrolmentStatus(UUID courseId, UUID learnerId) {
        List<String> rows = jdbc.queryForList(
                "SELECT status FROM course_enrolment WHERE course_id = ? AND learner_id = ?", String.class,
                courseId, learnerId);
        return rows.isEmpty() ? null : rows.get(0);
    }

    @Test
    void theRelayPublishesTheOutboxToContentEvents() {
        UUID id = UUID.randomUUID();
        String learner = UUID.randomUUID().toString();
        jdbc.update("""
                INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, payload)
                VALUES (?, 'LessonProgress', ?, 'LessonCompleted', ?, ?::jsonb)""",
                id, UUID.randomUUID(), learner, "{\"eventType\":\"LessonCompleted\"}");

        ConsumerRecord<String, String> published = consumeKey(ContentEvents.TOPIC, learner);
        assertThat(published.value()).isEqualTo("{\"eventType\": \"LessonCompleted\"}");
        await().atMost(WAIT).until(() -> jdbc.queryForObject(
                "SELECT published_at IS NOT NULL FROM outbox WHERE id = ?", Boolean.class, id));
    }
}
