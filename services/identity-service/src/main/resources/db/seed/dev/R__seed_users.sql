-- Demo users for dev, test and stage (docs/SEED_USERS.md). NEVER loaded in prod: only profiles that add
-- classpath:db/seed/dev to spring.flyway.locations run this file (config-repo identity-service-dev.yml and
-- identity-service-stage.yml, and application-test.yml).
--
-- Flyway repeatable migration: it runs again whenever this file changes, so every insert is idempotent
-- (ON CONFLICT DO NOTHING) and the file has no timestamps or random values that would change by themselves.
--
-- The same 27 users as P2 (names, emails, roles, active flags). UUID scheme: 00000000-0000-4000-8000-0000000000NN,
-- where NN is the P2 id. Every user shares ONE BCrypt (strength 10) hash of the demo password Password123!,
-- generated with Spring Security's BCryptPasswordEncoder (the same hash as P2's seed).

INSERT INTO users (id, email, password_hash, first_name, last_name, status, created_at, updated_at)
SELECT v.id::uuid, v.email, '$2a$10$zBDH9bCbbs/8WvfqRYuGSOntOC1w/5e4BLyAh/Ni1P.PYrRoLl9YG',
       v.first_name, v.last_name, v.status, v.created_at, v.created_at
FROM (VALUES
    ('00000000-0000-4000-8000-000000000001', 'admin1@lms.test', 'Priya', 'Sharma', 'ACTIVE', TIMESTAMPTZ '2026-09-02 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000002', 'admin2@lms.test', 'Daniel', 'Brooks', 'ACTIVE', TIMESTAMPTZ '2026-09-03 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000003', 'trainer1@lms.test', 'Marcus', 'Okafor', 'ACTIVE', TIMESTAMPTZ '2026-09-04 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000004', 'trainer2@lms.test', 'Hannah', 'Lee', 'ACTIVE', TIMESTAMPTZ '2026-09-05 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000005', 'trainer3@lms.test', 'Tomas', 'Ruiz', 'ACTIVE', TIMESTAMPTZ '2026-09-06 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000006', 'trainer4@lms.test', 'Aisha', 'Bello', 'ACTIVE', TIMESTAMPTZ '2026-09-07 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000007', 'trainer5@lms.test', 'Liam', 'Walsh', 'ACTIVE', TIMESTAMPTZ '2026-09-08 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000008', 'learner1@lms.test', 'Elena', 'Novak', 'ACTIVE', TIMESTAMPTZ '2026-09-09 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000009', 'learner2@lms.test', 'Noah', 'Kim', 'ACTIVE', TIMESTAMPTZ '2026-09-10 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000010', 'learner3@lms.test', 'Sofia', 'Rossi', 'ACTIVE', TIMESTAMPTZ '2026-09-11 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000011', 'learner4@lms.test', 'Ethan', 'Clarke', 'ACTIVE', TIMESTAMPTZ '2026-09-12 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000012', 'learner5@lms.test', 'Maya', 'Patel', 'ACTIVE', TIMESTAMPTZ '2026-09-13 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000013', 'learner6@lms.test', 'Lucas', 'Moreau', 'ACTIVE', TIMESTAMPTZ '2026-09-14 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000014', 'learner7@lms.test', 'Zara', 'Ahmed', 'ACTIVE', TIMESTAMPTZ '2026-09-15 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000015', 'learner8@lms.test', 'Owen', 'Fischer', 'ACTIVE', TIMESTAMPTZ '2026-09-16 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000016', 'learner9@lms.test', 'Chloe', 'Dubois', 'ACTIVE', TIMESTAMPTZ '2026-09-17 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000017', 'learner10@lms.test', 'Mateo', 'Silva', 'ACTIVE', TIMESTAMPTZ '2026-09-18 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000018', 'learner11@lms.test', 'Grace', 'Nakamura', 'ACTIVE', TIMESTAMPTZ '2026-09-19 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000019', 'learner12@lms.test', 'Leo', 'Andersen', 'ACTIVE', TIMESTAMPTZ '2026-09-20 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000020', 'learner13@lms.test', 'Amara', 'Mensah', 'ACTIVE', TIMESTAMPTZ '2026-09-21 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000021', 'learner14@lms.test', 'Isaac', 'Cohen', 'ACTIVE', TIMESTAMPTZ '2026-09-22 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000022', 'learner15@lms.test', 'Nina', 'Petrova', 'ACTIVE', TIMESTAMPTZ '2026-09-23 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000023', 'learner16@lms.test', 'Ryan', 'Doyle', 'ACTIVE', TIMESTAMPTZ '2026-09-24 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000024', 'learner17@lms.test', 'Leila', 'Haddad', 'ACTIVE', TIMESTAMPTZ '2026-09-25 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000025', 'learner18@lms.test', 'Jonas', 'Berg', 'ACTIVE', TIMESTAMPTZ '2026-09-26 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000026', 'learner19@lms.test', 'Ivy', 'Turner', 'INACTIVE', TIMESTAMPTZ '2026-09-27 09:00:00+00'),
    ('00000000-0000-4000-8000-000000000027', 'learner20@lms.test', 'Samuel', 'Ortiz', 'INACTIVE', TIMESTAMPTZ '2026-09-28 09:00:00+00')
) AS v (id, email, first_name, last_name, status, created_at)
ON CONFLICT DO NOTHING;

-- Roles: 01-02 ADMIN, 03-07 TRAINER, 08-27 LEARNER.
INSERT INTO user_roles (user_id, role_id, created_at)
SELECT u.id, r.id, u.created_at
FROM users u
JOIN roles r ON r.name = CASE
        WHEN u.id BETWEEN '00000000-0000-4000-8000-000000000001' AND '00000000-0000-4000-8000-000000000002' THEN 'ADMIN'
        WHEN u.id BETWEEN '00000000-0000-4000-8000-000000000003' AND '00000000-0000-4000-8000-000000000007' THEN 'TRAINER'
        ELSE 'LEARNER'
    END
WHERE u.id BETWEEN '00000000-0000-4000-8000-000000000001' AND '00000000-0000-4000-8000-000000000027'
  -- Only users with no roles yet, so a re-run never undoes a role change made in the app.
  AND NOT EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id)
ON CONFLICT DO NOTHING;
