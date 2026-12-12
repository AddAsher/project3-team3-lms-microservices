-- content_db baseline (HLD §4.2 content-db ERD, §3.4 messaging).
-- Common columns on every table: created_at, updated_at, created_by, version (optimistic lock).

-- Local copy of courses, refreshed from lms.course.events (CoursePublished, CourseArchived).
CREATE TABLE course_ref (
    course_id   UUID         PRIMARY KEY,
    status      VARCHAR(20)  NOT NULL CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    synced_at   TIMESTAMPTZ  NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT       NOT NULL DEFAULT 0
);

CREATE TABLE course_module (
    id          UUID         PRIMARY KEY,
    course_id   UUID         NOT NULL REFERENCES course_ref (course_id),
    position    INT          NOT NULL CHECK (position >= 1),
    title       VARCHAR(200) NOT NULL,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT       NOT NULL DEFAULT 0,
    -- Deferred so a reorder can shift several rows in one transaction.
    CONSTRAINT uq_module_position UNIQUE (course_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE lesson (
    id          UUID         PRIMARY KEY,
    module_id   UUID         NOT NULL REFERENCES course_module (id),
    position    INT          NOT NULL CHECK (position >= 1),
    title       VARCHAR(200) NOT NULL,
    body_text   TEXT         NOT NULL,
    required    BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT uq_lesson_position UNIQUE (module_id, position) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE lesson_progress (
    id            UUID        PRIMARY KEY,
    learner_id    UUID        NOT NULL,
    lesson_id     UUID        NOT NULL REFERENCES lesson (id),
    status        VARCHAR(20) NOT NULL CHECK (status IN ('NOT_STARTED', 'IN_PROGRESS', 'COMPLETED')),
    completed_at  TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by    UUID,
    version       BIGINT      NOT NULL DEFAULT 0,
    CONSTRAINT uq_progress_learner_lesson UNIQUE (learner_id, lesson_id)
);

CREATE INDEX ix_lesson_progress_learner ON lesson_progress (learner_id);

-- Transactional outbox: business row and event row written in one transaction,
-- a relay publishes to lms.content.events (LessonCompleted, CourseCompleted).
CREATE TABLE outbox (
    id              UUID         PRIMARY KEY,
    aggregate_type  VARCHAR(50)  NOT NULL,
    aggregate_id    UUID         NOT NULL,
    event_type      VARCHAR(100) NOT NULL,
    event_key       VARCHAR(100) NOT NULL,
    payload         JSONB        NOT NULL,
    occurred_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    published_at    TIMESTAMPTZ
);

CREATE INDEX ix_outbox_unpublished ON outbox (occurred_at) WHERE published_at IS NULL;

-- Idempotent consumers: event ids already handled are skipped.
CREATE TABLE processed_events (
    event_id      UUID        PRIMARY KEY,
    event_type    VARCHAR(100) NOT NULL,
    processed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
