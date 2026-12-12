CREATE TABLE categories (
    id uuid PRIMARY KEY,
    name varchar(120) NOT NULL UNIQUE
);

CREATE TABLE courses (
    id uuid PRIMARY KEY,
    trainer_id uuid NOT NULL,
    category_id uuid REFERENCES categories(id),
    title varchar(200) NOT NULL,
    description text NOT NULL,
    level varchar(40) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
    published_at timestamptz,
    version bigint NOT NULL DEFAULT 0
);

CREATE INDEX courses_status_category_idx ON courses(status, category_id);
CREATE INDEX courses_trainer_idx ON courses(trainer_id);
