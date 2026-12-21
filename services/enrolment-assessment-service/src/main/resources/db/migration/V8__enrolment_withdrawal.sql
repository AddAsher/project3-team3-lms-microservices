ALTER TABLE enrolments DROP CONSTRAINT IF EXISTS enrolments_status_check;
ALTER TABLE enrolments
    ADD CONSTRAINT enrolments_status_check
        CHECK (status IN ('PENDING', 'CONFIRMED', 'REJECTED', 'COMPLETED', 'WITHDRAWN'));