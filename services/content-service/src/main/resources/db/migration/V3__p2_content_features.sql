-- Brings content_db up to the P2 monolith's M3 features (P2 schema: course_modules, lessons).
--
-- * Modules get a description.
-- * Lessons point at a resource (VIDEO, ARTICLE, PDF or LINK) with a URL, an optional duration
--   and description. body_text stays, now optional: it is the lesson text used for AI quiz
--   drafting (HLD §4.10), which P2 did not have.
-- * Modules and lessons are soft-deleted (is_active = FALSE), as in P2, so learners' progress
--   history is kept.
-- * Positions must be unique among ACTIVE rows only. A partial UNIQUE index cannot be deferred,
--   and reordering needs deferral, so this uses a deferrable exclusion constraint instead.

ALTER TABLE course_module ADD COLUMN description VARCHAR(2000);
ALTER TABLE course_module ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE lesson ADD COLUMN lesson_type VARCHAR(20) NOT NULL DEFAULT 'LINK'
    CHECK (lesson_type IN ('VIDEO', 'ARTICLE', 'PDF', 'LINK'));
ALTER TABLE lesson ALTER COLUMN lesson_type DROP DEFAULT;
ALTER TABLE lesson ADD COLUMN resource_url VARCHAR(1000) NOT NULL DEFAULT 'https://example.invalid';
ALTER TABLE lesson ALTER COLUMN resource_url DROP DEFAULT;
ALTER TABLE lesson ADD COLUMN duration_minutes INT CHECK (duration_minutes > 0);
ALTER TABLE lesson ADD COLUMN description VARCHAR(2000);
ALTER TABLE lesson ADD COLUMN is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE lesson ALTER COLUMN body_text DROP NOT NULL;

ALTER TABLE course_module DROP CONSTRAINT uq_module_position;
ALTER TABLE course_module ADD CONSTRAINT ex_module_position
    EXCLUDE USING btree (course_id WITH =, position WITH =) WHERE (is_active)
    DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE lesson DROP CONSTRAINT uq_lesson_position;
ALTER TABLE lesson ADD CONSTRAINT ex_lesson_position
    EXCLUDE USING btree (module_id WITH =, position WITH =) WHERE (is_active)
    DEFERRABLE INITIALLY DEFERRED;
