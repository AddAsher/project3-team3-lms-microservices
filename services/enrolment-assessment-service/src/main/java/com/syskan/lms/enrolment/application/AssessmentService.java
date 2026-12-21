package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.api.dto.AssessmentRequest;
import com.syskan.lms.enrolment.api.dto.AssessmentQuestionResponse;
import com.syskan.lms.enrolment.api.dto.AssessmentResponse;
import com.syskan.lms.enrolment.api.dto.AttemptAnswerResponse;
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
import java.util.function.Supplier;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

@Service
public class AssessmentService {
    private final JdbcTemplate jdbc;
    private final JsonMapper json;
    private final OutboxWriter outbox;
    private final CourseOwnershipClient courseOwnership;
    private final TransactionTemplate transactions;

    public AssessmentService(JdbcTemplate jdbc, JsonMapper json, OutboxWriter outbox,
            CourseOwnershipClient courseOwnership, PlatformTransactionManager transactionManager) {
        this.jdbc = jdbc;
        this.json = json;
        this.outbox = outbox;
        this.courseOwnership = courseOwnership;
        this.transactions = new TransactionTemplate(transactionManager);
    }

    public List<QuestionResponse> questionBank(UUID courseId, JwtAuthenticationToken caller) {
        courseOwnership.requireOwner(courseId, caller);
        return jdbc.query("""
                SELECT id, assessment_id, position, prompt, type, options::text, correct_answers::text,
                       points, source, status
                FROM questions WHERE course_id = ? AND assessment_id IS NULL
                ORDER BY position, id
                """, (row, index) -> new QuestionResponse(
                        row.getObject("id", UUID.class),
                        row.getObject("assessment_id", UUID.class),
                        row.getInt("position"),
                        row.getString("prompt"),
                        row.getString("type"),
                        json.readValue(row.getString("options"),
                                new tools.jackson.core.type.TypeReference<List<String>>() {}),
                        json.readValue(row.getString("correct_answers"),
                                new tools.jackson.core.type.TypeReference<List<Integer>>() {}),
                        row.getInt("points"),
                        row.getString("source"),
                        row.getString("status")), courseId);
    }

    public List<QuestionResponse> createQuestionBank(UUID courseId, List<QuestionRequest> requests,
            JwtAuthenticationToken caller) {
        courseOwnership.requireOwner(courseId, caller);
        if (requests == null || requests.isEmpty()) {
            throw new BadRequestException("Add at least one question.");
        }
        return inTransaction(() -> {
            List<QuestionResponse> created = new ArrayList<>();
            for (QuestionRequest request : requests) {
                validateQuestion(request);
                int position = jdbc.queryForObject("""
                        SELECT coalesce(max(position), 0) + 1 FROM questions
                        WHERE course_id = ? AND assessment_id IS NULL
                        """, Integer.class, courseId);
                UUID questionId = UUID.randomUUID();
                String type = request.type() == null ? "SINGLE_CHOICE" : request.type();
                jdbc.update("""
                        INSERT INTO questions
                        (id, course_id, assessment_id, position, prompt, type, options, correct_answers,
                         points, source, status)
                        VALUES (?, ?, NULL, ?, ?, ?, ?::jsonb, ?::jsonb, ?, 'MANUAL', 'APPROVED')
                        """, questionId, courseId, position, request.prompt().trim(), type,
                        json.writeValueAsString(request.options()), json.writeValueAsString(request.correctAnswers()),
                        request.points() == null ? 1 : request.points());
                created.add(new QuestionResponse(questionId, null, position, request.prompt().trim(), type,
                        List.copyOf(request.options()), List.copyOf(request.correctAnswers()),
                        request.points() == null ? 1 : request.points(), "MANUAL", "APPROVED"));
            }
            return created;
        });
    }

