CREATE TABLE assessments (
    id uuid PRIMARY KEY,
    course_id uuid NOT NULL,
    title varchar(200) NOT NULL,
    status varchar(20) NOT NULL CHECK (status IN ('DRAFT', 'PUBLISHED')),
    pass_mark integer NOT NULL CHECK (pass_mark BETWEEN 0 AND 100)
);

CREATE TABLE questions (
    id uuid PRIMARY KEY,
    assessment_id uuid NOT NULL REFERENCES assessments(id),
    position integer NOT NULL CHECK (position > 0),
    prompt text NOT NULL,
    type varchar(30) NOT NULL CHECK (type IN ('SINGLE_CHOICE', 'MULTI_CHOICE', 'TRUE_FALSE')),
    options jsonb NOT NULL,
    correct_answers jsonb NOT NULL,
    source varchar(20) NOT NULL CHECK (source IN ('MANUAL', 'AI_DRAFT')),
    status varchar(20) NOT NULL CHECK (status IN ('DRAFT', 'APPROVED')),
    UNIQUE (assessment_id, position)
);
