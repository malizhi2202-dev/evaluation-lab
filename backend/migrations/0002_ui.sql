CREATE TABLE connections(name text PRIMARY KEY, config jsonb NOT NULL, created timestamptz DEFAULT now());
CREATE TABLE probes(target text PRIMARY KEY, ok boolean NOT NULL, checked timestamptz NOT NULL, elapsed_ms double precision NOT NULL);
CREATE INDEX member_ext ON members(snapshot,ext,seq);
CREATE INDEX trial_tasks ON tasks(kind,state,id);
