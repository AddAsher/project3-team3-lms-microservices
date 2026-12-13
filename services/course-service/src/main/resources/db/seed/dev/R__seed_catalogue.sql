INSERT INTO categories (id, name) VALUES
    ('10000000-0000-4000-8000-000000000001', 'Programming'),
    ('10000000-0000-4000-8000-000000000002', 'Data and Databases'),
    ('10000000-0000-4000-8000-000000000003', 'Software Delivery')
ON CONFLICT (name) DO NOTHING;

-- Trainer UUIDs come from docs/SEED_USERS.md. Enqueue CoursePublished only for newly inserted rows
-- so other services can build their projections without replaying seeds on each migration run.
WITH demo(id, trainer_id, category, title, description, level) AS (
    VALUES
        ('20000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000003'::uuid,
         'Programming', 'Java Foundations', 'Learn Java syntax, methods, and object-oriented programming.', 'BEGINNER'),
        ('20000000-0000-4000-8000-000000000002'::uuid, '00000000-0000-4000-8000-000000000004'::uuid,
         'Programming', 'Building REST APIs', 'Design JSON APIs with validation, pagination, and error responses.', 'INTERMEDIATE'),
        ('20000000-0000-4000-8000-000000000003'::uuid, '00000000-0000-4000-8000-000000000005'::uuid,
         'Data and Databases', 'SQL Essentials', 'Query, join, and group relational data with PostgreSQL.', 'BEGINNER'),
        ('20000000-0000-4000-8000-000000000004'::uuid, '00000000-0000-4000-8000-000000000006'::uuid,
         'Software Delivery', 'Event-Driven Services', 'Build reliable service workflows with Kafka and transactional outboxes.', 'ADVANCED')
), inserted AS (
    INSERT INTO courses (id, trainer_id, category_id, title, description, level, status, published_at)
    SELECT demo.id, demo.trainer_id, categories.id, demo.title, demo.description, demo.level, 'PUBLISHED', now()
    FROM demo JOIN categories ON categories.name = demo.category
    ON CONFLICT (id) DO NOTHING
    RETURNING id, trainer_id, published_at
), events AS (
    SELECT gen_random_uuid() AS event_id, id AS course_id, trainer_id, published_at FROM inserted
)
INSERT INTO outbox (id, aggregate_type, aggregate_id, event_type, event_key, occurred_at, payload)
SELECT event_id, 'Course', course_id, 'CoursePublished', course_id::text, published_at,
    jsonb_build_object(
        'eventId', event_id, 'eventType', 'CoursePublished', 'schemaVersion', 1,
        'occurredAt', published_at, 'traceId', NULL,
        'payload', jsonb_build_object('courseId', course_id, 'trainerId', trainer_id, 'status', 'PUBLISHED')
    )
FROM events;
