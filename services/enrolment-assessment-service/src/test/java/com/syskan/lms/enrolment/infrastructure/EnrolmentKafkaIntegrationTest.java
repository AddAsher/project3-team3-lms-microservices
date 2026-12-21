package com.syskan.lms.enrolment.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.syskan.lms.enrolment.application.EnrolmentService;
import com.syskan.lms.enrolment.support.AbstractIntegrationTest;
import java.time.Duration;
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
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.DockerImageName;

@DirtiesContext
@TestPropertySource(properties = {
        "lms.enrolment.kafka.enabled=true",
        "lms.enrolment.kafka.relay-delay=200",
        "spring.kafka.consumer.auto-offset-reset=earliest"
})
class EnrolmentKafkaIntegrationTest extends AbstractIntegrationTest {
    private static final String REPLY_TOPIC = "lms.saga.enrolment.replies";
    private static final String COMMAND_TOPIC = "lms.saga.enrolment.commands";
    private static final Duration WAIT = Duration.ofSeconds(30);
    private static final KafkaContainer KAFKA =
            new KafkaContainer(DockerImageName.parse("apache/kafka:3.8.0"));

    static {
        KAFKA.start();
        try (Admin admin = Admin.create(Map.of(
                AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers()))) {
            admin.createTopics(List.of(
                    topic(REPLY_TOPIC),
                    topic(REPLY_TOPIC + ".DLT"),
                    topic(COMMAND_TOPIC),
                    topic(COMMAND_TOPIC + ".DLT"),
                    topic("lms.enrolment.events"),
                    topic("lms.enrolment.events.DLT"),
                    topic("lms.assessment.events"),
                    topic("lms.assessment.events.DLT"),
                    topic("lms.course.events"),
                    topic("lms.course.events.DLT"),
                    topic("lms.content.events"),
                    topic("lms.content.events.DLT")))
                    .all().get(30, TimeUnit.SECONDS);
        } catch (Exception exception) {
            throw new IllegalStateException("Could not create enrolment Kafka test topics", exception);
        }
    }

    @Autowired private EnrolmentService enrolments;
    @Autowired private EnrolmentOutboxRelay outboxRelay;
    @Autowired private JdbcTemplate jdbc;

    @DynamicPropertySource
    static void kafkaProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
    }

    @Test
    void theOutboxRelayPublishesValidationCommandsToKafka() throws Exception {
        UUID learnerId = UUID.randomUUID();
        UUID courseId = UUID.randomUUID();
        var enrolment = enrolments.request(courseId, learner(learnerId));

        outboxRelay.publishPending();
        ConsumerRecord<String, String> command = consumeKey(COMMAND_TOPIC, enrolment.id().toString());

        assertThat(command.value()).contains("ValidateCourse", enrolment.id().toString(), courseId.toString());
        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.queryForObject("""
                SELECT status FROM saga_state WHERE enrolment_id = ?
                """, String.class, enrolment.id())).isEqualTo("VALIDATING"));
    }

    @Test
    void aCourseValidatedReplyFromKafkaConfirmsTheEnrolment() throws Exception {
        UUID learnerId = UUID.randomUUID();
        UUID courseId = UUID.randomUUID();
        var enrolment = enrolments.request(courseId, learner(learnerId));
        String reply = """
                {"eventId":"%s","eventType":"CourseValidated","schemaVersion":1,"payload":{
                 "enrolmentId":"%s","courseId":"%s","valid":true,"reason":""}}
                """.formatted(UUID.randomUUID(), enrolment.id(), courseId);

        produce(REPLY_TOPIC, enrolment.id().toString(), reply);

        await().atMost(WAIT).untilAsserted(() -> assertThat(jdbc.queryForObject("""
                SELECT status FROM enrolments WHERE id = ?
                """, String.class, enrolment.id())).isEqualTo("CONFIRMED"));
    }

    @Test
    void malformedSagaRepliesArePublishedToTheDeadLetterTopic() throws Exception {
        String key = UUID.randomUUID().toString();
        produce(REPLY_TOPIC, key, "{broken");

        ConsumerRecord<String, String> deadLetter = consumeKey(REPLY_TOPIC + ".DLT", key);
        assertThat(deadLetter.value()).isEqualTo("{broken");
    }

    private static NewTopic topic(String name) {
        return new NewTopic(name, 1, (short) 1);
    }

    private static void produce(String topic, String key, String value) throws Exception {
        Properties properties = new Properties();
        properties.put(ProducerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        properties.put(ProducerConfig.KEY_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        properties.put(ProducerConfig.VALUE_SERIALIZER_CLASS_CONFIG, StringSerializer.class);
        try (KafkaProducer<String, String> producer = new KafkaProducer<>(properties)) {
            producer.send(new ProducerRecord<>(topic, key, value)).get(10, TimeUnit.SECONDS);
        }
    }

    private static ConsumerRecord<String, String> consumeKey(String topic, String key) {
        Properties properties = new Properties();
        properties.put(ConsumerConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers());
        properties.put(ConsumerConfig.GROUP_ID_CONFIG, "enrolment-test-" + UUID.randomUUID());
        properties.put(ConsumerConfig.AUTO_OFFSET_RESET_CONFIG, "earliest");
        properties.put(ConsumerConfig.KEY_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        properties.put(ConsumerConfig.VALUE_DESERIALIZER_CLASS_CONFIG, StringDeserializer.class);
        try (KafkaConsumer<String, String> consumer = new KafkaConsumer<>(properties)) {
            consumer.subscribe(List.of(topic));
            long deadline = System.nanoTime() + WAIT.toNanos();
            while (System.nanoTime() < deadline) {
                for (ConsumerRecord<String, String> record : consumer.poll(Duration.ofMillis(500))) {
                    if (key.equals(record.key())) return record;
                }
            }
        }
        throw new AssertionError("No Kafka record with key " + key + " on " + topic + " within " + WAIT);
    }

    private static JwtAuthenticationToken learner(UUID learnerId) {
        return new JwtAuthenticationToken(
                Jwt.withTokenValue("integration-test")
                        .header("alg", "none")
                        .subject(learnerId.toString())
                        .build(),
                List.of(new SimpleGrantedAuthority("ROLE_LEARNER")));
    }
}
