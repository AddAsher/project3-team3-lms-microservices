-- Demo notifications for dev and stage. NEVER loaded in prod: only profiles that add
-- classpath:db/seed/dev to spring.flyway.locations run this file
-- (config-repo notification-reporting-service-dev.yml and -stage.yml).
--
-- Flyway repeatable migration: it runs again whenever this file changes, so every insert is
-- idempotent (ON CONFLICT DO NOTHING) and a notification a learner already marked read stays read.
-- Recipients are the fixed demo-user UUIDs from docs/SEED_USERS.md (learner1 is ...08), so signing
-- in as learner1@lms.test shows these in the Notifications page. Until the Kafka consumer exists
-- (see the runbook), this seed is how demo notifications get into the table.
INSERT INTO notifications (id, recipient_id, type, message, created_at, read_at)
VALUES
    ('00000000-0000-4000-8600-000000000001', '00000000-0000-4000-8000-000000000008', 'ENROLLMENT',
     'Your enrolment in Java Fundamentals is confirmed.', TIMESTAMPTZ '2026-12-10 09:00:00+00', NULL),
    ('00000000-0000-4000-8600-000000000002', '00000000-0000-4000-8000-000000000008', 'ASSESSMENT',
     'Your quiz in React Development was graded: 8/10.', TIMESTAMPTZ '2026-12-08 15:20:00+00', NULL),
    ('00000000-0000-4000-8600-000000000003', '00000000-0000-4000-8000-000000000008', 'COURSE_COMPLETION',
     'You completed Database Essentials. Well done!', TIMESTAMPTZ '2026-12-01 11:45:00+00',
     TIMESTAMPTZ '2026-12-01 12:05:00+00'),
    ('00000000-0000-4000-8600-000000000004', '00000000-0000-4000-8000-000000000009', 'ENROLLMENT',
     'Your enrolment in Java Fundamentals is confirmed.', TIMESTAMPTZ '2026-12-09 10:00:00+00', NULL),
    ('00000000-0000-4000-8600-000000000005', '00000000-0000-4000-8000-000000000009', 'COURSE_COMPLETION',
     'You completed Python for Data Analysis. Well done!', TIMESTAMPTZ '2026-12-05 14:30:00+00', NULL),
    ('00000000-0000-4000-8600-000000000006', '00000000-0000-4000-8000-000000000010', 'ENROLLMENT',
     'Your enrolment in React Development is confirmed.', TIMESTAMPTZ '2026-12-09 11:00:00+00', NULL),
    ('00000000-0000-4000-8600-000000000007', '00000000-0000-4000-8000-000000000010', 'ASSESSMENT',
     'Your assignment in React Development was graded: 9/10.', TIMESTAMPTZ '2026-12-07 16:00:00+00', NULL),
    ('00000000-0000-4000-8600-000000000008', '00000000-0000-4000-8000-000000000011', 'ENROLLMENT',
     'Your enrolment in Database Essentials is confirmed.', TIMESTAMPTZ '2026-12-06 09:30:00+00', NULL),
    ('00000000-0000-4000-8600-000000000009', '00000000-0000-4000-8000-000000000012', 'ENROLLMENT',
     'Your enrolment in Cybersecurity Basics is confirmed.', TIMESTAMPTZ '2026-12-06 13:45:00+00', NULL)
ON CONFLICT (id) DO NOTHING;
