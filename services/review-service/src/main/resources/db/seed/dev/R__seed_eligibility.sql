-- Demo review eligibility for dev and stage. NEVER loaded in prod: only profiles that add
-- classpath:db/seed/dev to spring.flyway.locations run this file
-- (config-repo review-service-dev.yml and -stage.yml).
--
-- Live completions reach eligibility_projection through EnrolmentCompleted events. The completed demo
-- enrolment is inserted directly by enrolment-assessment-service's seed, which publishes no event, so its
-- row is seeded here. Keep it the same (ids and completed_at) as every COMPLETED row in
-- enrolment-assessment-service/db/seed/dev/R__seed_demo_enrolments.sql.
--
-- Flyway repeatable migration: it runs again whenever this file changes, so the insert is idempotent.
INSERT INTO eligibility_projection (enrolment_id, learner_id, course_id, completed_at)
VALUES
    -- learner1, Database Essentials
    ('00000000-0000-4000-8500-000000000803', '00000000-0000-4000-8000-000000000008',
     '00000000-0000-4000-8100-000000000003', TIMESTAMPTZ '2026-09-12 13:00:00+00')
ON CONFLICT (enrolment_id) DO NOTHING;