    public void deleteQuestionBankItem(UUID questionId, JwtAuthenticationToken caller) {
        List<UUID> courseIds = jdbc.query("""
                SELECT course_id FROM questions WHERE id = ? AND assessment_id IS NULL
                """, (row, index) -> row.getObject("course_id", UUID.class), questionId);
        if (courseIds.isEmpty()) {
            Integer count = jdbc.queryForObject("""
                    SELECT count(*) FROM questions WHERE id = ? AND assessment_id IS NOT NULL
                    """, Integer.class, questionId);
            if (count > 0) throw new ConflictException("A question used by an assessment cannot be deleted");
            throw new NotFoundException("Question not found");
        }
        UUID courseId = courseIds.getFirst();
        courseOwnership.requireOwner(courseId, caller);
        transactions.executeWithoutResult(status -> {
            int deleted = jdbc.update(
                    "DELETE FROM questions WHERE id = ? AND course_id = ? AND assessment_id IS NULL",
                    questionId, courseId);
            if (deleted == 0) throw new ConflictException("A question used by an assessment cannot be deleted");
        });
    }

    public AssessmentResponse create(UUID courseId, AssessmentRequest request,
            JwtAuthenticationToken caller) {
        courseOwnership.requireOwner(courseId, caller);
        return inTransaction(() -> {
            UUID assessmentId = UUID.randomUUID();
            int passMark = request.passMark() == null ? 75 : request.passMark();
            int attemptLimit = request.attemptLimit() == null ? 1 : request.attemptLimit();
            jdbc.update("""
                    INSERT INTO assessments
                        (id, course_id, title, status, pass_mark, attempt_limit, created_by)
                    VALUES (?, ?, ?, 'DRAFT', ?, ?, ?)
                    """, assessmentId, courseId, request.title().trim(), passMark, attemptLimit, subject(caller));
            if (request.questionIds() != null) {
                int position = 1;
                for (UUID questionId : request.questionIds()) {
                    int linked = jdbc.update("""
                            UPDATE questions SET assessment_id = ?, position = ?
                            WHERE id = ? AND course_id = ? AND assessment_id IS NULL
                            """, assessmentId, position++, questionId, courseId);
                    if (linked == 0) throw new ConflictException("A selected question is not available");
                }
            }
            return getRaw(assessmentId);
        });
    }

    public List<AssessmentResponse> list(UUID courseId, JwtAuthenticationToken caller) {
        boolean learner = CourseOwnershipClient.hasRole(caller, "ROLE_LEARNER");
        if (learner) {
            requireConfirmedEnrolment(courseId, caller);
        } else if (CourseOwnershipClient.hasRole(caller, "ROLE_TRAINER")) {
            courseOwnership.requireOwner(courseId, caller);
        }
        String visibility = learner ? " AND status IN ('PUBLISHED', 'ARCHIVED')" : "";
        return jdbc.query("""
                SELECT id, course_id, title, status, pass_mark, attempt_limit, created_at, published_at
                FROM assessments WHERE course_id = ?
                """ + visibility + " ORDER BY created_at DESC",
                (row, index) -> assessment(row), courseId);
    }

    public AssessmentResponse get(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        if (CourseOwnershipClient.hasRole(caller, "ROLE_TRAINER")) {
            courseOwnership.requireOwner(assessment.courseId(), caller);
        } else if (CourseOwnershipClient.hasRole(caller, "ROLE_LEARNER")) {
            if (!List.of("PUBLISHED", "ARCHIVED").contains(assessment.status())) {
                throw new NotFoundException("Assessment not found");
            }
            requireConfirmedEnrolment(assessment.courseId(), caller);
        }
        return assessment;
    }

    private void requireConfirmedEnrolment(UUID courseId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        boolean confirmed = Boolean.TRUE.equals(jdbc.queryForObject("""
                SELECT exists(
                    SELECT 1 FROM enrolments
                    WHERE learner_id = ? AND course_id = ? AND status IN ('CONFIRMED', 'COMPLETED')
                )
                """, Boolean.class, learnerId, courseId));
        if (!confirmed) {
            throw new ForbiddenException("An active or completed enrolment is required to view assessments");
        }
    }

    private AssessmentResponse getRaw(UUID assessmentId) {
        try {
            return jdbc.queryForObject("""
                    SELECT id, course_id, title, status, pass_mark, attempt_limit, created_at, published_at
                    FROM assessments WHERE id = ?
                    """, (row, index) -> assessment(row), assessmentId);
        } catch (EmptyResultDataAccessException ex) {
            throw new NotFoundException("Assessment not found");
        }
    }

