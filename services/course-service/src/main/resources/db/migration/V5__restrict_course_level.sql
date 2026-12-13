-- Existing courses accepted arbitrary labels. Preserve recognized levels and give legacy labels
-- a supported default without deleting or unpublishing any course.
UPDATE courses
SET level = CASE
    WHEN upper(btrim(level)) IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED') THEN upper(btrim(level))
    ELSE 'BEGINNER'
END
WHERE level NOT IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED');

ALTER TABLE courses ADD CONSTRAINT courses_level_check
    CHECK (level IN ('BEGINNER', 'INTERMEDIATE', 'ADVANCED'));
