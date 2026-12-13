package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptRequest;
import com.syskan.lms.enrolment.api.dto.AttemptResponse;
import com.syskan.lms.enrolment.api.dto.QuestionRequest;
import com.syskan.lms.enrolment.api.dto.QuestionResponse;
import com.syskan.lms.enrolment.common.BadRequestException;
import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.ForbiddenException;
import com.syskan.lms.enrolment.common.NotFoundException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Service
public class AssessmentService {
    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final OutboxWriter outbox;

    public AssessmentService(JdbcTemplate jdbc, JsonMapper json, OutboxWriter outbox) {
        this.jdbc = jdbc;
        this.json = json;
        this.outbox = outbox;
    }

    @Transactional
    public AssessmentResponse create(UUID courseId, AssessmentRequest request,
            JwtAuthenticationToken caller) {
        UUID assessmentId = UUID.randomUUID();
        int passMark = request.passMark() == null ? 75 : request.passMark();
        int attemptLimit = request.attemptLimit() == null ? 1 : request.attemptLimit();
        jdbc.update("""
                INSERT INTO assessments
                    (id, course_id, title, status, pass_mark, attempt_limit, created_by)
                VALUES (?, ?, ?, 'DRAFT', ?, ?, ?)
                """, assessmentId, courseId, request.title().trim(), passMark, attemptLimit, subject(caller));
        if (request.questionIds() != null) {
            for (UUID questionId : request.questionIds()) {
                int linked = jdbc.update("""
                        UPDATE questions SET assessment_id = ? WHERE id = ? AND assessment_id IS NULL
                        """, assessmentId, questionId);
                if (linked == 0) throw new ConflictException("A selected question is not available");
            }
        }
        return get(assessmentId);
    }

    @Transactional(readOnly = true)
    public List<AssessmentResponse> list(UUID courseId) {
        return jdbc.query("""
                SELECT id, course_id, title, status, pass_mark, created_at, published_at
                FROM assessments WHERE course_id = ? ORDER BY created_at DESC
                """, (row, index) -> assessment(row), courseId);
    }

    @Transactional(readOnly = true)
    public AssessmentResponse get(UUID assessmentId) {
        try {
            return jdbc.queryForObject("""
                    SELECT id, course_id, title, status, pass_mark, created_at, published_at
                    FROM assessments WHERE id = ?
                    """, (row, index) -> assessment(row), assessmentId);
        } catch (EmptyResultDataAccessException ex) {
            throw new NotFoundException("Assessment not found");
        }
    }

    @Transactional
    public QuestionResponse addQuestion(UUID assessmentId, QuestionRequest request) {
            AssessmentResponse assessment = get(assessmentId);
            if (!"DRAFT".equals(assessment.status())) {
                throw new ConflictException("Questions can only be added to a draft assessment");
            }
            if (request.correctAnswers().isEmpty()) {
                throw new BadRequestException("A question needs at least one correct answer");
            }
            for (Integer answer : request.correctAnswers()) {
                if (answer == null || answer < 0 || answer >= request.options().size()) {
                    throw new BadRequestException("Correct answers must refer to available options");
                }
            }
            if (request.correctAnswers().stream().distinct().count() != request.correctAnswers().size()) {
                throw new BadRequestException("Correct answers must not contain duplicates");
            }
            int position = jdbc.queryForObject(
                    "SELECT coalesce(max(position), 0) + 1 FROM questions WHERE assessment_id = ?",
                    Integer.class, assessmentId);
            UUID questionId = UUID.randomUUID();
            String type = request.type() == null ? "SINGLE_CHOICE" : request.type();
            jdbc.update("""
                    INSERT INTO questions
                    (id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                    VALUES (?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, 'MANUAL', 'APPROVED')
                    """, questionId, assessmentId, position, request.prompt().trim(), type,
                    json.writeValueAsString(request.options()),
                    json.writeValueAsString(request.correctAnswers()));
            return new QuestionResponse(questionId, assessmentId, position, request.prompt().trim(), type,
                    List.copyOf(request.options()), List.copyOf(request.correctAnswers()), "MANUAL", "APPROVED");
    }

    @Transactional
    public QuestionResponse approveQuestion(UUID assessmentId, UUID questionId) {
            AssessmentResponse assessment = get(assessmentId);
            if (!"DRAFT".equals(assessment.status())) {
                throw new ConflictException("Questions can only be approved on a draft assessment");
            }
            int updated = jdbc.update("""
                    UPDATE questions SET status = 'APPROVED'
                    WHERE id = ? AND assessment_id = ? AND status = 'DRAFT'
                    """, questionId, assessmentId);
            if (updated == 0) {
                throw new ConflictException("The question is not an unapproved draft");
            }
            return jdbc.queryForObject("""
                    SELECT id, assessment_id, position, prompt, type, options::text, correct_answers::text,
                           source, status
                    FROM questions WHERE id = ? AND assessment_id = ?
                    """, (row, index) -> new QuestionResponse(
                            row.getObject("id", UUID.class),
                            row.getObject("assessment_id", UUID.class),
                            row.getInt("position"),
                            row.getString("prompt"),
                            row.getString("type"),
                            json.readValue(row.getString("options"), new tools.jackson.core.type.TypeReference<List<String>>() {}),
                            json.readValue(row.getString("correct_answers"), new tools.jackson.core.type.TypeReference<List<Integer>>() {}),
                            row.getString("source"),
                            row.getString("status")),
                    questionId, assessmentId);
    }

