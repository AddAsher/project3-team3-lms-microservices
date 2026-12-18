CREATE TABLE eligibility_projection (
    enrolment_id uuid PRIMARY KEY,
    learner_id uuid NOT NULL,
    course_id uuid NOT NULL,
    completed_at timestamptz NOT NULL
);

CREATE TABLE reviews (
    id uuid PRIMARY KEY,
    enrolment_id uuid NOT NULL UNIQUE REFERENCES eligibility_projection(enrolment_id),
    rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment varchar(2000) NOT NULL,
    created_at timestamptz NOT NULL
);

CREATE TABLE review_outbox (
    id uuid PRIMARY KEY,
    course_id uuid NOT NULL,
    body jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX review_outbox_pending_order ON review_outbox (created_at, id);
