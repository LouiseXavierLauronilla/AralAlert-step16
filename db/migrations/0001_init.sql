-- AralAlert initial schema (plan Section 8).
-- Tables are not schema-qualified on purpose: tests run this file inside the
-- aralalert_test schema, production runs it in the default schema.

CREATE TABLE users (
  id                   integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email                text        NOT NULL,
  password_hash        text        NOT NULL,
  full_name            text        NOT NULL,
  role                 text        NOT NULL CHECK (role IN ('admin', 'adviser', 'student')),
  is_active            boolean     NOT NULL DEFAULT true,
  must_change_password boolean     NOT NULL DEFAULT false,
  created_at           timestamptz NOT NULL DEFAULT now(),
  last_login_at        timestamptz
);
-- "Leo@x.edu" and "leo@x.edu" are the same login.
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TABLE terms (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_year text    NOT NULL CHECK (school_year ~ '^\d{4}-\d{4}$'),
  semester    text    NOT NULL CHECK (semester IN ('1st', '2nd', 'summer')),
  is_current  boolean NOT NULL DEFAULT false,
  UNIQUE (school_year, semester)
);
-- At most one row may have is_current = true.
CREATE UNIQUE INDEX terms_one_current ON terms (is_current) WHERE is_current;

CREATE TABLE sections (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code        text     NOT NULL,
  program     text     NOT NULL,
  year_level  smallint NOT NULL CHECK (year_level BETWEEN 1 AND 6),
  term_id     integer  NOT NULL REFERENCES terms (id) ON DELETE RESTRICT,
  adviser_id  integer  REFERENCES users (id) ON DELETE SET NULL,
  UNIQUE (code, term_id)
);
CREATE INDEX sections_adviser_id_idx ON sections (adviser_id);

CREATE TABLE students (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_no text    NOT NULL UNIQUE,
  first_name text    NOT NULL,
  last_name  text    NOT NULL,
  section_id integer REFERENCES sections (id) ON DELETE SET NULL,
  user_id    integer REFERENCES users (id) ON DELETE SET NULL
);
CREATE INDEX students_section_id_idx ON students (section_id);
-- A login account belongs to at most one student.
CREATE UNIQUE INDEX students_user_id_key ON students (user_id) WHERE user_id IS NOT NULL;

-- The 8 model inputs. Ranges mirror src/ml/config.js so bad data is stopped
-- here even if a request skips the API checks. midterm_grade may be empty
-- early in the term; the model then reports low confidence.
CREATE TABLE student_records (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id       integer      NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  term_id          integer      NOT NULL REFERENCES terms (id) ON DELETE RESTRICT,
  attendance_rate  numeric(5,2) NOT NULL CHECK (attendance_rate BETWEEN 0 AND 100),
  study_hours_week numeric(4,1) NOT NULL CHECK (study_hours_week BETWEEN 0 AND 40),
  prelim_grade     numeric(3,2) NOT NULL CHECK (prelim_grade BETWEEN 1 AND 5),
  midterm_grade    numeric(3,2) CHECK (midterm_grade BETWEEN 1 AND 5),
  quiz_avg         numeric(5,2) NOT NULL CHECK (quiz_avg BETWEEN 0 AND 100),
  activity_avg     numeric(5,2) NOT NULL CHECK (activity_avg BETWEEN 0 AND 100),
  prev_gwa         numeric(3,2) NOT NULL CHECK (prev_gwa BETWEEN 1 AND 5),
  participation    smallint     NOT NULL CHECK (participation BETWEEN 1 AND 10),
  updated_by       integer      REFERENCES users (id) ON DELETE SET NULL,
  updated_at       timestamptz  NOT NULL DEFAULT now(),
  UNIQUE (student_id, term_id)
);
CREATE INDEX student_records_term_id_idx ON student_records (term_id);

CREATE TABLE model_versions (
  id                 integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  version            integer     NOT NULL UNIQUE,
  algorithm          text        NOT NULL,
  params             jsonb       NOT NULL,
  metrics            jsonb       NOT NULL,
  feature_importance jsonb       NOT NULL,
  confusion_matrix   jsonb       NOT NULL,
  dataset_name       text,
  dataset_checksum   text,
  n_rows             integer,
  -- The whole trained model lives here because the free host wipes local files.
  model_json         jsonb       NOT NULL,
  preprocess_json    jsonb       NOT NULL,
  is_active          boolean     NOT NULL DEFAULT false,
  trained_by         integer     REFERENCES users (id) ON DELETE SET NULL,
  trained_at         timestamptz NOT NULL DEFAULT now()
);
-- At most one active model; predictions always use it.
CREATE UNIQUE INDEX model_versions_one_active ON model_versions (is_active) WHERE is_active;

CREATE TABLE predictions (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id       integer     NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  record_id        integer     NOT NULL REFERENCES student_records (id) ON DELETE CASCADE,
  model_version_id integer     NOT NULL REFERENCES model_versions (id) ON DELETE RESTRICT,
  risk_level       text        NOT NULL CHECK (risk_level IN ('Excellent', 'Good', 'Average', 'At-Risk')),
  probabilities    jsonb       NOT NULL,
  top_factors      jsonb       NOT NULL DEFAULT '[]',
  recommendations  jsonb       NOT NULL DEFAULT '[]',
  created_by       integer     REFERENCES users (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX predictions_student_id_idx ON predictions (student_id, created_at DESC);
CREATE INDEX predictions_record_id_idx ON predictions (record_id);

CREATE TABLE training_datasets (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  filename    text        NOT NULL,
  n_rows      integer     NOT NULL,
  checksum    text        NOT NULL,
  rows_json   jsonb       NOT NULL,
  uploaded_by integer     REFERENCES users (id) ON DELETE SET NULL,
  uploaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE training_jobs (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dataset_id       integer     REFERENCES training_datasets (id) ON DELETE SET NULL,
  status           text        NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  error            text,
  model_version_id integer     REFERENCES model_versions (id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  started_at       timestamptz,
  finished_at      timestamptz
);

CREATE TABLE interventions (
  id             integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id     integer     NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  prediction_id  integer     REFERENCES predictions (id) ON DELETE SET NULL,
  adviser_id     integer     REFERENCES users (id) ON DELETE SET NULL,
  type           text        NOT NULL,
  notes          text,
  status         text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in progress', 'done')),
  follow_up_date date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX interventions_student_id_idx ON interventions (student_id);
CREATE INDEX interventions_adviser_status_idx ON interventions (adviser_id, status);

CREATE TABLE recommendation_rules (
  id                integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  factor            text    NOT NULL,
  -- Structured so the engine can evaluate it, e.g. {"op": "<", "value": 75}.
  condition         jsonb   NOT NULL,
  message           text    NOT NULL,
  intervention_type text,
  is_active         boolean NOT NULL DEFAULT true
);

-- Kept after the user is deleted (user_id becomes NULL) so history is not lost.
CREATE TABLE audit_logs (
  id         integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    integer     REFERENCES users (id) ON DELETE SET NULL,
  action     text        NOT NULL,
  entity     text,
  entity_id  text,
  details    jsonb,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX audit_logs_user_id_idx ON audit_logs (user_id);

-- Login sessions, in the shape connect-pg-simple expects.
CREATE TABLE session (
  sid    varchar      NOT NULL COLLATE "default",
  sess   json         NOT NULL,
  expire timestamp(6) NOT NULL,
  CONSTRAINT session_pkey PRIMARY KEY (sid)
);
CREATE INDEX session_expire_idx ON session (expire);
