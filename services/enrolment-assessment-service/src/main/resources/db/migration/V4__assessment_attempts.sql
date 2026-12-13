ALTER TABLE assessments
    ADD COLUMN published_at TIMESTAMPTZ;

CREATE TABLE assessment_attempts (
    id UUID PRIMARY KEY,
    assessment_id UUID NOT NULL REFERENCES assessments(id),
    enrolment_id UUID REFERENCES enrolments(id),
    learner_id UUID NOT NULL,
    attempt_number integer NOT NULL CHECK (attempt_number > 0),
    score integer NOT NULL,
    maximum_score integer NOT NULL,
    passed boolean NOT NULL,
    answers JSONB NOT NULL,
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (assessment_id, learner_id, attempt_number)
);

CREATE INDEX ix_assessment_attempts_assessment ON assessment_attempts (assessment_id);
CREATE INDEX ix_assessment_attempts_learner ON assessment_attempts (learner_id);
