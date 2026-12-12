-- identity-service schema (HLD §4.2 identity ERD, milestone M2).
-- Common columns (HLD §4.2): id UUID, created_at, updated_at, created_by, version (optimistic lock).
-- created_by is the acting user's UUID, or NULL for rows written by the system or a migration.
-- user_roles is a pure join table: its key is (user_id, role_id), so it has no id or version.
-- Never edit this file once merged; add V3__... instead.

CREATE TABLE roles (
    id          UUID         PRIMARY KEY,
    name        VARCHAR(20)  NOT NULL,
    description VARCHAR(255),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT uk_roles_name UNIQUE (name),
    CONSTRAINT ck_roles_name CHECK (name IN ('ADMIN', 'TRAINER', 'LEARNER'))
);

CREATE TABLE users (
    id                 UUID         PRIMARY KEY,
    email              VARCHAR(254) NOT NULL,
    password_hash      VARCHAR(100) NOT NULL,
    first_name         VARCHAR(50)  NOT NULL,
    last_name          VARCHAR(50)  NOT NULL,
    status             VARCHAR(10)  NOT NULL DEFAULT 'ACTIVE',
    failed_login_count INTEGER      NOT NULL DEFAULT 0,
    locked_until       TIMESTAMPTZ,
    last_login_at      TIMESTAMPTZ,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by         UUID,
    version            BIGINT       NOT NULL DEFAULT 0,
    CONSTRAINT uk_users_email UNIQUE (email),
    -- Emails are stored trimmed and lower-case (the service normalizes them before saving).
    CONSTRAINT ck_users_email_lower CHECK (email = lower(email)),
    CONSTRAINT ck_users_status CHECK (status IN ('ACTIVE', 'INACTIVE')),
    CONSTRAINT ck_users_failed_login_count CHECK (failed_login_count >= 0)
);

CREATE TABLE user_roles (
    user_id    UUID        NOT NULL,
    role_id    UUID        NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by UUID,
    CONSTRAINT pk_user_roles PRIMARY KEY (user_id, role_id),
    CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id)
);

CREATE INDEX ix_user_roles_role_id ON user_roles (role_id);

-- Only the SHA-256 hash of a refresh token is stored, never the token itself.
-- family_id groups a token with every token rotated from it, so a reused token can revoke them all.
CREATE TABLE refresh_tokens (
    id          UUID        PRIMARY KEY,
    user_id     UUID        NOT NULL,
    token_hash  VARCHAR(64) NOT NULL,
    family_id   UUID        NOT NULL,
    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,
    replaced_by UUID,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT      NOT NULL DEFAULT 0,
    CONSTRAINT uk_refresh_tokens_token_hash UNIQUE (token_hash),
    CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_refresh_tokens_replaced_by FOREIGN KEY (replaced_by) REFERENCES refresh_tokens (id)
);

CREATE INDEX ix_refresh_tokens_user_id ON refresh_tokens (user_id);
CREATE INDEX ix_refresh_tokens_family_id ON refresh_tokens (family_id);

-- NFR-017. details never holds passwords, hashes or tokens.
CREATE TABLE audit_log (
    id          UUID        PRIMARY KEY,
    actor_id    UUID,
    action      VARCHAR(40) NOT NULL,
    target_type VARCHAR(40) NOT NULL,
    target_id   UUID,
    details     JSONB       NOT NULL DEFAULT '{}'::jsonb,
    trace_id    VARCHAR(64),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by  UUID,
    version     BIGINT      NOT NULL DEFAULT 0,
    CONSTRAINT ck_audit_log_action CHECK (action IN (
        'USER_REGISTERED', 'LOGIN_SUCCESS', 'LOGIN_FAILURE', 'ACCOUNT_LOCKED', 'PASSWORD_CHANGED',
        'ROLES_CHANGED', 'USER_DEACTIVATED', 'USER_ACTIVATED', 'REFRESH_TOKEN_REUSE'))
);

CREATE INDEX ix_audit_log_target ON audit_log (target_type, target_id);
CREATE INDEX ix_audit_log_created_at ON audit_log (created_at);

-- Transactional outbox: the same shape as course-service's outbox table (one pattern for the team),
-- plus the common columns. payload holds the full HLD §4.7 envelope; the relay publishes it as is.
CREATE TABLE outbox_event (
    id             UUID         PRIMARY KEY,
    aggregate_type VARCHAR(50)  NOT NULL,
    aggregate_id   UUID         NOT NULL,
    event_type     VARCHAR(100) NOT NULL,
    event_key      VARCHAR(100) NOT NULL,
    payload        JSONB        NOT NULL,
    occurred_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    published_at   TIMESTAMPTZ,
    created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    created_by     UUID,
    version        BIGINT       NOT NULL DEFAULT 0
);

CREATE INDEX ix_outbox_event_unpublished ON outbox_event (occurred_at) WHERE published_at IS NULL;

-- Roles are reference data: fixed UUIDs, present in every environment including prod.
INSERT INTO roles (id, name, description) VALUES
    ('00000000-0000-4000-9000-000000000001', 'ADMIN', 'Manages users, roles and platform settings'),
    ('00000000-0000-4000-9000-000000000002', 'TRAINER', 'Creates and teaches courses'),
    ('00000000-0000-4000-9000-000000000003', 'LEARNER', 'Enrols in courses and completes assessments');
