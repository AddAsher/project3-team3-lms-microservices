-- Notifications created from other services' Kafka events (HLD Flow C, §4.7).

-- New types. ENROLLMENT stays "enrolment confirmed" only: the dashboard summary counts it.
ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check CHECK (type IN
    ('ENROLLMENT', 'ENROLLMENT_REJECTED', 'ASSESSMENT', 'COURSE_COMPLETION', 'COURSE_ARCHIVED', 'REVIEW', 'ACCOUNT'));

-- Kafka delivers at least once: an event id already here is skipped.
CREATE TABLE processed_events (
    event_id uuid PRIMARY KEY,
    event_type varchar(100) NOT NULL,
    processed_at timestamptz NOT NULL DEFAULT now()
);

-- Who to notify about a course. ReviewCreated and CourseArchived don't name the recipients, and this service
-- never reads another service's database, so it keeps its own copy from the course and enrolment events.
CREATE TABLE course_trainer (
    course_id uuid PRIMARY KEY,
    trainer_id uuid NOT NULL
);

-- Learners currently taking a course (confirmed, not yet completed or withdrawn).
CREATE TABLE course_learner (
    course_id uuid NOT NULL,
    learner_id uuid NOT NULL,
    PRIMARY KEY (course_id, learner_id)
);
