-- PostgreSQL 设计验证。仅创建本连接可见的临时表，结束后回滚。
-- 用 psql -X -v ON_ERROR_STOP=1 -f docs/examples/evidence.sql 执行。
BEGIN;
CREATE TEMP TABLE category (
    project bigint, domain bigint, id bigint, label text NOT NULL,
    PRIMARY KEY(project,domain,id), UNIQUE(project,domain,label)
);
-- rv 是冻结的标准记录版本。题库不依赖文档、格式或位置。
CREATE TEMP TABLE record_set (
    project bigint, rv bigint, domain bigint NOT NULL,
    PRIMARY KEY(project,rv), UNIQUE(project,rv,domain)
);
CREATE TEMP TABLE fact (
    project bigint, rv bigint, rec bigint, domain bigint NOT NULL, category bigint NOT NULL,
    fields jsonb NOT NULL, PRIMARY KEY(project,rv,rec),
    FOREIGN KEY(project,rv,domain) REFERENCES record_set(project,rv,domain),
    FOREIGN KEY(project,domain,category) REFERENCES category(project,domain,id)
);
CREATE TEMP TABLE suite (
    project bigint, id bigint, rv bigint NOT NULL,
    PRIMARY KEY(project,id), UNIQUE(project,id,rv),
    FOREIGN KEY(project,rv) REFERENCES record_set(project,rv)
);
CREATE TEMP TABLE question (
    project bigint, suite bigint, id bigint, prompt text NOT NULL, answerable boolean NOT NULL,
    PRIMARY KEY(project,suite,id), FOREIGN KEY(project,suite) REFERENCES suite(project,id)
);
CREATE TEMP TABLE requirement (
    project bigint, suite bigint, q bigint, rv bigint NOT NULL, rec bigint, field text,
    PRIMARY KEY(project,suite,q,rec,field),
    FOREIGN KEY(project,suite,q) REFERENCES question(project,suite,id),
    FOREIGN KEY(project,suite,rv) REFERENCES suite(project,id,rv),
    FOREIGN KEY(project,rv,rec) REFERENCES fact(project,rv,rec)
);
INSERT INTO category VALUES (1,10,101,'发票'),(1,20,201,'订单');
INSERT INTO record_set VALUES (1,7,10),(1,8,10);
INSERT INTO fact VALUES (1,7,1,10,101,'{"total_fen":1130000}'),(1,7,2,10,101,'{"total_fen":800000}');
INSERT INTO suite VALUES (1,71,7);
INSERT INTO question VALUES (1,71,1,'第一张发票的金额是多少？',true),
    (1,71,2,'两张发票哪张金额更高？',true),(1,71,3,'能否确定付款账户？',false);
INSERT INTO requirement VALUES (1,71,1,7,1,'total_fen'),(1,71,2,7,1,'total_fen'),(1,71,2,7,2,'total_fen');
-- 至此 3 题已存在。以下由渲染和证据核验任务独立提交。
CREATE TEMP TABLE snapshot (
    project bigint, id bigint, rv bigint NOT NULL, format text NOT NULL,
    PRIMARY KEY(project,id), UNIQUE(project,id,rv),
    FOREIGN KEY(project,rv) REFERENCES record_set(project,rv)
);
CREATE TEMP TABLE member (
    project bigint, snap bigint, doc bigint, object_version text NOT NULL,
    PRIMARY KEY(project,snap,doc), FOREIGN KEY(project,snap) REFERENCES snapshot(project,id)
);
CREATE TEMP TABLE field_map (
    project bigint, snap bigint, doc bigint, rv bigint NOT NULL, rec bigint, field text,
    locator text, visible boolean NOT NULL,
    PRIMARY KEY(project,snap,rec,field,doc,locator),
    FOREIGN KEY(project,snap,doc) REFERENCES member(project,snap,doc),
    FOREIGN KEY(project,snap,rv) REFERENCES snapshot(project,id,rv),
    FOREIGN KEY(project,rv,rec) REFERENCES fact(project,rv,rec)
);
CREATE TEMP TABLE suite_binding (
    project bigint, suite bigint, snap bigint, rv bigint NOT NULL,
    PRIMARY KEY(project,suite,snap),
    FOREIGN KEY(project,suite,rv) REFERENCES suite(project,id,rv),
    FOREIGN KEY(project,snap,rv) REFERENCES snapshot(project,id,rv)
);
INSERT INTO snapshot VALUES (1,31,7,'PDF'),(1,32,7,'XLSX'),(1,33,8,'PDF');
INSERT INTO member VALUES (1,31,1,'pdf-a'),(1,31,2,'pdf-b'),(1,32,1,'book');
INSERT INTO field_map VALUES (1,31,1,7,1,'total_fen','p1:amount',true),
    (1,31,2,7,2,'total_fen','p1:amount',false),
    (1,32,1,7,1,'total_fen','A2',true),(1,32,1,7,2,'total_fen','A3',true);