    public QuestionResponse addQuestion(UUID assessmentId, QuestionRequest request,
            JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return inTransaction(() -> {
            assessmentForUpdate(assessmentId);
            if (!"DRAFT".equals(getRaw(assessmentId).status())) {
                throw new ConflictException("Questions can only be added to a draft assessment");
            }
            validateQuestion(request);
            int position = jdbc.queryForObject(
                    "SELECT coalesce(max(position), 0) + 1 FROM questions WHERE assessment_id = ?",
                    Integer.class, assessmentId);
            UUID questionId = UUID.randomUUID();
            String type = request.type() == null ? "SINGLE_CHOICE" : request.type();
            jdbc.update("""
                    INSERT INTO questions
                    (id, course_id, assessment_id, position, prompt, type, options, correct_answers,
                     points, source, status)
                    VALUES (?, ?, ?, ?, ?, ?, ?::jsonb, ?::jsonb, ?, 'MANUAL', 'APPROVED')
                    """, questionId, assessment.courseId(), assessmentId, position, request.prompt().trim(), type,
                    json.writeValueAsString(request.options()),
                    json.writeValueAsString(request.correctAnswers()), request.points() == null ? 1 : request.points());
            return new QuestionResponse(questionId, assessmentId, position, request.prompt().trim(), type,
                    List.copyOf(request.options()), List.copyOf(request.correctAnswers()),
                    request.points() == null ? 1 : request.points(), "MANUAL", "APPROVED");
        });
    }

    public QuestionResponse approveQuestion(UUID assessmentId, UUID questionId,
            JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return inTransaction(() -> {
            assessmentForUpdate(assessmentId);
            if (!"DRAFT".equals(getRaw(assessmentId).status())) {
                throw new ConflictException("Questions can only be approved on a draft assessment");
            }
            int updated = jdbc.update("""
                    UPDATE questions SET status = 'APPROVED'
                    WHERE id = ? AND assessment_id = ? AND status = 'DRAFT'
                    """, questionId, assessmentId);
            if (updated == 0) {
                throw new ConflictException("The question is not an unapproved draft");
            }
            return questionResponse(questionId, assessmentId);
        });
    }

    public List<AssessmentQuestionResponse> questions(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = get(assessmentId, caller);
        String visibility = List.of("PUBLISHED", "ARCHIVED").contains(assessment.status())
                ? " AND status = 'APPROVED'" : "";
        return jdbc.query("""
                SELECT id, position, prompt, type, options::text, points
                FROM questions WHERE assessment_id = ?
                """ + visibility + " ORDER BY position",
                (row, index) -> new AssessmentQuestionResponse(
                        row.getObject("id", UUID.class),
                        row.getInt("position"),
                        row.getString("prompt"),
                        row.getString("type"),
                        json.readValue(row.getString("options"),
                                new tools.jackson.core.type.TypeReference<List<String>>() {}),
                        row.getInt("points")),
                assessmentId);
    }

    public List<QuestionResponse> reviewQuestions(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return jdbc.query("""
                SELECT id, assessment_id, position, prompt, type, options::text, correct_answers::text,
                       points, source, status
                FROM questions WHERE assessment_id = ? ORDER BY position
                """, (row, index) -> new QuestionResponse(
                        row.getObject("id", UUID.class), row.getObject("assessment_id", UUID.class),
                        row.getInt("position"), row.getString("prompt"), row.getString("type"),
                        json.readValue(row.getString("options"),
                                new tools.jackson.core.type.TypeReference<List<String>>() {}),
                        json.readValue(row.getString("correct_answers"),
                                new tools.jackson.core.type.TypeReference<List<Integer>>() {}),
                        row.getInt("points"), row.getString("source"), row.getString("status")),
                assessmentId);
    }

    public AssessmentResponse publish(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return inTransaction(() -> {
            assessmentForUpdate(assessmentId);
            if (!"DRAFT".equals(getRaw(assessmentId).status())) {
                throw new ConflictException("Only a draft assessment can be published");
            }
            int pendingAiQuestions = jdbc.queryForObject("""
                    SELECT count(*) FROM questions
                    WHERE assessment_id = ? AND source = 'AI_DRAFT' AND status = 'DRAFT'
                    """, Integer.class, assessmentId);
            if (pendingAiQuestions > 0) {
                throw new BadRequestException(
                        "Review and approve every AI-drafted question before publishing");
            }
            int count = jdbc.queryForObject("""
                    SELECT count(*) FROM questions
                    WHERE assessment_id = ? AND status = 'APPROVED'
                    """, Integer.class, assessmentId);
            if (count == 0) throw new BadRequestException("An assessment needs at least one approved question");
            jdbc.update("""
                    UPDATE assessments SET status = 'PUBLISHED', published_at = now(), updated_at = now(), version = version + 1
                    WHERE id = ? AND status = 'DRAFT'
                    """, assessmentId);
            return getRaw(assessmentId);
        });
    }

