ALTER TABLE course_enrolment DROP CONSTRAINT course_enrolment_status_check;

ALTER TABLE course_enrolment
    ADD CONSTRAINT course_enrolment_status_check
        CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'COMPLETED', 'WITHDRAWN'));