INSERT INTO suite_binding VALUES (1,71,31,7),(1,71,32,7);
-- 每个必需字段至少有一个可见位置。无答案题另行复核授权范围。
CREATE TEMP VIEW eligible AS
SELECT b.project,b.suite,b.snap,q.id
FROM suite_binding b JOIN question q USING(project,suite)
JOIN requirement r ON (r.project,r.suite,r.q)=(q.project,q.suite,q.id)
WHERE q.answerable
GROUP BY b.project,b.suite,b.snap,q.id
HAVING bool_and(EXISTS (
    SELECT FROM field_map f JOIN fact t USING(project,rv,rec)
    WHERE (f.project,f.snap,f.rec,f.field)=(b.project,b.snap,r.rec,r.field)
      AND f.visible AND t.fields ? f.field
));
CREATE TEMP TABLE delivery (
    project bigint, snap bigint, doc bigint, binding_version bigint,
    state text NOT NULL, remote_id text, task_id text,
    PRIMARY KEY(project,snap,doc,binding_version),
    FOREIGN KEY(project,snap,doc) REFERENCES member(project,snap,doc),
    CHECK(state IN ('pending','uploaded','sync_required','verifying','ready','failed','unknown')),
    CHECK(state <> 'ready' OR remote_id IS NOT NULL)
);
INSERT INTO delivery VALUES (1,31,1,11,'sync_required','doc-a',NULL);
INSERT INTO delivery VALUES (1,31,1,11,'pending',NULL,NULL) ON CONFLICT DO NOTHING;
INSERT INTO delivery VALUES (1,31,1,12,'ready','doc-b','task-b');
DO $$
BEGIN
    BEGIN
        INSERT INTO fact VALUES (1,7,3,10,201,'{}');
        RAISE EXCEPTION 'unexpected cross-domain record';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO suite_binding VALUES (1,71,33,7);
        RAISE EXCEPTION 'unexpected cross-version binding';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO field_map VALUES (1,32,2,7,1,'total_fen','A4',true);
        RAISE EXCEPTION 'unexpected cross-snapshot member';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    IF (SELECT array_agg(id ORDER BY id) FROM eligible WHERE snap=31) IS DISTINCT FROM ARRAY[1::bigint]
       OR (SELECT array_agg(id ORDER BY id) FROM eligible WHERE snap=32) IS DISTINCT FROM ARRAY[1::bigint,2]
       OR (SELECT count(*) FROM question)<>3
       OR (SELECT count(*) FROM delivery)<>2
       OR NOT EXISTS (SELECT FROM delivery WHERE binding_version=11 AND state='sync_required')
    THEN RAISE EXCEPTION 'evidence coverage or retry failed'; END IF;
END $$;
SELECT 'PASS' AS result, (SELECT count(*) FROM question) AS questions,
       (SELECT count(*) FROM eligible WHERE snap=31) AS pdf,
       (SELECT count(*) FROM eligible WHERE snap=32) AS xlsx,
       (SELECT count(*) FROM delivery) AS targets;
ROLLBACK;