    public AssessmentResponse archive(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return inTransaction(() -> {
            assessmentForUpdate(assessmentId);
            if (!"PUBLISHED".equals(getRaw(assessmentId).status())) {
                throw new ConflictException("Only a published assessment can be archived");
            }
            jdbc.update("""
                    UPDATE assessments SET status = 'ARCHIVED', updated_at = now(), version = version + 1
                    WHERE id = ? AND status = 'PUBLISHED'
                    """, assessmentId);
            return getRaw(assessmentId);
        });
    }

    public void deleteDraft(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        transactions.executeWithoutResult(status -> {
            assessmentForUpdate(assessmentId);
            if (!"DRAFT".equals(getRaw(assessmentId).status())) {
                throw new ConflictException("Only a draft assessment can be deleted");
            }
            jdbc.update("UPDATE questions SET assessment_id = NULL WHERE assessment_id = ?", assessmentId);
            int deleted = jdbc.update("DELETE FROM assessments WHERE id = ? AND status = 'DRAFT'", assessmentId);
            if (deleted == 0) throw new ConflictException("Only a draft assessment can be deleted");
        });
    }

    @Transactional
    public AttemptResponse submit(UUID assessmentId, AttemptRequest request,
            JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        AssessmentResponse assessment = getRaw(assessmentId);
        if (!"PUBLISHED".equals(assessment.status())) {
            throw new BadRequestException("Only published assessments accept attempts");
        }
        Integer attemptLimit = jdbc.queryForObject("""
                SELECT attempt_limit FROM assessments WHERE id = ? AND status = 'PUBLISHED' FOR UPDATE
                """, Integer.class, assessmentId);
        if (attemptLimit == null) throw new NotFoundException("Assessment not found");
        UUID enrolmentId = confirmedEnrolmentId(learnerId, assessment.courseId());
        if (enrolmentId == null) {
            throw new ForbiddenException("An active or completed enrolment is required");
        }
        Integer prior = jdbc.queryForObject("""
                SELECT count(*) FROM assessment_attempts
                WHERE assessment_id = ? AND learner_id = ?
                """, Integer.class, assessmentId, learnerId);
        if (prior >= attemptLimit) throw new ConflictException("The attempt limit has been reached");

        List<QuestionRow> questions = jdbc.query("""
                SELECT id, correct_answers::text, type, options::text, points FROM questions
                WHERE assessment_id = ? AND status = 'APPROVED' ORDER BY position
                """, (row, index) -> new QuestionRow(
                        row.getObject("id", UUID.class),
                        row.getString("correct_answers"),
                        row.getString("type"),
                        json.readValue(row.getString("options"),
                                new tools.jackson.core.type.TypeReference<List<String>>() {}),
                        row.getInt("points")),
                assessmentId);
        if (questions.isEmpty()) throw new BadRequestException("The assessment has no questions");
        if (request.answers().size() != questions.size()) {
            throw new BadRequestException("Submit exactly one answer for every question");
        }

        Map<UUID, List<Integer>> answers = new java.util.HashMap<>();
        for (AttemptRequest.AnswerRequest answer : request.answers()) {
            if (answer.questionId() == null || answer.selectedOptions() == null
                    || answer.selectedOptions().isEmpty()
                    || answers.put(answer.questionId(), answer.selectedOptions()) != null) {
                throw new BadRequestException("Submit each assessment question once");
            }
        }
        int score = 0;
        int maximum = questions.stream().mapToInt(QuestionRow::points).sum();
        List<Map<String, Object>> storedAnswers = new ArrayList<>();
        for (QuestionRow question : questions) {
            List<Integer> submitted = answers.remove(question.id());
            if (submitted == null) throw new BadRequestException("Submit exactly one answer for every question");
            if (submitted.stream().anyMatch(option -> option == null || option < 0 || option >= question.options().size())
                    || submitted.stream().distinct().count() != submitted.size()
                    || (!"MULTI_CHOICE".equals(question.type()) && submitted.size() != 1)) {
                throw new BadRequestException("Submitted options do not match the question");
            }
            List<Integer> correct = json.readValue(question.correctAnswers(), new tools.jackson.core.type.TypeReference<List<Integer>>() {});
            boolean passedQuestion = submitted.size() == correct.size()
                    && new java.util.HashSet<>(submitted).equals(new java.util.HashSet<>(correct));
            int pointsAwarded = passedQuestion ? question.points() : 0;
            score += pointsAwarded;
            storedAnswers.add(Map.of("questionId", question.id(), "selectedOptions", submitted,
                    "correctAnswers", correct, "correct", passedQuestion, "pointsAwarded", pointsAwarded));
        }
        if (!answers.isEmpty()) throw new BadRequestException("An answer refers to a question outside this assessment");

        UUID attemptId = UUID.randomUUID();
        int passMark = jdbc.queryForObject("SELECT pass_mark FROM assessments WHERE id = ?",
                Integer.class, assessmentId);
        boolean passed = maximum > 0 && (long) score * 100 / maximum >= passMark;
        jdbc.update("""
                INSERT INTO assessment_attempts
                (id, assessment_id, enrolment_id, learner_id, attempt_number, score, maximum_score, passed, answers)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb)
                """, attemptId, assessmentId, enrolmentId, learnerId, prior + 1, score, maximum, passed,
                json.writeValueAsString(storedAnswers));
        outbox.append("AssessmentAttempt", attemptId, "AssessmentGraded", 1, learnerId.toString(),
                Map.of("attemptId", attemptId, "assessmentId", assessmentId, "learnerId", learnerId,
                        "score", score, "maximumScore", maximum, "passed", passed));
        return new AttemptResponse(attemptId, assessmentId, learnerId, prior + 1, score, maximum, passed,
                Instant.now(), answers(json.writeValueAsString(storedAnswers)));
    }

