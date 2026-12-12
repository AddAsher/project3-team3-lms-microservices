-- Data content-service needs for its access rules (HLD §4.9), kept locally so no
-- synchronous call to another service is needed.
--
-- Both are filled from Kafka events (consumers come later):
--   course_ref.trainer_id   <- lms.course.events (needs trainerId in the payload; open question for M2)
--   course_enrolment        <- lms.enrolment.events (proposed; open question for M4)

-- Owner of the course: only this trainer (or an ADMIN) may author its content.
ALTER TABLE course_ref ADD COLUMN trainer_id UUID;

-- Local projection of enrolments. A learner may read content when status is
-- CONFIRMED or COMPLETED. No FK to course_ref: events may arrive in any order.
CREATE TABLE course_enrolment (
    course_id   UUID        NOT NULL,
    learner_id  UUID        NOT NULL,
    status      VARCHAR(20) NOT NULL CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'COMPLETED')),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (course_id, learner_id)
);
