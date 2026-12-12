package com.syskan.lms.identity.infrastructure;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

import javax.sql.DataSource;

import com.syskan.lms.identity.application.IdentityEvents;
import com.syskan.lms.identity.support.IdentityIntegrationTest;
import org.apache.kafka.clients.consumer.Consumer;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.header.Header;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.kafka.core.DefaultKafkaConsumerFactory;
import org.springframework.kafka.test.EmbeddedKafkaBroker;
import org.springframework.kafka.test.context.EmbeddedKafka;
import org.springframework.kafka.test.utils.KafkaTestUtils;
import org.springframework.test.context.TestPropertySource;
import tools.jackson.databind.JsonNode;

/**
 * Task 7 with a real (embedded) Kafka broker, like course-service's broker test: registering a user puts a
 * {@code UserRegistered} record on {@code lms.identity.events} with the user id as key, the HLD envelope,
 * the payload and a traceparent header; a duplicate registration (rolled back) publishes nothing.
 */
@EmbeddedKafka(partitions = 3, topics = IdentityEvents.TOPIC)
@TestPropertySource(properties = {"lms.identity.kafka.enabled=true", "lms.identity.kafka.relay-delay=200"})
class IdentityBrokerIntegrationTest extends IdentityIntegrationTest {

    @Autowired
    private EmbeddedKafkaBroker broker;

    @Autowired
    private IdentityOutboxRelay relay;

    @Autowired
    private DataSource dataSource;

    @Test
    void registeringPublishesUserRegisteredAndADuplicatePublishesNothing() throws Exception {
        String email = newEmail();
        try (Consumer<String, String> consumer = consumer()) {
            UUID id = register(email);

            ConsumerRecord<String, String> record = recordsUntil(consumer, id.toString()).getLast();

            assertThat(record.key()).isEqualTo(id.toString());
            // jsonb keeps its own key order (as in course-service): check the key set, not the order.
            JsonNode envelope = json.readTree(record.value());
            assertThat(names(envelope)).containsExactlyInAnyOrder("eventId", "eventType", "schemaVersion", "occurredAt",
                    "traceId", "payload");
            assertThat(envelope.get("eventType").asString()).isEqualTo("UserRegistered");
            assertThat(envelope.get("schemaVersion").asInt()).isEqualTo(1);
            assertThat(UUID.fromString(envelope.get("eventId").asString())).isNotNull();
            JsonNode payload = envelope.get("payload");
            assertThat(names(payload)).containsExactlyInAnyOrder("userId", "email", "firstName", "lastName", "roles");
            assertThat(payload.get("userId").asString()).isEqualTo(id.toString());
            assertThat(payload.get("email").asString()).isEqualTo(email);
            assertThat(payload.get("roles").get(0).asString()).isEqualTo("LEARNER");
            Header traceparent = record.headers().lastHeader(IdentityOutboxRelay.TRACEPARENT);
            assertThat(new String(traceparent.value(), StandardCharsets.US_ASCII))
                    .matches("00-" + envelope.get("traceId").asString() + "-[0-9a-f]{16}-01");

            // A duplicate (409, rolled back) and then a marker registration: up to the marker, the topic
            // holds no second event for the first email.
            postJson("/api/v1/auth/register", Map.of("firstName", "Ada", "lastName", "Lovelace", "email", email,
                    "password", PASSWORD)).andExpect(status().isConflict());
            UUID marker = register(newEmail());
            List<ConsumerRecord<String, String>> after = recordsUntil(consumer, marker.toString());
            assertThat(after).noneMatch(r -> r.value().contains(email));
            assertThat(count("SELECT count(*) FROM outbox_event WHERE published_at IS NULL "
                    + "AND aggregate_id IN (?, ?)", id, marker)).isZero();
        }
    }

    @Test
    void onlyOneReplicaPublishesAtATime() throws Exception {
        try (Connection other = dataSource.getConnection(); Statement statement = other.createStatement()) {
            other.setAutoCommit(false);
            statement.execute("SELECT pg_advisory_xact_lock(101, 1)");

            assertThat(relay.publishPending()).isZero();

            other.rollback();
        }
    }

    private static List<String> names(JsonNode node) {
        List<String> names = new ArrayList<>();
        node.propertyNames().forEach(names::add);
        return names;
    }

    private Consumer<String, String> consumer() {
        Map<String, Object> props = KafkaTestUtils.consumerProps(broker, UUID.randomUUID().toString(), false);
        Consumer<String, String> consumer = new DefaultKafkaConsumerFactory<>(props, new StringDeserializer(),
                new StringDeserializer()).createConsumer();
        List<TopicPartition> partitions = IntStream.range(0, 3)
                .mapToObj(index -> new TopicPartition(IdentityEvents.TOPIC, index)).toList();
        consumer.assign(partitions);
        consumer.seekToEnd(partitions);
        partitions.forEach(consumer::position);
        return consumer;
    }

    /** Every record read until (and including) the first one with {@code key}. */
    private static List<ConsumerRecord<String, String>> recordsUntil(Consumer<String, String> consumer, String key) {
        List<ConsumerRecord<String, String>> seen = new ArrayList<>();
        long deadline = System.nanoTime() + Duration.ofSeconds(20).toNanos();
        while (System.nanoTime() < deadline) {
            for (ConsumerRecord<String, String> record : consumer.poll(Duration.ofMillis(250))) {
                seen.add(record);
                if (key.equals(record.key())) {
                    return seen;
                }
            }
        }
        throw new AssertionError("No Kafka record for " + key);
    }
}