    @Transactional(readOnly = true)
    public List<AttemptResponse> attempts(UUID assessmentId, JwtAuthenticationToken caller) {
        UUID learnerId = subject(caller);
        AssessmentResponse assessment = getRaw(assessmentId);
        requireConfirmedEnrolment(assessment.courseId(), caller);
        return jdbc.query("""
                SELECT id, assessment_id, learner_id, attempt_number, score, maximum_score, passed,
                       submitted_at, answers::text
                FROM assessment_attempts
                WHERE assessment_id = ? AND learner_id = ? ORDER BY submitted_at
                """, (row, index) -> attempt(row),
                assessmentId, learnerId);
    }

    public List<AttemptResponse> trainerResults(UUID assessmentId, JwtAuthenticationToken caller) {
        AssessmentResponse assessment = getRaw(assessmentId);
        courseOwnership.requireOwner(assessment.courseId(), caller);
        return jdbc.query("""
                SELECT id, assessment_id, learner_id, attempt_number, score, maximum_score, passed,
                       submitted_at, answers::text
                FROM assessment_attempts WHERE assessment_id = ? ORDER BY submitted_at
                """, (row, index) -> attempt(row), assessmentId);
    }

    private QuestionResponse questionResponse(UUID questionId, UUID assessmentId) {
        return jdbc.queryForObject("""
                SELECT id, assessment_id, position, prompt, type, options::text, correct_answers::text,
                       points, source, status
                FROM questions WHERE id = ? AND assessment_id = ?
                """, (row, index) -> new QuestionResponse(
                        row.getObject("id", UUID.class), row.getObject("assessment_id", UUID.class),
                        row.getInt("position"), row.getString("prompt"), row.getString("type"),
                        json.readValue(row.getString("options"),
                                new tools.jackson.core.type.TypeReference<List<String>>() {}),
                        json.readValue(row.getString("correct_answers"),
                                new tools.jackson.core.type.TypeReference<List<Integer>>() {}),
                        row.getInt("points"), row.getString("source"), row.getString("status")),
                questionId, assessmentId);
    }

