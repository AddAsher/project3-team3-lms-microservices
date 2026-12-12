package com.syskan.lms.course.application;

import com.syskan.lms.course.domain.Course;
import com.syskan.lms.course.infrastructure.CourseRepository;
import java.time.Instant;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Service
public class CourseValidationService {
    private final CourseRepository courses;
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public CourseValidationService(CourseRepository courses, JdbcTemplate jdbc, JsonMapper json) {
        this.courses = courses;
        this.jdbc = jdbc;
        this.json = json;
    }

    @Transactional
    public Reply validate(String key, String value) {
        JsonNode command;
        try {
            command = json.readTree(value);
        } catch (tools.jackson.core.JacksonException ex) {
            throw new IllegalArgumentException("Malformed course validation command", ex);
        }
        if (!"ValidateCourse".equals(command.path("eventType").asText())
                || !command.path("schemaVersion").isIntegralNumber()
                || command.path("schemaVersion").asInt() != 1) {
            throw new IllegalArgumentException("Unsupported course validation command");
        }

        UUID commandId = UUID.fromString(command.path("eventId").asText(""));
        JsonNode payload = command.path("payload");
        UUID enrolmentId = UUID.fromString(payload.path("enrolmentId").asText(""));
        UUID courseId = UUID.fromString(payload.path("courseId").asText(""));
        if (!enrolmentId.toString().equals(key)) {
            throw new IllegalArgumentException("The Kafka key must match enrolmentId");
        }

        String reason = courses.findById(courseId)
                .map(course -> course.getStatus() == Course.Status.PUBLISHED ? "" : "COURSE_NOT_PUBLISHED")
                .orElse("COURSE_NOT_FOUND");
        boolean valid = reason.isEmpty();
        ReplyPayload replyPayload = new ReplyPayload(enrolmentId, courseId, valid, reason);
        ReplyEnvelope envelope = new ReplyEnvelope(UUID.randomUUID(),
                valid ? "CourseValidated" : "CourseRejected", 1, Instant.now(),
                command.path("traceId").asText(null), replyPayload);

        jdbc.update("""
                INSERT INTO course_validation_replies (command_id, reply)
                VALUES (?, ?::jsonb) ON CONFLICT (command_id) DO NOTHING
                """, commandId, json.writeValueAsString(envelope));
        String durableReply = jdbc.queryForObject(
                "SELECT reply::text FROM course_validation_replies WHERE command_id = ?", String.class, commandId);
        return new Reply(key, durableReply);
    }

    public record Reply(String key, String value) {}
    private record ReplyPayload(UUID enrolmentId, UUID courseId, boolean valid, String reason) {}
    private record ReplyEnvelope(UUID eventId, String eventType, int schemaVersion,
            Instant occurredAt, String traceId, ReplyPayload payload) {}
}
