-- Names of the demo courses for notification messages, for dev and stage. NEVER loaded in prod: only profiles
-- that add classpath:db/seed/dev to spring.flyway.locations run this file.
--
-- Runs after R__seed_course_recipients.sql (Flyway orders repeatable migrations by name), which adds the rows.
-- The catalogue seed's own CoursePublished events carry no title. Keep the titles the same as
-- course-service/db/seed/dev/R__seed_catalogue.sql.
UPDATE course_trainer SET title = demo.title
FROM (VALUES
    ('00000000-0000-4000-8100-000000000001'::uuid, 'Java Fundamentals'),
    ('00000000-0000-4000-8100-000000000002'::uuid, 'React Development'),
    ('00000000-0000-4000-8100-000000000003'::uuid, 'Database Essentials'),
    ('00000000-0000-4000-8100-000000000004'::uuid, 'Python for Data Analysis'),
    ('00000000-0000-4000-8100-000000000005'::uuid, 'Cloud Foundations'),
    ('00000000-0000-4000-8100-000000000006'::uuid, 'Cybersecurity Basics'),
    ('00000000-0000-4000-8100-000000000007'::uuid, 'TypeScript Essentials'),
    ('00000000-0000-4000-8100-000000000008'::uuid, 'SQL Query Workshop'),
    ('00000000-0000-4000-8100-000000000009'::uuid, 'Responsive Web Design'),
    ('00000000-0000-4000-8100-000000000010'::uuid, 'Object-Oriented Python'),
    ('00000000-0000-4000-8100-000000000011'::uuid, 'Introduction to Machine Learning')
) AS demo(course_id, title)
WHERE course_trainer.course_id = demo.course_id AND course_trainer.title IS NULL;
