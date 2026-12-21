CREATE TABLE processed_event (
    event_id UUID PRIMARY KEY,
    event_type VARCHAR(100) NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE archived_course (
    course_id UUID PRIMARY KEY,
    archived_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
