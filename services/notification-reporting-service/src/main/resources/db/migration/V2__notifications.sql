-- In-app notifications (FR-018). One row per notification, addressed to a user id from
-- identity-service (docs/SEED_USERS.md); there is no foreign key across databases (D-02).
-- read_at is null while the notification is unread.
CREATE TABLE notifications (
    id uuid PRIMARY KEY,
    recipient_id uuid NOT NULL,
    type varchar(40) NOT NULL CHECK (type IN ('ENROLLMENT', 'ASSESSMENT', 'COURSE_COMPLETION')),
    message varchar(500) NOT NULL,
    created_at timestamptz NOT NULL,
    read_at timestamptz
);

CREATE INDEX notifications_recipient_created ON notifications (recipient_id, created_at DESC);
