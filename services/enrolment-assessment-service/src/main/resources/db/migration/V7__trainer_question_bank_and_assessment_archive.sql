ALTER TABLE assessments DROP CONSTRAINT IF EXISTS assessments_status_check;
ALTER TABLE assessments
    ADD CONSTRAINT assessments_status_check CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED'));

ALTER TABLE questions ADD COLUMN course_id UUID;
UPDATE questions q
SET course_id = a.course_id
FROM assessments a
WHERE q.assessment_id = a.id;
ALTER TABLE questions ADD COLUMN points INTEGER NOT NULL DEFAULT 1 CHECK (points > 0);

CREATE INDEX ix_questions_course_bank ON questions (course_id, position)
    WHERE assessment_id IS NULL;