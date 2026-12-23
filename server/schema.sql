CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  name          TEXT,
  email         TEXT NOT NULL UNIQUE,
  role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS github_id TEXT UNIQUE;

CREATE TABLE IF NOT EXISTS teams (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT,
  owner_id    TEXT REFERENCES users(id) ON DELETE SET NULL,  -- aka team lead
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- users.team_id can only point at teams once both tables exist.
-- DEFERRABLE lets the import insert users and teams in either order within one transaction.
-- DO $$ BEGIN
--   ALTER TABLE users ADD CONSTRAINT users_team_fk
--     FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
--     DEFERRABLE INITIALLY DEFERRED;
-- EXCEPTION WHEN duplicate_object THEN NULL;
-- END $$;

CREATE TABLE IF NOT EXISTS categories (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS skills (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  tags        TEXT[] NOT NULL DEFAULT '{}',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_skills (
  id       TEXT PRIMARY KEY,
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  level    TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  UNIQUE (user_id, skill_id)
);

CREATE INDEX IF NOT EXISTS user_skills_skill_idx ON user_skills (skill_id);

CREATE TABLE IF NOT EXISTS projects (
  id              TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  summary         TEXT,
  status          TEXT,
  owner_team_id   TEXT REFERENCES teams(id) ON DELETE SET NULL,
  owner_id        TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS project_skills (
  id       TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  level    TEXT NOT NULL CHECK (level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  UNIQUE (project_id, skill_id)
);

CREATE INDEX IF NOT EXISTS project_skills_skill_idx ON project_skills (skill_id);

-- One-off move from the old projects.required_skills JSONB column ([{skill_id, min_level}]) into
-- project_skills, then drop the column. Runs only while the column exists, so it is safe on every startup.
-- Entries for skills that no longer exist, or with an invalid level, are left out.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'projects' AND column_name = 'required_skills') THEN
    INSERT INTO project_skills (id, project_id, skill_id, level)
    SELECT substr(md5(random()::text || clock_timestamp()::text), 1, 8), p.id, r->>'skill_id', r->>'min_level'
    FROM projects p
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.required_skills) = 'array' THEN p.required_skills ELSE '[]'::jsonb END
    ) AS r
    WHERE r->>'skill_id' IN (SELECT id FROM skills)
      AND r->>'min_level' IN ('beginner', 'intermediate', 'advanced', 'expert')
    ON CONFLICT (project_id, skill_id) DO NOTHING;
    ALTER TABLE projects DROP COLUMN required_skills;
  END IF;
END $$;


CREATE TABLE IF NOT EXISTS user_ignored_skills (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id   TEXT NOT NULL REFERENCES skills(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, skill_id)
);

CREATE TABLE IF NOT EXISTS user_teams (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  team_id    TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, team_id)
);

-- assignments table? not sure what this entails