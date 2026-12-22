CREATE TABLE versions(
 id bigserial PRIMARY KEY, name text NOT NULL, domain text NOT NULL, category text NOT NULL,
 seed bigint NOT NULL, n int NOT NULL, frozen boolean NOT NULL DEFAULT false,
 created timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE facts(
 version bigint REFERENCES versions, seq int NOT NULL, body jsonb NOT NULL,
 PRIMARY KEY(version,seq)
);
CREATE TABLE suites(id bigserial PRIMARY KEY, version bigint REFERENCES versions, angles jsonb NOT NULL, n int NOT NULL, UNIQUE(id,version));
CREATE TABLE questions(
 suite bigint NOT NULL, version bigint NOT NULL, seq int NOT NULL, pos int NOT NULL,
 body jsonb NOT NULL, PRIMARY KEY(suite,seq,pos),
 FOREIGN KEY(suite,version) REFERENCES suites(id,version),
 FOREIGN KEY(version,seq) REFERENCES facts(version,seq)
);
CREATE TABLE tasks(
 id bigserial PRIMARY KEY, kind text NOT NULL, version bigint REFERENCES versions,
 params jsonb NOT NULL, state text NOT NULL DEFAULT 'queued', done int NOT NULL DEFAULT 0, total int NOT NULL,
 error text, result jsonb, created timestamptz DEFAULT now(), updated timestamptz DEFAULT now(),
 UNIQUE(id,version)
);
CREATE INDEX work_queue ON tasks(state,id);
CREATE TABLE members(
 snapshot bigint, version bigint, seq int, ext text NOT NULL, object_key text NOT NULL,
 digest text NOT NULL, bytes bigint NOT NULL, fields jsonb NOT NULL, content text NOT NULL,
 checked boolean NOT NULL, PRIMARY KEY(snapshot,seq), FOREIGN KEY(snapshot,version) REFERENCES tasks(id,version),
 FOREIGN KEY(version,seq) REFERENCES facts(version,seq)
);
CREATE TABLE deliveries(
 publication bigint REFERENCES tasks, seq int, status text NOT NULL, remote jsonb NOT NULL,
 PRIMARY KEY(publication,seq)
);
CREATE TABLE trials(
 run bigint REFERENCES tasks, seq int, pos int, rep int, arm int,
 body jsonb NOT NULL, PRIMARY KEY(run,seq,pos,rep,arm)
);
CREATE TABLE agents(id bigserial PRIMARY KEY, config jsonb NOT NULL);
CREATE TABLE commands(idem text PRIMARY KEY, op text NOT NULL, body jsonb NOT NULL, result jsonb NOT NULL);
CREATE TABLE bindings(
 id bigserial PRIMARY KEY, version bigint NOT NULL, suite bigint NOT NULL, snapshot bigint NOT NULL,
 eligible int NOT NULL, FOREIGN KEY(suite,version) REFERENCES suites(id,version),
 FOREIGN KEY(snapshot,version) REFERENCES tasks(id,version), UNIQUE(suite,snapshot)
);
CREATE TABLE plans(hash text PRIMARY KEY, version bigint REFERENCES versions, params jsonb NOT NULL);
CREATE TABLE events(id bigserial PRIMARY KEY, task bigint REFERENCES tasks, state text, done int, created timestamptz DEFAULT now());
CREATE FUNCTION task_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.state<>OLD.state OR NEW.done=NEW.total OR NEW.done%25=0 THEN
   INSERT INTO events(task,state,done) VALUES(NEW.id,NEW.state,NEW.done);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER task_event AFTER INSERT OR UPDATE ON tasks FOR EACH ROW EXECUTE PROCEDURE task_event();
