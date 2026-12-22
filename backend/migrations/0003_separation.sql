ALTER TABLE tasks ADD COLUMN scheduled_at timestamptz;
CREATE TABLE saved_plans(hash text PRIMARY KEY REFERENCES plans, created timestamptz NOT NULL DEFAULT now());
CREATE TABLE extensions(id bigserial PRIMARY KEY, kind text NOT NULL CHECK(kind IN ('skill','mcp')), name text NOT NULL, content text NOT NULL, created timestamptz NOT NULL DEFAULT now(), UNIQUE(kind,name));
