use super::*;
use sqlx::PgConnection;
use std::time::Instant;

pub async fn worker(s: App) {
    loop {
        let row=sqlx::query("UPDATE tasks SET state='running',updated=now() WHERE id=(SELECT id FROM tasks WHERE state='queued' AND (scheduled_at IS NULL OR scheduled_at<=now()) ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING id,kind,params,version").fetch_optional(&s.db).await;
        if let Ok(Some(r)) = row {
            let t: i64 = r.get("id");
            let app = s.clone();
            let job = tokio::spawn(async move {
                let app = gateway::configured(app).await?;
                let p: Value = r.get("params");
                let ver = r.get("version");
                match r.get::<String, _>("kind").as_str() {
                    "render" => render_task(&app, t, ver, &p).await,
                    "publish" => publish(&app, t, &p).await,
                    "run" => run(&app, t, &p).await,
                    _ => bail!("未知任务"),
                }
            })
            .await
            .unwrap_or_else(|_| Err(anyhow::anyhow!("任务进程异常")));
            let (state, err, result) = match job {
                Ok(v) => ("ready", None, v),
                Err(e) => (
                    "failed",
                    Some(e.to_string().chars().take(300).collect::<String>()),
                    Value::Null,
                ),
            };
            if let Err(e)=sqlx::query("UPDATE tasks SET state=$2,error=$3,result=$4,updated=now() WHERE id=$1 AND state='running'").bind(t).bind(state).bind(err).bind(result).execute(&s.db).await{eprintln!("task {t}: {e}")}
        } else {
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
    }
}
async fn active(s: &App, t: i64) -> Result<()> {
    let state: String = sqlx::query_scalar("SELECT state FROM tasks WHERE id=$1")
        .bind(t)
        .fetch_one(&s.db)
        .await?;
    ensure!(state == "running", "任务已取消");
    Ok(())
}
async fn progress(db: &mut PgConnection, t: i64) -> Result<()> {
    sqlx::query("UPDATE tasks SET done=done+1,updated=now() WHERE id=$1")
        .bind(t)
        .execute(db)
        .await?;
    Ok(())
}
async fn render_task(s: &App, t: i64, ver: i64, p: &Value) -> Result<Value> {
    let formats: Vec<String> = serde_json::from_value(p["formats"].clone())?;
    let mut after = 0;
    loop {
        let rows=sqlx::query_as::<_,(i32,Value)>("SELECT seq,body FROM facts WHERE version=$1 AND seq>$2 AND NOT EXISTS(SELECT 1 FROM members WHERE snapshot=$3 AND members.seq=facts.seq) ORDER BY seq LIMIT 64").bind(ver).bind(after).bind(t).fetch_all(&s.db).await?;
        if rows.is_empty() {
            break;
        }
        for (seq, body) in rows {
            active(s, t).await?;
            let f: domain::Fact = serde_json::from_value(body)?;
            let ext = formats[(seq as usize - 1) % formats.len()].clone();
            let fmt = ext.clone();
            let output = tokio::task::spawn_blocking(move || render::generate(f, &fmt)).await??;
            let digest = hash(&output.bytes);
            let key = format!("lab/r{ver}/s{t}/{seq}-{digest}.{ext}");
            let size = output.bytes.len() as i64;
            s.store
                .put(&key.clone().into(), output.bytes.into())
                .await?;
            let mut tx = s.db.begin().await?;
            sqlx::query("INSERT INTO members VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)")
                .bind(t)
                .bind(ver)
                .bind(seq)
                .bind(ext)
                .bind(key)
                .bind(digest)
                .bind(size)
                .bind(output.positions)
                .bind(output.content)
                .bind(output.checked)
                .execute(&mut *tx)
                .await?;
            progress(&mut tx, t).await?;
            tx.commit().await?;
            after = seq;
        }
    }
    let checked: i64 =
        sqlx::query_scalar("SELECT count(*) FROM members WHERE snapshot=$1 AND checked")
            .bind(t)
            .fetch_one(&s.db)
            .await?;
    Ok(json!({"checked":checked}))
}
async fn publish(s: &App, t: i64, p: &Value) -> Result<Value> {
    let target = gateway::pinned(s, p)?;
    let snap = id(&p["snapshot"])?;
    let list=sqlx::query("SELECT m.seq,ext,object_key,digest,body->>'subject' AS subject,body->'fields'->0->>2 AS probe FROM members m JOIN facts USING(version,seq) WHERE snapshot=$1 AND checked AND NOT EXISTS(SELECT 1 FROM deliveries WHERE publication=$2 AND seq=m.seq AND status='ready') ORDER BY seq").bind(snap).bind(t).fetch_all(&s.db).await?;
    for row in list {
        active(s, t).await?;
        let seq: i32 = row.get("seq");
        if target.remote() {
            sqlx::query("INSERT INTO deliveries VALUES($1,$2,'unknown','{}')")
                .bind(t)
                .bind(seq)
                .execute(&s.db)
                .await?;
        }
        let remote = gateway::deliver(s, target, t, seq, &row).await?;
        let mut tx = s.db.begin().await?;
        sqlx::query("INSERT INTO deliveries VALUES($1,$2,'ready',$3) ON CONFLICT(publication,seq) DO UPDATE SET status='ready',remote=excluded.remote").bind(t).bind(seq).bind(remote).execute(&mut *tx).await?;
        progress(&mut tx, t).await?;
        tx.commit().await?;
    }
    Ok(json!({"published":true}))
}
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields, default)]
struct Policy {
    advanced: advanced::Options,
    angle: String,
    subject: String,
    seed: Option<u32>,
    timeout: u32,
    scoring: String,
    metric: String,
    minimum: u32,
    max_p95: u32,
    min_pairs: u32,
}
impl Default for Policy {
    fn default() -> Self {
        Self {
            advanced: Default::default(),
            angle: String::new(),
            subject: String::new(),
            seed: None,
            timeout: 0,
            scoring: "exact".into(),
            metric: String::new(),
            minimum: 0,
            max_p95: 0,
            min_pairs: 100,
        }
    }
}
impl Policy {
    fn validate(&mut self, agent: bool, memory: bool) -> Result<()> {
        if self.metric.is_empty() {
            self.metric = if agent { "correct" } else { "recall" }.into();
        }
        ensure!(
            if agent {
                self.metric == "correct"
                    || (self.metric == "judged" && self.advanced.judge.is_some())
            } else {
                (self.metric == "memory_pass" && !self.advanced.scenario.is_empty())
                    || matches!(
                        self.metric.as_str(),
                        "recall" | "precision" | "mrr" | "ndcg"
                    )
            },
            "主指标与评测类型不匹配"
        );
        ensure!(
            self.scoring == "exact" || agent && self.scoring == "normalized",
            "不支持该判分规则"
        );
        ensure!(
            self.minimum <= 100
                && self.min_pairs <= 100
                && self.timeout <= 600
                && self.max_p95 <= 600000,
            "阈值或超时超出范围"
        );
        self.subject = self.subject.trim().to_owned();
        ensure!(
            self.subject.is_empty() || memory && self.subject.len() <= 256,
            "请只为记忆库配置用户范围"
        );
        ensure!(self.angle.len() <= 64, "题型无效");
        Ok(())
    }
}
fn answer_match(actual: &str, gold: &str, mode: &str) -> bool {
    let normalize = |s: &str| {
        s.split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    };
    if mode == "normalized" {
        normalize(actual) == normalize(gold)
    } else {
        actual == gold
    }
}
const ELIGIBLE: &str = " FROM questions q JOIN members a USING(version,seq) JOIN members b USING(version,seq) JOIN facts f USING(version,seq) WHERE ($4='' OR split_part(q.body->>'id','/',3)=$4) AND ($5='' OR COALESCE(NULLIF(f.body->>'subject',''),'user-'||q.seq)=$5) AND q.suite=$1 AND a.snapshot=$2 AND b.snapshot=$3 AND a.checked AND b.checked AND a.fields ?& ARRAY(SELECT jsonb_array_elements_text(q.body->'requires')) AND b.fields ?& ARRAY(SELECT jsonb_array_elements_text(q.body->'requires'))";

