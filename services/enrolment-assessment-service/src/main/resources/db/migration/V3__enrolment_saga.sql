ALTER TABLE assessments
    ADD COLUMN pass_mark integer NOT NULL DEFAULT 75
        CONSTRAINT ck_assessment_pass_mark CHECK (pass_mark BETWEEN 0 AND 100),
    ADD COLUMN attempt_limit integer NOT NULL DEFAULT 1
        CONSTRAINT ck_assessment_attempt_limit CHECK (attempt_limit > 0),
    ADD COLUMN created_by UUID,
    ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    ADD COLUMN version bigint NOT NULL DEFAULT 0;

CREATE TABLE enrolments (
    id UUID PRIMARY KEY,
    learner_id UUID NOT NULL,
    course_id UUID NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'COMPLETED')),
    rejection_reason TEXT,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    version bigint NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX uk_enrolment_learner_course_pending_confirmed_completed
    ON enrolments (learner_id, course_id)
    WHERE status IN ('PENDING', 'CONFIRMED', 'COMPLETED');

CREATE INDEX ix_enrolments_learner ON enrolments (learner_id);
CREATE INDEX ix_enrolments_course ON enrolments (course_id);

CREATE TABLE saga_state (
    saga_id UUID PRIMARY KEY,
    enrolment_id UUID NOT NULL UNIQUE REFERENCES enrolments(id),
    step VARCHAR(30) NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('STARTED', 'VALIDATING', 'COMPENSATING', 'COMPLETED', 'COMPENSATED', 'FAILED')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    version bigint NOT NULL DEFAULT 0
);

CREATE TABLE outbox_event (
    id UUID PRIMARY KEY,
    aggregate_type VARCHAR(50) NOT NULL,
    aggregate_id UUID NOT NULL,
    event_type VARCHAR(100) NOT NULL,
    event_key VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ
);