    @Transactional
    public AssessmentResponse publish(UUID assessmentId) {
        int count = jdbc.queryForObject("""
                SELECT count(*) FROM questions
                WHERE assessment_id = ? AND status = 'APPROVED'
                """,
                Integer.class, assessmentId);
        if (count == 0) throw new BadRequestException("An assessment needs at least one approved question");
        int updated = jdbc.update("""
                UPDATE assessments SET status = 'PUBLISHED', published_at = now(), updated_at = now(), version = version + 1
                WHERE id = ? AND status = 'DRAFT'
                """, assessmentId);
        if (updated == 0) throw new ConflictException("Only a draft assessment can be published");
        return get(assessmentId);
    }

    @Transactional
    public AttemptResponse submit(UUID assessmentId, AttemptRequest request,
            JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        AssessmentResponse assessment = get(assessmentId);
        if (!"PUBLISHED".equals(assessment.status())) {
            throw new BadRequestException("Only published assessments accept attempts");
        }
        if (!hasConfirmedEnrolment(learnerId, assessment.courseId())) {
            throw new ForbiddenException("A confirmed enrolment is required");
        }
        Integer attemptLimit = jdbc.queryForObject("""
                SELECT attempt_limit FROM assessments WHERE id = ?
                """, Integer.class, assessmentId);
        Integer prior = jdbc.queryForObject("""
                SELECT count(*) FROM assessment_attempts
                WHERE assessment_id = ? AND learner_id = ?
                """, Integer.class, assessmentId, learnerId);
        if (prior >= attemptLimit) throw new ConflictException("The attempt limit has been reached");

        List<QuestionRow> questions = jdbc.query("""
                SELECT id, correct_answers FROM questions
                WHERE assessment_id = ? ORDER BY position
                """, (row, index) -> new QuestionRow(row.getObject("id", UUID.class),
                        row.getString("correct_answers")), assessmentId);
        if (questions.isEmpty()) throw new BadRequestException("The assessment has no questions");
        if (request.answers().size() != questions.size()) {
            throw new BadRequestException("Submit exactly one answer for every question");
        }

        Map<UUID, List<Integer>> answers = new java.util.HashMap<>();
        for (AttemptRequest.AnswerRequest answer : request.answers()) {
            if (answer.questionId() == null || answers.put(answer.questionId(), answer.selectedOptions()) != null) {
                throw new BadRequestException("Submit each assessment question once");
            }
        }
        int score = 0;
        int maximum = questions.size();
        List<Map<String, Object>> storedAnswers = new ArrayList<>();
        for (QuestionRow question : questions) {
            List<Integer> submitted = answers.remove(question.id());
            if (submitted == null) throw new BadRequestException("Submit exactly one answer for every question");
            List<Integer> correct = json.readValue(question.correctAnswers(), new tools.jackson.core.type.TypeReference<List<Integer>>() {});
            boolean passedQuestion = submitted.size() == correct.size()
                    && new java.util.HashSet<>(submitted).equals(new java.util.HashSet<>(correct));
            if (passedQuestion) score++;
            storedAnswers.add(Map.of("questionId", question.id(), "selectedOptions", submitted,
                    "correct", passedQuestion));
        }
        if (!answers.isEmpty()) throw new BadRequestException("An answer refers to a question outside this assessment");

        UUID attemptId = UUID.randomUUID();
        int passMark = jdbc.queryForObject("SELECT pass_mark FROM assessments WHERE id = ?",
                Integer.class, assessmentId);
        boolean passed = maximum > 0 && score * 100 / maximum >= passMark;
        jdbc.update("""
                INSERT INTO assessment_attempts
                (id, assessment_id, learner_id, attempt_number, score, maximum_score, passed, answers)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?::jsonb)
                """, attemptId, assessmentId, learnerId, prior + 1, score, maximum, passed,
                json.writeValueAsString(storedAnswers));
        outbox.append("AssessmentAttempt", attemptId, "AssessmentGraded", 1, learnerId.toString(),
                Map.of("attemptId", attemptId, "assessmentId", assessmentId, "learnerId", learnerId,
                        "score", score, "maximumScore", maximum, "passed", passed));
        return new AttemptResponse(attemptId, assessmentId, learnerId, prior + 1, score, maximum, passed,
                Instant.now());
    }

    @Transactional(readOnly = true)
    public List<AttemptResponse> attempts(UUID assessmentId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        return jdbc.query("""
                SELECT id, assessment_id, learner_id, attempt_number, score, maximum_score, passed, submitted_at
                FROM assessment_attempts
                WHERE assessment_id = ? AND learner_id = ? ORDER BY submitted_at
                """, (row, index) -> new AttemptResponse(
                        row.getObject("id", UUID.class),
                        row.getObject("assessment_id", UUID.class),
                        row.getObject("learner_id", UUID.class),
                        row.getInt("attempt_number"),
                        row.getInt("score"),
                        row.getInt("maximum_score"),
                        row.getBoolean("passed"),
                        instant(row.getTimestamp("submitted_at"))),
                assessmentId, learnerId);
    }

    private boolean hasConfirmedEnrolment(UUID learnerId, UUID courseId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT exists(SELECT 1 FROM enrolments
                              WHERE learner_id = ? AND course_id = ? AND status = 'CONFIRMED')
                """, Boolean.class, learnerId, courseId));
    }

    private AssessmentResponse assessment(java.sql.ResultSet row) throws java.sql.SQLException {
        return new AssessmentResponse(row.getObject("id", UUID.class),
                row.getObject("course_id", UUID.class), row.getString("title"),
                row.getString("status"), row.getInt("pass_mark"),
                instant(row.getTimestamp("created_at")),
                instant(row.getTimestamp("published_at")));
    }

    private static Instant instant(java.sql.Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant();
    }

    private static UUID subject(JwtAuthenticationToken caller) {
        return UUID.fromString(caller.getToken().getSubject());
    }

    private record QuestionRow(UUID id, String correctAnswers) {}
}