pub async fn compile(s: &App, db: &mut PgConnection, v: &Value) -> Result<(i64, Value)> {
    strict(
        v,
        &[
            "name",
            "baseline",
            "candidate",
            "k_a",
            "k_b",
            "repeat",
            "limit",
            "agent",
            "baseline_agent",
            "additional",
            "policy",
        ],
    )?;
    let (a, b) = (id(&v["baseline"])?, id(&v["candidate"])?);
    let (ka, kb) = (id(&v["k_a"])?, id(&v["k_b"])?);
    let repeat = id(&v["repeat"])?;
    let limit = id(&v["limit"])?;
    ensure!(
        ka <= 50 && kb <= 50 && repeat <= 10 && limit <= 80000,
        "超出评测预算"
    );
    let mut arms = vec![];
    for (pub_id, k) in [(a, ka), (b, kb)] {
        let p: Value = sqlx::query_scalar(
            "SELECT params FROM tasks WHERE id=$1 AND kind='publish' AND state='ready'",
        )
        .bind(pub_id)
        .fetch_one(&mut *db)
        .await?;
        let target = gateway::pinned(s, &p)?;
        let (suite, ver, snap): (i64, i64, i64) =
            sqlx::query_as("SELECT suite,version,snapshot FROM bindings WHERE id=$1")
                .bind(id(&p["binding"])?)
                .fetch_one(&mut *db)
                .await?;
        arms.push(json!({"memory":target.kind.starts_with("memory"),"publication":pub_id,"target":p["target"],"k":k,"suite":suite,"version":ver,"snapshot":snap}));
    }
    ensure!(
        arms[0]["suite"] == arms[1]["suite"],
        "冲突：两组必须使用同一题集"
    );
    let suite = id(&arms[0]["suite"])?;
    let all: i32 = sqlx::query_scalar("SELECT n FROM suites WHERE id=$1")
        .bind(suite)
        .fetch_one(&mut *db)
        .await?;
    let mut policy: Policy = serde_json::from_value(v.get("policy").cloned().unwrap_or(json!({})))?;
    policy.validate(
        !v["agent"].is_null(),
        arms[0]["memory"] == true && arms[1]["memory"] == true,
    )?;
    let common: i64 = sqlx::query_scalar(&format!("SELECT count(*){ELIGIBLE}"))
        .bind(suite)
        .bind(id(&arms[0]["snapshot"])?)
        .bind(id(&arms[1]["snapshot"])?)
        .bind(&policy.angle)
        .bind(&policy.subject)
        .fetch_one(&mut *db)
        .await?;
    ensure!(common > 0, "该题型和用户范围内没有共同可答题目，请调整筛选");
    let count = common.min(limit);
    let agent = agent_config(db, &v["agent"]).await?;
    let baseline_agent = agent_config(db, &v["baseline_agent"]).await?;
    let extra: Vec<i64> =
        serde_json::from_value(v.get("additional").cloned().unwrap_or(json!([])))?;
    let mut additional = vec![];
    let mut targets = vec![text(&arms[1], "target")?.to_owned()];
    if agent.is_null() {
        ensure!(
            extra.is_empty() && baseline_agent.is_null(),
            "检索评测不支持附加 Agent 参数"
        );
        ensure!(
            arms[0]["memory"] == arms[1]["memory"],
            "知识库与记忆库需分别评测"
        );
    } else {
        ensure!(
            a == b && extra.len() <= 7,
            "Agent 对照需使用同一资料，每组最多八个库"
        );
        for pid in extra {
            let p: Value = sqlx::query_scalar(
                "SELECT params FROM tasks WHERE id=$1 AND kind='publish' AND state='ready'",
            )
            .bind(pid)
            .fetch_one(&mut *db)
            .await?;
            let target = gateway::pinned(s, &p)?;
            ensure!(
                p["snapshot"] == arms[1]["snapshot"] && !targets.contains(&target.name),
                "联合检索需要同一快照的不同资料库"
            );
            targets.push(target.name.clone());
            additional.push(json!({"publication":pid,"target":target.name}));
        }
        for cfg in [&agent, &baseline_agent]
            .into_iter()
            .filter(|x| !x.is_null())
        {
            local::executable(cfg).await?;
            if let Some(resources) = cfg["resources"].as_array() {
                ensure!(
                    targets
                        .iter()
                        .all(|name| resources.iter().any(|r| r == name)),
                    "所选资料库未绑定到 Agent"
                );
            } else {
                ensure!(
                    cfg["publication"] == b && additional.is_empty(),
                    "旧版 Agent 仅支持原发布版本，请编辑生成新版本"
                );
            }
        }
    }
    let kind = if !agent.is_null() {
        "agent"
    } else if arms[0]["memory"] == true {
        "memory"
    } else {
        "knowledge"
    };
    let mode = &policy.advanced;
    let remote = arms.iter().any(|arm| {
        gateway::target(s, arm["target"].as_str().unwrap_or_default()).is_ok_and(|t| t.remote())
    });
    mode.validate(!agent.is_null(), arms[0]["memory"] == true, remote)?;
    ensure!(
        additional.is_empty()
            || (mode.scenario.is_empty() && mode.strategies.iter().all(|x| x.chunk == 0)),
        "切块对比和记忆回放不支持联合检索"
    );
    let judge = agent_config(db, &json!(mode.judge)).await?;
    if !judge.is_null() {
        local::executable(&judge).await?;
        let allowed = judge["resources"]
            .as_array()
            .context("请为裁判绑定资料库")?;
        ensure!(
            targets.iter().all(|name| allowed.iter().any(|r| r == name)),
            "裁判 Agent 未绑定全部评测资料库"
        );
    }
    let estimate = mode.estimate(
        (count * repeat) as u64,
        !agent.is_null(),
        additional.len(),
        !agent.is_null() && baseline_agent.is_null(),
    )?;
    if !mode.scenario.is_empty() && agent.is_null() {
        policy.metric = "memory_pass".into();
    }
    let calls = count * 2 * repeat;
    Ok((
        id(&arms[0]["version"])?,
        json!({"kind":kind,"estimate":estimate,"judge":judge,"policy":policy,"limit":limit,"additional":additional,"agent_id":v["agent"],"baseline_agent_id":v["baseline_agent"],"baseline_agent":baseline_agent,"name":v["name"].as_str().unwrap_or_default().chars().take(80).collect::<String>(),"arms":arms,"agent":agent,"suite":suite,"count":count,"all":all,"eligible":common,"repeat":repeat,"calls":calls}),
    ))
}

