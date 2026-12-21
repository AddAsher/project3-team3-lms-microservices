-- Who to notify about the demo courses, for dev and stage. NEVER loaded in prod: only profiles that add
-- classpath:db/seed/dev to spring.flyway.locations run this file.
--
-- The demo enrolments are inserted directly by enrolment-assessment-service's seed, which publishes no event,
-- and the demo courses' CoursePublished events are gone from Kafka after its 7-day retention. Keep the rows the
-- same as course-service/db/seed/dev/R__seed_catalogue.sql (published courses) and the CONFIRMED rows of
-- enrolment-assessment-service/db/seed/dev/R__seed_demo_enrolments.sql.
--
-- Flyway repeatable migration: it runs again whenever this file changes, so every insert is idempotent.
INSERT INTO course_trainer (course_id, trainer_id)
VALUES
    ('00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000003'),  -- Java Fundamentals
    ('00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8000-000000000004'),  -- React Development
    ('00000000-0000-4000-8100-000000000003', '00000000-0000-4000-8000-000000000005'),  -- Database Essentials
    ('00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8000-000000000006'),  -- Python for Data Analysis
    ('00000000-0000-4000-8100-000000000005', '00000000-0000-4000-8000-000000000007'),  -- Cloud Foundations
    ('00000000-0000-4000-8100-000000000006', '00000000-0000-4000-8000-000000000007'),  -- Cybersecurity Basics
    ('00000000-0000-4000-8100-000000000007', '00000000-0000-4000-8000-000000000004'),  -- TypeScript Essentials
    ('00000000-0000-4000-8100-000000000008', '00000000-0000-4000-8000-000000000005'),  -- SQL Query Workshop
    ('00000000-0000-4000-8100-000000000009', '00000000-0000-4000-8000-000000000006'),  -- Responsive Web Design
    ('00000000-0000-4000-8100-000000000010', '00000000-0000-4000-8000-000000000006'),  -- Object-Oriented Python
    ('00000000-0000-4000-8100-000000000011', '00000000-0000-4000-8000-000000000007')   -- Introduction to Machine Learning
ON CONFLICT (course_id) DO NOTHING;

INSERT INTO course_learner (course_id, learner_id)
VALUES
    ('00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000008'),
    ('00000000-0000-4000-8100-000000000002', '00000000-0000-4000-8000-000000000008'),
    ('00000000-0000-4000-8100-000000000001', '00000000-0000-4000-8000-000000000009'),
    ('00000000-0000-4000-8100-000000000004', '00000000-0000-4000-8000-000000000009'),
    ('00000000-0000-4000-8100-000000000005', '00000000-0000-4000-8000-000000000010'),
    ('00000000-0000-4000-8100-000000000006', '00000000-0000-4000-8000-000000000010')
ON CONFLICT (course_id, learner_id) DO NOTHING;
