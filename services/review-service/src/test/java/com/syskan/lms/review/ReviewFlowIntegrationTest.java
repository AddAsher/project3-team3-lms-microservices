package com.syskan.lms.review;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.syskan.lms.review.support.AbstractIntegrationTest;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.clients.consumer.KafkaConsumer;
import org.apache.kafka.common.serialization.StringDeserializer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.kafka.config.KafkaListenerEndpointRegistry;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.testcontainers.kafka.KafkaContainer;
import org.testcontainers.utility.DockerImageName;
import tools.jackson.databind.json.JsonMapper;

@TestPropertySource(properties = {"lms.review.kafka.enabled=true", "lms.review.kafka.relay-delay=200"})
class ReviewFlowIntegrationTest extends AbstractIntegrationTest {
    private static final String ENROLMENTS = "lms.enrolment.events";
    private static final String REVIEWS = "lms.review.events";
    private static final KafkaContainer KAFKA = new KafkaContainer(DockerImageName.parse("apache/kafka:4.4.0"));

    static {
        KAFKA.start();
        try (Admin admin = Admin.create(Map.of("bootstrap.servers", KAFKA.getBootstrapServers()))) {
            admin.createTopics(List.of(new NewTopic(ENROLMENTS, 1, (short) 1),
                    new NewTopic(ENROLMENTS + ".DLT", 1, (short) 1),
                    new NewTopic(REVIEWS, 1, (short) 1))).all().get(30, TimeUnit.SECONDS);
        } catch (Exception ex) {
            throw new IllegalStateException("Could not create review test topics", ex);
        }
    }

    @DynamicPropertySource
    static void kafkaProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.kafka.bootstrap-servers", KAFKA::getBootstrapServers);
    }

    @AfterAll
    static void shutdownKafka(@Autowired ApplicationContext context) {
        context.getBean(KafkaListenerEndpointRegistry.class).stop();
        context.getBeansOfType(ScheduledTaskHolder.class).values()
                .forEach(holder -> holder.getScheduledTasks().forEach(ScheduledTask::cancel));
        KAFKA.stop();
    }

    @Autowired JdbcTemplate jdbc;
    @Autowired KafkaTemplate<String, String> kafka;
    @Autowired JsonMapper json;

    @Test
    void completedEnrolmentEnablesExactlyOneReviewFromItsOwner() throws Exception {
        UUID enrolment = UUID.randomUUID();
        UUID learner = UUID.randomUUID();
        UUID course = UUID.randomUUID();
        String route = "/api/v1/enrolments/" + enrolment + "/reviews";

        mockMvc.perform(submission(route, learner, 5)).andExpect(status().isForbidden());

        String event = """
                {"eventId":"%s","eventType":"EnrolmentCompleted","schemaVersion":1,"occurredAt":"%s",
                 "traceId":null,"payload":{"enrolmentId":"%s","learnerId":"%s","courseId":"%s"}}
                """.formatted(UUID.randomUUID(), Instant.now(), enrolment, learner, course);
        kafka.send(ENROLMENTS, learner.toString(), event).get(10, TimeUnit.SECONDS);
        kafka.send(ENROLMENTS, learner.toString(), event).get(10, TimeUnit.SECONDS);

        await().atMost(Duration.ofSeconds(30)).untilAsserted(() ->
                assertThat(jdbc.queryForObject("SELECT count(*) FROM eligibility_projection WHERE enrolment_id = ?",
                        Long.class, enrolment)).isEqualTo(1L));

        // What the Reviews page lists: the completed course is now there for its learner.
        mockMvc.perform(get("/api/v1/review/eligible-enrolments")
                        .with(jwt().jwt(token -> token.subject(learner.toString()))
                                .authorities(new SimpleGrantedAuthority("ROLE_LEARNER"))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(enrolment.toString()))
                .andExpect(jsonPath("$[0].courseId").value(course.toString()));

        mockMvc.perform(submission(route, UUID.randomUUID(), 5)).andExpect(status().isForbidden());
        mockMvc.perform(submission(route, learner, 6)).andExpect(status().isBadRequest());
        mockMvc.perform(submission(route, learner, 5)).andExpect(status().isCreated())
                .andExpect(jsonPath("$.courseId").value(course.toString())).andExpect(jsonPath("$.rating").value(5));
        mockMvc.perform(submission(route, learner, 4)).andExpect(status().isConflict());

        try (var consumer = new KafkaConsumer<>(Map.of("bootstrap.servers", KAFKA.getBootstrapServers(),
                "group.id", "review-flow-test", "auto.offset.reset", "earliest"),
                new StringDeserializer(), new StringDeserializer())) {
            consumer.subscribe(List.of(REVIEWS));
            await().pollInSameThread().atMost(Duration.ofSeconds(30)).until(() -> {
                for (var record : consumer.poll(Duration.ofMillis(500))) {
                    if (course.toString().equals(record.key())) {
                        var envelope = json.readTree(record.value());
                        assertThat(envelope.path("eventType").asString()).isEqualTo("ReviewCreated");
                        assertThat(envelope.path("payload").path("enrolmentId").asString())
                                .isEqualTo(enrolment.toString());
                        return true;
                    }
                }
                return false;
            });
        }
    }

    private static org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder submission(
            String route, UUID learner, int rating) {
        return post(route).with(jwt().jwt(token -> token.subject(learner.toString()))
                        .authorities(new SimpleGrantedAuthority("ROLE_LEARNER")))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"rating\":" + rating + ",\"comment\":\"Clear and helpful\"}");
    }
}