async fn agent_config(db: &mut PgConnection, value: &Value) -> Result<Value> {
    if value.is_null() {
        return Ok(Value::Null);
    }
    Ok(sqlx::query_scalar("SELECT config FROM agents WHERE id=$1")
        .bind(id(value)?)
        .fetch_one(db)
        .await?)
}

fn metrics(hits: &[Value], seq: i32, k: usize) -> Value {
    let rank = hits.iter().position(|h| h["seq"] == seq);
    let hit = if rank.is_some() { 1.0 } else { 0.0 };
    json!({"recall":hit,"precision":hit/k as f64,"mrr":rank.map(|r|1./(1+r)as f64).unwrap_or(0.),"rank":rank.map(|r|r+1),"ndcg":rank.map(|r|1./((r+2)as f64).log2()).unwrap_or(0.)})
}
async fn trial(
    s: &App,
    indices: &[gateway::Index],
    seq: i32,
    subject: &str,
    q: &Value,
    k: usize,
    agent: &Value,
    disabled: bool,
    scoring: &str,
    mode: &advanced::Options,
    arm: usize,
    judge: &Value,
) -> Result<Value> {
    let start = Instant::now();
    let prompt = text(q, "prompt")?;
    let strategy = &mode.strategies[arm];
    let query = if mode.scenario == "session" && strategy.latest {
        format!("上次会话提到 {}。{}", text(q, "session_key")?, prompt)
    } else {
        prompt.to_owned()
    };
    let choice = if mode.tools {
        Some(advanced::decision(agent, prompt, disabled).await?)
    } else {
        None
    };
    let action = choice
        .as_ref()
        .and_then(|x| x["answer"].as_str())
        .unwrap_or("search");
    let decision_ms = start.elapsed().as_secs_f64() * 1000.;
    let search_start = Instant::now();
    let hits = if disabled || action != "search" {
        vec![]
    } else {
        let fallback = format!("user-{seq}");
        let user = if subject.is_empty() {
            fallback.as_str()
        } else {
            subject
        };
        if indices.len() == 1 {
            let scope = if mode.scenario == "abstain" {
                format!("lab-unseen-{seq}")
            } else {
                user.to_owned()
            };
            indices[0].ranked(s, &query, &scope, k, strategy).await?
        } else {
            let mut fused = std::collections::BTreeMap::<i64, (f64, Value)>::new();
            for index in indices {
                for (rank, hit) in index
                    .ranked(s, prompt, user, k, strategy)
                    .await?
                    .into_iter()
                    .enumerate()
                {
                    let entry = fused.entry(id(&hit["seq"])?).or_insert((0., hit));
                    entry.0 += 1. / (61 + rank) as f64;
                }
            }
            let mut ordered = fused.into_values().collect::<Vec<_>>();
            ordered.sort_by(|a, b| b.0.total_cmp(&a.0));
            ordered
                .into_iter()
                .take(k)
                .map(|(score, mut hit)| {
                    hit["score"] = json!(score);
                    hit
                })
                .collect()
        }
    };
    let elapsed = search_start.elapsed().as_secs_f64() * 1000.;
    let mut out = if disabled {
        json!({})
    } else {
        let valid = hits
            .iter()
            .map(|h| {
                if matches!(
                    h["chunk_id"].as_str(),
                    Some("stale" | "deleted" | "unverified")
                ) {
                    Value::Null
                } else {
                    h.clone()
                }
            })
            .collect::<Vec<_>>();
        metrics(&valid, seq, k)
    };
    if !disabled {
        out["search_ms"] = json!(elapsed)
    }
    if !mode.scenario.is_empty() && !disabled {
        let negative = matches!(mode.scenario.as_str(), "forget" | "abstain");
        let passed = if negative {
            hits.is_empty()
        } else {
            out["recall"] == 1.0
                && !hits
                    .iter()
                    .any(|h| matches!(h["chunk_id"].as_str(), Some("stale" | "unverified")))
        };
        out["memory_pass"] = json!(if passed { 1. } else { 0. });
        if negative {
            for key in ["recall", "precision", "mrr", "ndcg"] {
                out.as_object_mut().unwrap().remove(key);
            }
        }
        out["trajectory"] = json!([{"step":"首会话写入","record":seq},{"step":"会话事件","type":mode.scenario,"resolve":strategy.latest},{"step":"新会话检索","query":query,"hits":hits.len(),"pass":passed}]);
    }
    if mode.tools {
        out["tool_ok"] = json!(if action == if disabled { "skip" } else { "search" } {
            1.
        } else {
            0.
        });
    }
    if !agent.is_null() {
        let model = Instant::now();
        let a = advanced::respond(
            agent,
            judge,
            prompt,
            text(q, "answer")?,
            &hits,
            seq,
            mode,
            choice,
            &mut out,
        )
        .await?;
        out["model_ms"] = json!(
            (model.elapsed().as_secs_f64() * 1000. + decision_ms
                - out["judge_ms"].as_f64().unwrap_or(0.))
            .max(0.)
        );
        out["correct"] = json!(
            if answer_match(text(&a, "answer")?, text(q, "answer")?, scoring) {
                1.0
            } else {
                0.0
            }
        );
        if matches!(mode.scenario.as_str(), "forget" | "abstain") {
            out["refusal"] = out["correct"].clone();
        }
        out.as_object_mut()
            .unwrap()
            .extend(a.as_object().unwrap().clone());
    }
    out["ms"] = json!(
        (start.elapsed().as_secs_f64() * 1000. - out["judge_ms"].as_f64().unwrap_or(0.)).max(0.)
    );
    out["hits"] = json!(
        hits.iter()
            .map(|h| json!({"seq":h["seq"],"score":h["score"],"chunk_id":h["chunk_id"]}))
            .collect::<Vec<_>>()
    );
    Ok(out)
}
async fn run(s: &App, t: i64, p: &Value) -> Result<Value> {
    let a = &p["arms"][0];
    let b = &p["arms"][1];
    let mut db = s.db.acquire().await?;
    let policy: Policy = serde_json::from_value(p.get("policy").cloned().unwrap_or(json!({})))?;
    let mode = &policy.advanced;
    let mut indices = Vec::new();
    for (arm, item) in [a, b].into_iter().enumerate() {
        let mut index = gateway::Index::load(s, &mut db, id(&item["publication"])?).await?;
        index.project(&mode.strategies[arm], &mode.scenario)?;
        let mut group = vec![index];
        if let Some(extra) = p["additional"].as_array() {
            for row in extra {
                group.push(gateway::Index::load(s, &mut db, id(&row["publication"])?).await?);
            }
        }
        indices.push(Arc::new(group));
    }
    let query = format!(
        "SELECT q.seq,q.pos,q.body,f.body->>'subject' AS subject {ELIGIBLE} ORDER BY CASE WHEN $6::bigint IS NOT NULL THEN md5((q.body->>'id') || ':' || $6::text) END,q.seq,q.pos LIMIT $7"
    );
    let rows = sqlx::query(&query)
        .bind(id(&p["suite"])?)
        .bind(id(&a["snapshot"])?)
        .bind(id(&b["snapshot"])?)
        .bind(&policy.angle)
        .bind(&policy.subject)
        .bind(policy.seed.map(i64::from))
        .bind(id(&p["count"])?)
        .fetch_all(&mut *db)
        .await?;
    ensure!(rows.len() as i64 == id(&p["count"])?, "可答范围发生变化");
    drop(db);
    let mut pool = tokio::task::JoinSet::new();
    let mut launched = 0u64;
    let wall = Instant::now();
    let config = Arc::new(p.clone());
    let settings = Arc::new(policy);
    let concurrency = settings.advanced.concurrency.max(1);
    for rep in 1..=id(&p["repeat"])? as i32 {
        for r in &rows {
            let seq: i32 = r.get("seq");
            let pos: i32 = r.get("pos");
            for arm in 0..2 {
                if pool.len() >= concurrency {
                    pool.join_next().await.unwrap()??;
                }
                let idx = indices[arm].clone();
                let mut q: Value = r.get("body");
                if settings.advanced.scenario == "session" {
                    session_question(&mut q)?;
                }
                if !p["agent"].is_null()
                    && matches!(settings.advanced.scenario.as_str(), "forget" | "abstain")
                {
                    q["answer"] = json!("未知");
                }
                let owner: String = r.get("subject");
                let disabled = arm == 0 && !p["agent"].is_null() && p["baseline_agent"].is_null();
                active(s, t).await?;
                let prior:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM trials WHERE run=$1 AND seq=$2 AND pos=$3 AND rep=$4 AND arm=$5)").bind(t).bind(seq).bind(pos).bind(rep).bind(arm as i32).fetch_one(&s.db).await?;
                if prior {
                    continue;
                }
                let app = s.clone();
                let policy = settings.clone();
                let p = config.clone();
                launched += 1;
                pool.spawn(async move {
                    let s = &app;
                    let k = id(&p["arms"][arm]["k"])? as usize;
                    let attempt = trial(
                        s,
                        &idx,
                        seq,
                        &owner,
                        &q,
                        k,
                        if arm == 0 && !p["baseline_agent"].is_null() {
                            &p["baseline_agent"]
                        } else {
                            &p["agent"]
                        },
                        disabled,
                        &policy.scoring,
                        &policy.advanced,
                        arm,
                        &p["judge"],
                    );
                    let outcome = if policy.timeout > 0 {
                        tokio::time::timeout(
                            std::time::Duration::from_secs(policy.timeout.into()),
                            attempt,
                        )
                        .await
                        .unwrap_or_else(|_| Err(anyhow::anyhow!("单组单题执行超时")))
                    } else {
                        attempt.await
                    };
                    let mut data = outcome.unwrap_or_else(|e| json!({"error":e.to_string()}));
                    data["prompt"] = q["prompt"].clone();
                    data["gold"] = q["answer"].clone();
                    data["qid"] = q["id"].clone();
                    let mut tx = s.db.begin().await?;
                    sqlx::query("INSERT INTO trials VALUES($1,$2,$3,$4,$5,$6)")
                        .bind(t)
                        .bind(seq)
                        .bind(pos)
                        .bind(rep)
                        .bind(arm as i32)
                        .bind(data)
                        .execute(&mut *tx)
                        .await?;
                    progress(&mut tx, t).await?;
                    tx.commit().await?;
                    Ok::<(), anyhow::Error>(())
                });
            }
        }
    }
    while let Some(outcome) = pool.join_next().await {
        outcome??;
    }
    let seconds = wall.elapsed().as_secs_f64();
    let policy = &settings;
    let mut result = report::analyze(s, t, &policy.metric).await?;
    result["throughput"] = json!({"attempts":launched,"seconds":seconds,"concurrency":concurrency,"per_second":launched as f64/seconds.max(0.000001)});
    if !policy.metric.is_empty() {
        let b = &result["arms"][1];
        let rate = b["matched"].as_f64().unwrap_or(0.) * 100.
            / b["attempts"].as_f64().unwrap_or(1.).max(1.);
        let score = b[&policy.metric]["mean"].as_f64().map(|x| x * 100.);
        let latency = b["ms"]["p95"].as_f64();
        let passed = score.is_some_and(|x| x >= policy.minimum as f64)
            && rate >= policy.min_pairs as f64
            && (policy.max_p95 == 0 || latency.is_some_and(|ms| ms <= policy.max_p95 as f64));
        result["acceptance"] = json!({"passed":passed,"score":score,"paired":rate,"p95":latency});
    }
    Ok(result)
}
fn session_question(q: &mut Value) -> Result<()> {
    let prompt = text(q, "prompt")?;
    let key = if q["requires"][0] == "invoice_no" {
        let no: String = prompt.chars().take_while(char::is_ascii_digit).collect();
        ensure!(no.len() == 20, "问题缺少可回放的发票号码");
        no
    } else {
        text(q, "record_id")?.to_owned()
    };
    let tail = prompt
        .strip_prefix(&key)
        .context("问题缺少可回放的业务编号")?;
    q["prompt"] = json!(format!("上次讨论的记录{tail}"));
    q["session_key"] = json!(key);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn session_identifiers() {
        for (key, field) in [("26000000000000000001", "invoice_no"), ("inv-1", "id")] {
            let mut q =
                json!({"record_id":"inv-1","requires":[field],"prompt":format!("{key}的日期？")});
            session_question(&mut q).unwrap();
            assert_eq!(q["session_key"], key);
            assert_eq!(q["prompt"], "上次讨论的记录的日期？");
            assert_eq!(q["record_id"], "inv-1");
        }
    }
    #[test]
    fn policy_constraints() {
        let mut p = Policy {
            subject: "user-1".into(),
            ..Policy::default()
        };
        assert!(p.validate(false, false).is_err());
        assert!(p.validate(false, true).is_ok());
        assert!(p.validate(true, true).is_err());
        assert!(!answer_match("AB  C", "ab c", "exact"));
        assert!(answer_match("AB  C", "ab c", "normalized"));
        assert!(!answer_match("1 2", "12", "normalized"));
    }
    #[test]
    fn score_rank() {
        let v = metrics(&[json!({"seq":1}), json!({"seq":2})], 2, 5);
        assert_eq!(v["precision"], 0.2);
        assert_eq!(v["mrr"], 0.5);
        assert_eq!(v["recall"], 1.);
        assert_eq!(metrics(&[], 1, 5)["recall"], 0.);
    }
}
