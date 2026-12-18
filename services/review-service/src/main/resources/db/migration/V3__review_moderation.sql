-- P3-RV-002: existing learner reviews are visible unless an administrator hides them.
ALTER TABLE reviews ADD COLUMN moderation_status varchar(7) NOT NULL DEFAULT 'VISIBLE'
    CHECK (moderation_status IN ('VISIBLE', 'HIDDEN'));

CREATE INDEX eligibility_projection_course_idx ON eligibility_projection (course_id);

-- NFR-017: durable history, committed atomically with each moderation change.
CREATE TABLE review_moderation_audit (
    id uuid PRIMARY KEY,
    review_id uuid NOT NULL REFERENCES reviews(id),
    actor_id uuid NOT NULL,
    previous_status varchar(7) NOT NULL CHECK (previous_status IN ('VISIBLE', 'HIDDEN')),
    new_status varchar(7) NOT NULL CHECK (new_status IN ('VISIBLE', 'HIDDEN')),
    trace_id varchar(64),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (previous_status <> new_status)
);

CREATE INDEX review_moderation_audit_review_idx ON review_moderation_audit (review_id, created_at);
