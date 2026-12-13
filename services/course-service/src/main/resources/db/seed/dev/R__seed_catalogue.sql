-- Keep the course UUID, owner, and initial status aligned with the content-service seed from
-- P3-ENV-001. CC is the course's position in P2's demo-courses.sql.
INSERT INTO categories (id, name) VALUES
    ('10000000-0000-4000-8000-000000000001', 'Programming'),
    ('10000000-0000-4000-8000-000000000004', 'Web Development'),
    ('10000000-0000-4000-8000-000000000005', 'Database'),
    ('10000000-0000-4000-8000-000000000006', 'Data Science'),
    ('10000000-0000-4000-8000-000000000007', 'Cloud Computing'),
    ('10000000-0000-4000-8000-000000000008', 'Cybersecurity')
ON CONFLICT (name) DO NOTHING;

WITH demo(id, trainer_id, category, title, description, level, status) AS (
    VALUES
        ('00000000-0000-4000-8100-000000000001'::uuid, '00000000-0000-4000-8000-000000000003'::uuid,
         'Programming', 'Java Fundamentals', 'Model products and stock adjustments, then create a command-line workflow that checks quantities before recording changes.', 'BEGINNER', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000002'::uuid, '00000000-0000-4000-8000-000000000004'::uuid,
         'Web Development', 'React Development', 'Create a help-desk queue using React. Add status filters and provide feedback when a search returns no results.', 'INTERMEDIATE', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000003'::uuid, '00000000-0000-4000-8000-000000000005'::uuid,
         'Database', 'Database Essentials', 'Apply relational constraints and write queries that produce an overdue loans report.', 'BEGINNER', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000004'::uuid, '00000000-0000-4000-8000-000000000006'::uuid,
         'Data Science', 'Python for Data Analysis', 'Normalize dates and missing values. Group and export validated results.', 'INTERMEDIATE', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000005'::uuid, '00000000-0000-4000-8000-000000000007'::uuid,
         'Cloud Computing', 'Cloud Foundations', 'Compare compute and storage options and draft a deployment plan with cost, availability, and recovery trade-offs.', 'BEGINNER', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000006'::uuid, '00000000-0000-4000-8000-000000000007'::uuid,
         'Cybersecurity', 'Cybersecurity Basics', 'Review a fictional company account policy. Plan multifactor authentication, backups, and incident escalation.', 'BEGINNER', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000007'::uuid, '00000000-0000-4000-8000-000000000004'::uuid,
         'Web Development', 'TypeScript Essentials', 'Define interfaces and unions. Narrow unknown inputs. Type a reusable data helper.', 'INTERMEDIATE', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000008'::uuid, '00000000-0000-4000-8000-000000000005'::uuid,
         'Database', 'SQL Query Workshop', 'Analyze a sample order database, compare join results, and reconcile customer spending totals against source records.', 'INTERMEDIATE', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000009'::uuid, '00000000-0000-4000-8000-000000000006'::uuid,
         'Web Development', 'Responsive Web Design', 'Create an events listing that works on phones and desktops. Check keyboard navigation and text readability.', 'BEGINNER', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000010'::uuid, '00000000-0000-4000-8000-000000000006'::uuid,
         'Programming', 'Object-Oriented Python', 'Build a reservation system for a shared fleet. Model vehicles and bookings and handle conflicting reservations.', 'INTERMEDIATE', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000011'::uuid, '00000000-0000-4000-8000-000000000007'::uuid,
         'Data Science', 'Introduction to Machine Learning', 'Use a sample shipment dataset to build a baseline classifier and review how class imbalance affects the results.', 'ADVANCED', 'PUBLISHED'),
        ('00000000-0000-4000-8100-000000000012'::uuid, '00000000-0000-4000-8000-000000000003'::uuid,
         'Programming', 'Advanced Spring Boot', 'Implement a service request API with persistence, validation, and consistent error responses. Verify the lifecycle with integration tests.', 'ADVANCED', 'DRAFT')
), inserted AS (
    INSERT INTO courses (id, trainer_id, category_id, title, description, level, status, published_at)
    SELECT demo.id, demo.trainer_id, categories.id, demo.title, demo.description, demo.level, demo.status,
           CASE WHEN demo.status = 'PUBLISHED' THEN now() END
    FROM demo JOIN categories ON categories.name = demo.category
    ON CONFLICT (id) DO NOTHING
    RETURNING id, trainer_id, status, published_at
), events AS (
    SELECT gen_random_uuid() AS event_id, id AS course_id, trainer_id, published_at
    FROM inserted WHERE status = 'PUBLISHED'
)
INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, occurred_at, payload)
SELECT event_id, 'Course', course_id, 'CoursePublished', course_id::text, published_at,
    jsonb_build_object(
        'eventId', event_id, 'eventType', 'CoursePublished', 'schemaVersion', 1,
        'occurredAt', published_at, 'traceId', NULL,
        'payload', jsonb_build_object('courseId', course_id, 'trainerId', trainer_id, 'status', 'PUBLISHED')
    )
FROM events;
