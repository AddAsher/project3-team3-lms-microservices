package com.syskan.lms.course;

import static org.assertj.core.api.Assertions.assertThat;

import com.syskan.lms.course.api.dto.CourseRequest;
import com.syskan.lms.course.application.CatalogueService;
import com.syskan.lms.course.support.AbstractIntegrationTest;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.TopicPartition;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.test.EmbeddedKafkaBroker;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.kafka.test.utils.KafkaTestUtils;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.json.JsonMapper;

@EmbeddedKafka(partitions = 3, topics = {CourseBrokerIntegrationTest.COMMANDS,
        CourseBrokerIntegrationTest.REPLIES, CourseBrokerIntegrationTest.DLT, CourseBrokerIntegrationTest.EVENTS})
@TestPropertySource(properties = "lms.course.kafka.enabled=true")
class CourseBrokerIntegrationTest extends AbstractIntegrationTest {
    static final String COMMANDS = "lms.saga.enrolment.commands";
    static final String REPLIES = "lms.saga.enrolment.replies";
    static final String DLT = COMMANDS + ".DLT";
    static final String EVENTS = "lms.course.events";

    @Autowired private EmbeddedKafkaBroker broker;
    @Autowired private KafkaTemplate<String, String> kafka;
    @Autowired private CatalogueService catalogue;
    @Autowired private JsonMapper json;

    @Test
    void publishesCourseEventsAndRoutesPoisonCommandsToTheDlt() throws Exception {
        UUID trainer = UUID.randomUUID();
        UUID courseId = catalogue.create(trainer, new CourseRequest("Broker", "Course", "BEGINNER", null)).getId();
        UUID enrolmentId = UUID.randomUUID();
        String key = enrolmentId.toString();
        String command = """
                {"eventId":"%s","eventType":"ValidateCourse","schemaVersion":1,"traceId":"test-trace",
                 "payload":{"courseId":"%s","enrolmentId":"%s"}}
                """.formatted(UUID.randomUUID(), courseId, enrolmentId);
        try (var events = consumer(EVENTS); var replies = consumer(REPLIES); var dead = consumer(DLT)) {
            catalogue.publish(courseId, trainer, false);
            var published = record(events, courseId.toString());
            assertThat(json.readTree(published.value()).path("eventType").asText()).isEqualTo("CoursePublished");

            kafka.send(COMMANDS, key, command).get(15, TimeUnit.SECONDS);
            String first = record(replies, key).value();
            assertThat(json.readTree(first).path("eventType").asText()).isEqualTo("CourseValidated");

            catalogue.archive(courseId, trainer, false);
            assertThat(json.readTree(record(events, courseId.toString()).value()).path("eventType").asText())
                    .isEqualTo("CourseArchived");
            kafka.send(COMMANDS, key, command).get(15, TimeUnit.SECONDS);
            assertThat(record(replies, key).value()).isEqualTo(first);

            kafka.send(COMMANDS, key, "bad json").get(15, TimeUnit.SECONDS);
            assertThat(record(dead, key).value()).isEqualTo("bad json");
        }
    }

    private Consumer<String, String> consumer(String topic) {
        Map<String, Object> props = KafkaTestUtils.consumerProps(broker, UUID.randomUUID().toString(), false);
        var consumer = new DefaultKafkaConsumerFactory<String, String>(props,
                new org.apache.kafka.common.serialization.StringDeserializer(),
                new org.apache.kafka.common.serialization.StringDeserializer()).createConsumer();
        var partitions = java.util.stream.IntStream.range(0, 3)
                .mapToObj(index -> new TopicPartition(topic, index)).toList();
        consumer.assign(partitions);
        consumer.seekToEnd(partitions);
        partitions.forEach(consumer::position);
        return consumer;
    }

    private ConsumerRecord<String, String> record(Consumer<String, String> consumer, String key) {
        long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
        while (System.nanoTime() < deadline) {
            for (var record : consumer.poll(Duration.ofMillis(250))) {
                if (key.equals(record.key())) {
                    return record;
                }
            }
        }
        throw new AssertionError("No Kafka record for " + key);
    }
}
