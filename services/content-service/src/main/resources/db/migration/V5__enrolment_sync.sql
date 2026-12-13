-- course_enrolment is now filled by the enrolment-events consumer (lms.enrolment.events).
--
-- * enrolment_id: the enrolment in enrolment-assessment-service, for tracing an access decision
--   back to it. NULL for rows written before this consumer existed.
-- * synced_at: occurredAt of the last event applied. An older event (redelivered late) must not
--   undo a newer one, as for course_ref.synced_at.

ALTER TABLE course_enrolment ADD COLUMN enrolment_id UUID;
ALTER TABLE course_enrolment ADD COLUMN synced_at TIMESTAMPTZ;
