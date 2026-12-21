package com.syskan.lms.enrolment.application;

import com.syskan.lms.enrolment.common.ConflictException;
import com.syskan.lms.enrolment.common.NotFoundException;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

@Repository
public class QuizDraftStorage {
    private final JdbcTemplate jdbc;
    private final JsonMapper json;

    public QuizDraftStorage(JdbcTemplate jdbc, JsonMapper json) {
        this.jdbc = jdbc;
        this.json = json;
    }

    public UUID draftCourseId(UUID assessmentId) {
        return draftCourseId(assessmentId, false);
    }

    @Transactional
    public List<SavedQuestion> save(UUID assessmentId, UUID courseId, List<QuizDraftGenerator.Draft> drafts) {
        if (!courseId.equals(draftCourseId(assessmentId, true))) {
            throw new ConflictException("The assessment course changed during drafting");
        }
        int position = jdbc.queryForObject(
                "SELECT coalesce(max(position), 0) FROM questions WHERE assessment_id = ?",
                Integer.class, assessmentId);
        List<SavedQuestion> saved = new ArrayList<>();
        for (var draft : drafts) {
            UUID id = UUID.randomUUID();
            jdbc.update("""
                    INSERT INTO questions
                    (id, course_id, assessment_id, position, prompt, type, options, correct_answers, source, status)
                    VALUES (?, ?, ?, ?, ?, 'SINGLE_CHOICE', ?::jsonb, ?::jsonb, 'AI_DRAFT', 'DRAFT')
                    """, id, courseId, assessmentId, ++position, draft.prompt(),
                    json.writeValueAsString(draft.options()), json.writeValueAsString(List.of(draft.correctIndex())));
            saved.add(new SavedQuestion(id, position, draft.prompt(), draft.options(), draft.correctIndex(),
                    "AI_DRAFT", "DRAFT"));
        }
        return List.copyOf(saved);
    }

    private UUID draftCourseId(UUID assessmentId, boolean lock) {
        var assessments = jdbc.query(
                "SELECT course_id, status FROM assessments WHERE id = ?" + (lock ? " FOR UPDATE" : ""),
                (row, index) -> new Assessment(row.getObject("course_id", UUID.class), row.getString("status")),
                assessmentId);
        if (assessments.isEmpty()) {
            throw new NotFoundException("Assessment not found");
        }
        Assessment assessment = assessments.getFirst();
        if (!"DRAFT".equals(assessment.status())) {
            throw new ConflictException("Questions can only be drafted for a draft assessment");
        }
        return assessment.courseId();
    }

    private record Assessment(UUID courseId, String status) {}
    public record SavedQuestion(UUID id, int position, String prompt, List<String> options,
            int correctIndex, String source, String status) {}
}