    private AssessmentResponse assessmentForUpdate(UUID assessmentId) {
        try {
            return jdbc.queryForObject("""
                    SELECT id, course_id, title, status, pass_mark, attempt_limit, created_at, published_at
                    FROM assessments WHERE id = ? FOR UPDATE
                    """, (row, index) -> assessment(row), assessmentId);
        } catch (EmptyResultDataAccessException ex) {
            throw new NotFoundException("Assessment not found");
        }
    }

    private <T> T inTransaction(Supplier<T> operation) {
        return transactions.execute(status -> operation.get());
    }

    private AttemptResponse attempt(java.sql.ResultSet row) throws java.sql.SQLException {
        return new AttemptResponse(
                row.getObject("id", UUID.class),
                row.getObject("assessment_id", UUID.class),
                row.getObject("learner_id", UUID.class),
                row.getInt("attempt_number"),
                row.getInt("score"),
                row.getInt("maximum_score"),
                row.getBoolean("passed"),
                instant(row.getTimestamp("submitted_at")),
                answers(row.getString("answers")));
    }

    private List<AttemptAnswerResponse> answers(String storedAnswers) {
        List<StoredAnswer> rows = json.readValue(storedAnswers,
                new tools.jackson.core.type.TypeReference<List<StoredAnswer>>() {});
        return rows.stream().map(row -> new AttemptAnswerResponse(row.questionId(), row.selectedOptions(),
                row.correctAnswers() == null ? List.of() : row.correctAnswers(), Boolean.TRUE.equals(row.correct()),
                row.pointsAwarded()))
                .toList();
    }

    private UUID confirmedEnrolmentId(UUID learnerId, UUID courseId) {
        List<UUID> enrolments = jdbc.query("""
                SELECT id FROM enrolments
                WHERE learner_id = ? AND course_id = ? AND status IN ('CONFIRMED', 'COMPLETED')
                ORDER BY requested_at DESC LIMIT 1
                """, (row, index) -> row.getObject("id", UUID.class), learnerId, courseId);
        return enrolments.isEmpty() ? null : enrolments.getFirst();
    }

    private static void validateQuestion(QuestionRequest request) {
        if (request.options() == null || request.options().size() < 2
                || request.correctAnswers() == null || request.correctAnswers().isEmpty()) {
            throw new BadRequestException("A question needs options and at least one correct answer");
        }
        if (request.options().stream().anyMatch(option -> option == null || option.isBlank())
                || request.options().stream().map(option -> option.strip().toLowerCase(java.util.Locale.ROOT))
                        .distinct().count() != request.options().size()) {
            throw new BadRequestException("Question options must be non-blank and distinct");
        }
        for (Integer answer : request.correctAnswers()) {
            if (answer == null || answer < 0 || answer >= request.options().size()) {
                throw new BadRequestException("Correct answers must refer to available options");
            }
        }
        if (request.correctAnswers().stream().distinct().count() != request.correctAnswers().size()) {
            throw new BadRequestException("Correct answers must not contain duplicates");
        }
        String type = request.type() == null ? "SINGLE_CHOICE" : request.type();
        if (("SINGLE_CHOICE".equals(type) && request.correctAnswers().size() != 1)
                || ("TRUE_FALSE".equals(type)
                        && (request.options().size() != 2 || request.correctAnswers().size() != 1))) {
            throw new BadRequestException("Question answer count does not match its type");
        }
    }

    private AssessmentResponse assessment(java.sql.ResultSet row) throws java.sql.SQLException {
        return new AssessmentResponse(row.getObject("id", UUID.class),
                row.getObject("course_id", UUID.class), row.getString("title"),
                row.getString("status"), row.getInt("pass_mark"),
                row.getInt("attempt_limit"),
                instant(row.getTimestamp("created_at")),
                instant(row.getTimestamp("published_at")));
    }

    private static Instant instant(java.sql.Timestamp timestamp) {
        return timestamp == null ? null : timestamp.toInstant();
    }

    private static UUID subject(JwtAuthenticationToken caller) {
        return UUID.fromString(caller.getToken().getSubject());
    }

    private record QuestionRow(UUID id, String correctAnswers, String type, List<String> options, int points) {}

    private record StoredAnswer(UUID questionId, List<Integer> selectedOptions,
            List<Integer> correctAnswers, Boolean correct, int pointsAwarded) {}
}
