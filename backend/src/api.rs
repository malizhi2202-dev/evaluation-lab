use super::*;
use sqlx::PgConnection;
use std::collections::HashMap;
type Params = HashMap<String, String>;

use axum::{
    http::{Method, Uri, header::LOCATION},
    routing::{patch, put},
};

pub fn routes() -> Router<App> {
    Router::new()
        .route("/workspace", get(summary))
        .route("/templates", get(templates))
        .route("/runtimes", get(local::discover))
        .route("/files/{task}/{seq}", get(file))
        .route("/agents", get(collection).post(write))
        .route("/agents/{id}", get(resource))
        .route("/connections", get(connections).post(write))
        .route("/connection-checks", post(write))
        .route("/extensions", get(collection).post(write))
        .route("/extensions/{id}", get(resource))
        .route("/record-versions", get(collection).post(write))
        .route("/record-versions/{id}", get(resource).patch(write))
        .route("/record-versions/{id}/records", get(read))
        .route("/record-versions/{id}/suites", post(write))
        .route("/record-versions/{id}/renders", post(write))
        .route("/suites", get(collection))
        .route("/suites/{id}", get(resource))
        .route("/suites/{id}/questions", get(read))
        .route("/suites/{id}/bindings", post(write))
        .route("/bindings/{id}", get(resource))
        .route("/snapshots/{id}/members", get(read))
        .route("/snapshots/{id}/members/{seq}", patch(write))
        .route("/publications", get(collection).post(write))
        .route("/publications/{id}", get(resource))
        .route("/snapshots", get(collection))
        .route("/snapshots/{id}", get(resource))
        .route("/publications/{id}/deliveries", get(read))
        .route("/searches", post(write))
        .route("/plans", get(collection).post(write))
        .route("/plans/{hash}", get(plan))
        .route("/plans/{hash}/bookmark", put(write).get(bookmark))
        .route("/runs", get(collection).post(write))
        .route("/run-batches", post(write))
        .route("/runs/{id}", get(resource))
        .route("/runs/{id}/report", get(resource))
        .route("/runs/{id}/diff", get(read))
        .route("/tasks", get(collection))
        .route("/tasks/{id}", get(resource).patch(write))
        .route("/tasks/{id}/events", get(read))
}
async fn connections(State(s): State<App>) -> Reply {
    let s = gateway::configured(s).await?;
    Ok(Json(
        json!({"items":s.config.iter().map(gateway::Target::public).collect::<Vec<_>>() }),
    ))
}
fn source(name: &str) -> &'static str {
    match name {
        "record-versions" => "versions",
        "agents" => "agents",
        "extensions" => "extensions",
        "suites" => "suites",
        "bindings" => "bindings",
        "tasks" => "tasks",
        "publications" => "(SELECT * FROM tasks WHERE kind='publish')",
        "snapshots" => "(SELECT * FROM tasks WHERE kind='render')",
        "runs" => "(SELECT * FROM tasks WHERE kind='run')",
        "plans" => {
            "(SELECT p.*,b.created IS NOT NULL AS bookmarked FROM plans p LEFT JOIN saved_plans b USING(hash))"
        }
        _ => unreachable!("route must reference a known collection"),
    }
}
async fn collection(State(s): State<App>, uri: Uri, Query(p): Query<Params>) -> Reply {
    let name = uri.path().trim_start_matches('/');
    let order = if name == "plans" { "hash" } else { "id" };
    let (offset, limit) = pagination(&p);
    let sql = format!(
        "SELECT to_jsonb(x) FROM {} x ORDER BY {order} DESC LIMIT $1 OFFSET $2",
        source(name)
    );
    let rows = sqlx::query_scalar(&sql)
        .bind(limit + 1)
        .bind(offset)
        .fetch_all(&s.db)
        .await?;
    page(rows, offset, limit)
}
async fn resource(State(s): State<App>, uri: Uri, Path(id): Path<i64>) -> Reply {
    let name = uri.path().split('/').nth(1).unwrap();
    let sql = if uri.path().ends_with("/report") {
        "SELECT result FROM tasks WHERE kind='run' AND id=$1 AND state='ready'".to_owned()
    } else {
        format!("SELECT to_jsonb(x) FROM {} x WHERE id=$1", source(name))
    };
    Ok(Json(
        sqlx::query_scalar(&sql).bind(id).fetch_one(&s.db).await?,
    ))
}
async fn bookmark(State(s): State<App>, Path(hash): Path<String>) -> Reply {
    Ok(Json(
        sqlx::query_scalar("SELECT to_jsonb(b) FROM saved_plans b WHERE hash=$1")
            .bind(hash)
            .fetch_one(&s.db)
            .await?,
    ))
}
async fn plan(State(s): State<App>, Path(hash): Path<String>) -> Reply {
    let sql = format!(
        "SELECT to_jsonb(x) FROM {} x WHERE hash=$1",
        source("plans")
    );
    Ok(Json(
        sqlx::query_scalar(&sql).bind(hash).fetch_one(&s.db).await?,
    ))
}
pub async fn health(State(s): State<App>) -> Reply {
    sqlx::query("SELECT 1").execute(&s.db).await?;
    Ok(Json(json!({"service":"evaluation-lab","ok":true})))
}
pub async fn summary(State(s): State<App>) -> Reply {
    let s = gateway::configured(s).await?;
    let mut data = json!({
        "catalog": *domain::CATALOG,
        "targets": s.config.iter().map(gateway::Target::public).collect::<Vec<_>>(),
    });
    for (key, q) in [
        ("versions", "SELECT * FROM versions ORDER BY id DESC"),
        (
            "plans",
            "SELECT hash,version,params,created FROM saved_plans JOIN plans USING(hash) ORDER BY created DESC",
        ),
        ("extensions", "SELECT * FROM extensions ORDER BY id DESC"),
        ("probes", "SELECT * FROM probes"),
        ("suites", "SELECT * FROM suites ORDER BY id DESC"),
        ("tasks", "SELECT * FROM tasks ORDER BY id DESC LIMIT 500"),
        ("agents", "SELECT * FROM agents ORDER BY id DESC"),
        ("bindings", "SELECT * FROM bindings ORDER BY id DESC"),
    ] {
        data[key] = arr(
            sqlx::query_scalar(&format!("SELECT to_jsonb(x) FROM ({q}) x"))
                .fetch_all(&s.db)
                .await?,
        );
    }
    Ok(Json(data))
}
pub async fn templates(Query(p): Query<Params>) -> Reply {
    let d = p.get("domain").context("请选择领域")?;
    let c = p.get("category").context("请选择小类")?;
    domain::build(d, c, 1, 0)?;
    let formats = domain::formats(d, c);
    if let Some(ext) = p.get("format") {
        if !formats.contains(&ext.as_str()) {
            return Err(anyhow::anyhow!("没有匹配的模板").into());
        }
    }
    Ok(Json(
        json!({"version":domain::template(d,c),"formats":formats,"layout":if domain::invoice(d,c){"数电发票 · 票面与字段导出"}else{"行业字段导出"}}),
    ))
}
pub async fn file(
    State(s): State<App>,
    Path((task, seq)): Path<(i64, i32)>,
) -> std::result::Result<Response, Error> {
    let (key,ext,digest):(String,String,String)=sqlx::query_as("SELECT object_key,ext,digest FROM members JOIN tasks ON tasks.id=snapshot WHERE snapshot=$1 AND seq=$2 AND state='ready'").bind(task).bind(seq).fetch_one(&s.db).await?;
    let bytes = s.store.get(&key.into()).await?.bytes().await?;
    if hash(&bytes) != digest {
        return Err(anyhow::anyhow!("文件校验失败").into());
    }
    let (mime, mode) = match ext.as_str() {
        "pdf" => ("application/pdf", "inline"),
        "jpg" => ("image/jpeg", "inline"),
        "png" => ("image/png", "inline"),
        "md" | "txt" | "json" => ("text/plain; charset=utf-8", "inline"),
        _ => ("application/octet-stream", "attachment"),
    };
    Ok((
        [
            ("content-type", mime),
            (
                "content-disposition",
                &format!("{mode}; filename=doc-{task}-{seq}.{ext}"),
            ),
        ],
        bytes,
    )
        .into_response())
}
fn pagination(p: &Params) -> (i64, i64) {
    let offset = p
        .get("offset")
        .and_then(|x| x.parse::<i64>().ok())
        .unwrap_or(0)
        .clamp(0, i64::MAX - 500);
    let limit = p
        .get("limit")
        .and_then(|x| x.parse::<i64>().ok())
        .unwrap_or(30)
        .clamp(1, 500);
    (offset, limit)
}
fn page(mut rows: Vec<Value>, offset: i64, limit: i64) -> Reply {
    let next = (rows.len() > limit as usize).then_some(offset + limit);
    rows.truncate(limit as usize);
    Ok(Json(json!({"items":rows,"next":next})))
}

async fn read(
    State(s): State<App>,
    uri: Uri,
    Path(n): Path<i64>,
    Query(p): Query<Params>,
) -> Reply {
    let parts = uri
        .path()
        .trim_start_matches('/')
        .split('/')
        .collect::<Vec<_>>();
    let (offset, limit) = pagination(&p);
    let mut filter = p.get("formats").cloned().unwrap_or_default();
    let query = match parts.as_slice() {
        ["record-versions", _, "records"] => {
            "SELECT jsonb_build_object('seq',seq,'body',body) FROM facts WHERE version=$1 ORDER BY seq"
        }
        ["suites", _, "questions"] => {
            "SELECT body||jsonb_build_object('seq',seq,'pos',pos) FROM questions WHERE suite=$1 ORDER BY seq,pos"
        }
        ["snapshots", _, "members"] => {
            "SELECT to_jsonb(m)-'content'-'object_key' FROM members m WHERE snapshot=$1 AND ($4='' OR ext=ANY(string_to_array($4,','))) ORDER BY seq"
        }
        ["publications", _, "deliveries"] => {
            "SELECT to_jsonb(d) FROM deliveries d WHERE publication=$1 ORDER BY seq"
        }
        ["tasks", _, "events"] => "SELECT to_jsonb(e) FROM events e WHERE task=$1 ORDER BY id",
        ["runs", _, "diff"] => {
            filter = p.get("change").cloned().unwrap_or_default();
            r#"SELECT jsonb_build_object('seq',seq,'pos',pos,'rep',rep,'arms',jsonb_build_array(a.body,b.body))
               FROM trials a JOIN trials b USING(run,seq,pos,rep)
               JOIN (SELECT id, COALESCE(NULLIF(params#>>'{policy,metric}',''),CASE WHEN params->>'agent' IS NULL THEN 'recall' ELSE 'correct' END) AS metric FROM tasks) t ON t.id=a.run
               WHERE a.run=$1 AND a.arm=0 AND b.arm=1 AND ($4='' OR $4=CASE
                 WHEN a.body ? 'error' OR b.body ? 'error' OR a.body->>metric IS NULL OR b.body->>metric IS NULL THEN '缺失'
                 WHEN a.body->metric=b.body->metric THEN '持平'
                 WHEN a.body->metric<b.body->metric THEN '改善'
                 ELSE '退化' END)
               ORDER BY seq,pos,rep"#
        }
        _ => return Err(anyhow::anyhow!("未知接口").into()),
    };
    let sql = format!("{query} LIMIT $2 OFFSET $3");
    let mut request = sqlx::query_scalar::<_, Value>(&sql)
        .bind(n)
        .bind(limit + 1)
        .bind(offset);
    if query.contains("$4") {
        request = request.bind(filter)
    }
    page(request.fetch_all(&s.db).await?, offset, limit)
}

pub async fn write(
    State(s): State<App>,
    uri: Uri,
    method: Method,
    h: HeaderMap,
    Json(v): Json<Value>,
) -> std::result::Result<Response, Error> {
    let s = gateway::configured(s).await?;
    let op = uri.path().trim_start_matches('/');
    if op == "searches" {
        return Ok(Json(gateway::search_api(&s, &v).await?).into_response());
    }
    if op == "connection-checks" {
        let start = std::time::Instant::now();
        let name = text(&v, "target")?;
        gateway::target(&s, name)?;
        let res = gateway::probe(&s, &v).await;
        sqlx::query("INSERT INTO probes VALUES($1,$2,now(),$3) ON CONFLICT(target) DO UPDATE SET ok=excluded.ok, checked=excluded.checked, elapsed_ms=excluded.elapsed_ms").bind(name).bind(res.is_ok()).bind(start.elapsed().as_secs_f64()*1000.).execute(&s.db).await?;
        return Ok(Json(res?).into_response());
    }
    let mut tx = s.db.begin().await?;
    let value = if h.contains_key("Idempotency-Key") {
        let operation = format!("{method} {op}");
        let key = h
            .get("Idempotency-Key")
            .and_then(|x| x.to_str().ok())
            .filter(|x| !x.is_empty() && x.len() < 150)
            .context("请提供 Idempotency-Key")?;
        let insert =
            sqlx::query("INSERT INTO commands VALUES($1,$2,$3,'{}') ON CONFLICT DO NOTHING")
                .bind(key)
                .bind(&operation)
                .bind(&v)
                .execute(&mut *tx)
                .await?;
        if insert.rows_affected() == 0 {
            sqlx::query_scalar("SELECT result FROM commands WHERE idem=$1 AND op=$2 AND body=$3")
                .bind(key)
                .bind(&operation)
                .bind(&v)
                .fetch_optional(&mut *tx)
                .await?
                .context("冲突：相同请求键的内容不同")?
        } else {
            let r = mutate(&s, &mut tx, op, &v).await?;
            sqlx::query("UPDATE commands SET result=$1 WHERE idem=$2")
                .bind(&r)
                .bind(key)
                .execute(&mut *tx)
                .await?;
            r
        }
    } else {
        mutate(&s, &mut tx, op, &v).await?
    };
    tx.commit().await?;
    let status = if value.get("task_ids").is_some() {
        StatusCode::ACCEPTED
    } else if value["created"].as_bool().unwrap_or(method == Method::POST) {
        StatusCode::CREATED
    } else {
        StatusCode::OK
    };
    let location = if let Some(task) = value["task_ids"].as_array().filter(|ids| ids.len() == 1) {
        Some(format!("tasks/{}", task[0]))
    } else if method == Method::PUT {
        Some(op.to_owned())
    } else if method == Method::POST {
        [
            ("agent", "agents"),
            ("suite", "suites"),
            ("extension", "extensions"),
            ("version", "record-versions"),
            ("hash", "plans"),
        ]
        .iter()
        .find_map(|(k, name)| {
            value.get(*k).map(|id| {
                format!(
                    "{name}/{}",
                    id.as_str()
                        .map(str::to_owned)
                        .unwrap_or_else(|| id.to_string())
                )
            })
        })
    } else {
        None
    };
    let mut response = (status, Json(value)).into_response();
    if let Some(path) = location {
        response
            .headers_mut()
            .insert(LOCATION, format!("/api/v1/{path}").parse().unwrap());
    }
    Ok(response)
}
async fn enqueue(
    db: &mut PgConnection,
    k: &str,
    version: i64,
    params: &Value,
    n: i32,
) -> Result<i64> {
    Ok(sqlx::query_scalar(
        "INSERT INTO tasks(kind,version,params,total) VALUES($1,$2,$3,$4) RETURNING id",
    )
    .bind(k)
    .bind(version)
    .bind(params)
    .bind(n)
    .fetch_one(db)
    .await?)
}
async fn mutate(s: &App, db: &mut PgConnection, op: &str, v: &Value) -> Result<Value> {
    let parts = op.split('/').collect::<Vec<_>>();
    let rid = || -> Result<i64> { Ok(parts.get(1).context("缺少编号")?.parse()?) };
    match parts.as_slice() {
        ["connections"] => gateway::register(s, db, v).await,
        ["extensions"] => {
            strict(v, &["kind", "name", "content"])?;
            let (kind, name, content) = (text(v, "kind")?, text(v, "name")?, text(v, "content")?);
            ensure!(
                matches!(kind, "mcp" | "skill") && name.len() <= 120,
                "扩展类型或名称无效"
            );
            if kind == "mcp" {
                let url = reqwest::Url::parse(content)?;
                ensure!(
                    matches!(url.scheme(), "http" | "https")
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url.query().is_none()
                        && url.fragment().is_none(),
                    "仅登记无凭据的 HTTP(S) 地址"
                );
            }
            let n:Option<i64> = sqlx::query_scalar(
                "INSERT INTO extensions(kind,name,content) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",
            )
            .bind(kind)
            .bind(name)
            .bind(content)
            .fetch_optional(db)
            .await?;
            let id = n.context("冲突：名称已存在")?;
            Ok(json!({"extension":id}))
        }

        ["record-versions"] => {
            strict(v, &["name", "domain", "category", "count", "seed"])?;
            let (name, d, c) = (text(v, "name")?, text(v, "domain")?, text(v, "category")?);
            let n = i32::try_from(id(&v["count"])?)?;
            let seed = v["seed"].as_i64().unwrap_or(0);
            let records = domain::build(d, c, n, seed)?;
            let ver:i64=sqlx::query_scalar("INSERT INTO versions(name,domain,category,seed,n) VALUES($1,$2,$3,$4,$5) RETURNING id").bind(name).bind(d).bind(c).bind(seed).bind(n).fetch_one(&mut *db).await?;
            sqlx::query("INSERT INTO facts SELECT $1,ord,body FROM jsonb_array_elements($2) WITH ORDINALITY x(body,ord)").bind(ver).bind(json!(records)).execute(db).await?;
            Ok(json!({"version":ver,"count":n}))
        }
        ["record-versions", _] => {
            strict(v, &["frozen", "revision"])?;
            ensure!(v["frozen"] == true, "仅允许冻结版本");
            let ver = rid()?;
            ensure!(v["revision"] == 1, "冲突：记录修订号不一致");
            let res=sqlx::query("UPDATE versions SET frozen=true WHERE id=$1 AND NOT frozen AND n=(SELECT count(distinct body->>'key') FROM facts WHERE version=$1)").bind(ver).execute(db).await?;
            ensure!(res.rows_affected() == 1, "冲突：版本已冻结或记录不完整");
            Ok(json!({"version":ver,"frozen":true}))
        }
        ["record-versions", _, action @ ("suites" | "renders")] => {
            let ver = rid()?;
            let (d, c, n, frozen): (String, String, i32, bool) =
                sqlx::query_as("SELECT domain,category,n,frozen FROM versions WHERE id=$1")
                    .bind(ver)
                    .fetch_one(&mut *db)
                    .await?;
            ensure!(frozen, "冲突：请先审核并冻结标准记录");
            if *action == "suites" {
                strict(v, &["angles", "max_questions"])?;
                let angles: Vec<String> =
                    serde_json::from_value(v.get("angles").cloned().unwrap_or(json!([])))?;
                let max = v["max_questions"].as_u64().unwrap_or(80000).min(80000) as usize;
                let rows = sqlx::query_as::<_, (i32, Value)>(
                    "SELECT seq,body FROM facts WHERE version=$1 ORDER BY seq",
                )
                .bind(ver)
                .fetch_all(&mut *db)
                .await?;
                let mut all = vec![];
                for (seq, f) in rows {
                    for (pos, mut q) in domain::questions(&serde_json::from_value(f)?)?
                        .into_iter()
                        .enumerate()
                    {
                        let kind = q["id"]
                            .as_str()
                            .unwrap()
                            .rsplit('/')
                            .next()
                            .unwrap()
                            .to_string();
                        if !angles.is_empty() && !angles.contains(&kind) {
                            continue;
                        }
                        q["id"] = json!(format!("R{ver}/{seq}/{kind}"));
                        all.push(json!({"seq":seq,"pos":pos,"body":q}));
                        if all.len() >= max {
                            break;
                        }
                    }
                    if all.len() >= max {
                        break;
                    }
                }
                ensure!(!all.is_empty() && max > 0, "没有适用的题目");
                let suite: i64 = sqlx::query_scalar(
                    "INSERT INTO suites(version,angles,n) VALUES($1,$2,$3) RETURNING id",
                )
                .bind(ver)
                .bind(json!(angles))
                .bind(all.len() as i32)
                .fetch_one(&mut *db)
                .await?;
                sqlx::query("INSERT INTO questions SELECT $1,$2,x.seq,x.pos,x.body FROM jsonb_to_recordset($3) x(seq int,pos int,body jsonb)").bind(suite).bind(ver).bind(json!(all)).execute(db).await?;
                return Ok(json!({"suite":suite,"count":all.len()}));
            }
            strict(v, &["formats", "mode", "template_version"])?;
            let formats: Vec<String> = serde_json::from_value(v["formats"].clone())?;
            let mode = text(v, "mode")?;
            ensure!(
                matches!(mode, "paired" | "mixed") && !formats.is_empty(),
                "请选择格式和模式"
            );
            ensure!(
                v["template_version"] == domain::template(&d, &c),
                "模板与小类不符"
            );
            for (i, ext) in formats.iter().enumerate() {
                ensure!(
                    !formats[..i].contains(ext) && domain::formats(&d, &c).contains(&ext.as_str()),
                    "格式重复或没有可用模板：{ext}"
                );
            }
            let mut tasks = vec![];
            if mode == "mixed" {
                tasks.push(enqueue(db, "render", ver, v, n).await?)
            } else {
                for ext in formats {
                    let mut p = v.clone();
                    p["formats"] = json!([ext]);
                    tasks.push(enqueue(db, "render", ver, &p, n).await?)
                }
            }
            Ok(json!({"task_ids":tasks}))
        }
        ["snapshots", _, "members", member] => {
            let snapshot = rid()?;
            strict(v, &["checked"])?;
            let seq = member.parse::<i32>()?;
            ensure!(v["checked"] == true, "请确认人工核验结果");
            let res=sqlx::query("UPDATE members m SET checked=true WHERE snapshot=$1 AND seq=$2 AND NOT checked AND EXISTS(SELECT 1 FROM tasks WHERE id=$1 AND state='ready') AND NOT EXISTS(SELECT 1 FROM bindings WHERE snapshot=$1)").bind(snapshot).bind(seq).execute(db).await?;
            ensure!(res.rows_affected() == 1, "冲突：文件已核准或快照已绑定");
            Ok(json!({"checked":true}))
        }
        ["suites", _, "bindings"] => {
            let suite = rid()?;
            let ids: Vec<i64> = serde_json::from_value(v["snapshot_ids"].clone())?;
            ensure!(!ids.is_empty(), "请选择快照");
            let mut out = vec![];
            for snap in ids {
                let row=sqlx::query("SELECT s.version,s.n FROM suites s JOIN tasks t ON s.version=t.version WHERE t.kind='render' AND t.state='ready' AND t.id=$1 AND s.id=$2").bind(snap).bind(suite).fetch_optional(&mut *db).await?.context("冲突：题集和快照版本不一致或尚未完成")?;
                let n:i64=sqlx::query_scalar("SELECT count(*) FROM questions q JOIN members m USING(version,seq) WHERE q.suite=$1 AND m.snapshot=$2 AND checked AND fields ?& ARRAY(SELECT jsonb_array_elements_text(q.body->'requires'))").bind(suite).bind(snap).fetch_one(&mut *db).await?;
                ensure!(n > 0, "尚无通过核验且证据完整的题目");
                let b:i64=sqlx::query_scalar("INSERT INTO bindings(version,suite,snapshot,eligible) VALUES($1,$2,$3,$4) ON CONFLICT(suite,snapshot) DO UPDATE SET eligible=excluded.eligible RETURNING id").bind(row.get::<i64,_>("version")).bind(suite).bind(snap).bind(n as i32).fetch_one(&mut *db).await?;
                out.push(json!({"binding":b,"eligible":n,"total":row.get::<i32,_>("n")}))
            }
            Ok(json!({"bindings":out}))
        }
        ["publications"] => {
            let b = id(&v["binding"])?;
            let target = gateway::target(s, text(v, "target")?)?;
            let (ver, snap): (i64, i64) =
                sqlx::query_as("SELECT version,snapshot FROM bindings WHERE id=$1")
                    .bind(b)
                    .fetch_one(&mut *db)
                    .await?;
            let memory = target.kind.starts_with("memory");
            ensure!(target.accepts(memory), "请选择知识库或记忆库");
            let count:i64=sqlx::query_scalar("SELECT count(*) FROM members WHERE snapshot=$1 AND checked AND ($2 OR content<>'')").bind(snap).bind(target.remote()).fetch_one(&mut *db).await?;
            let total: i64 =
                sqlx::query_scalar("SELECT count(*) FROM members WHERE snapshot=$1 AND checked")
                    .bind(snap)
                    .fetch_one(&mut *db)
                    .await?;
            ensure!(
                count == total && count > 0,
                "本地检索未配置 OCR，请选用文字快照"
            );
            let task=enqueue(db,"publish",ver,&json!({"memory":memory,"binding":b,"snapshot":snap,"target":target.name,"fingerprint":target.fingerprint()}),count as i32).await?;
            Ok(json!({"task_ids":[task]}))
        }
        ["agents"] => {
            strict(
                v,
                &[
                    "name",
                    "runtime",
                    "avatar",
                    "description",
                    "starters",
                    "effort",
                    "model",
                    "instructions",
                    "publication",
                    "resources",
                    "skills",
                ],
            )?;
            text(v, "name")?;
            text(v, "instructions")?;
            let rt = local::resolve(v).await?;
            for (key, max) in [
                ("avatar", 16),
                ("description", 500),
                ("starters", 800),
                ("name", 100),
            ] {
                if let Some(value) = v.get(key) {
                    ensure!(
                        value.as_str().is_some_and(|x| x.chars().count() <= max),
                        "字段格式或长度错误 {key}"
                    );
                }
            }
            let mut resources: Vec<String> =
                serde_json::from_value(v.get("resources").cloned().unwrap_or(json!([])))?;
            if !v["publication"].is_null() {
                let target:String=sqlx::query_scalar("SELECT params->>'target' FROM tasks WHERE id=$1 AND kind='publish' AND state='ready'").bind(id(&v["publication"])?).fetch_one(&mut *db).await?;
                resources.push(target);
            }
            resources.sort();
            resources.dedup();
            for name in &resources {
                gateway::target(s, name)?;
            }
            let skills: Vec<i64> =
                serde_json::from_value(v.get("skills").cloned().unwrap_or(json!([])))?;
            let bodies: Vec<String> = sqlx::query_scalar(
                "SELECT content FROM extensions WHERE kind='skill' AND id=ANY($1) ORDER BY id",
            )
            .bind(&skills)
            .fetch_all(&mut *db)
            .await?;
            ensure!(
                skills.len() == bodies.len() && bodies.len() <= 10,
                "技能不存在、重复或过多"
            );
            let cfg = json!({"name":text(v,"name")?,"instructions":v["instructions"],"avatar":v["avatar"],"description":v["description"],"starters":v["starters"],"effort":v["effort"].as_str().unwrap_or(""),"runtime":rt["command"],"model":v["model"].as_str().unwrap_or(""),"fingerprint":rt["fingerprint"],"resources":resources,"skills":skills,"skill_text":bodies.join("\n")});
            let a: i64 = sqlx::query_scalar("INSERT INTO agents(config) VALUES($1) RETURNING id")
                .bind(cfg)
                .fetch_one(db)
                .await?;
            Ok(json!({"agent":a}))
        }
        ["plans"] => {
            let (ver, params) = engine::compile(s, db, v).await?;
            let digest = hash(params.to_string().as_bytes());
            let result = sqlx::query("INSERT INTO plans VALUES($1,$2,$3) ON CONFLICT DO NOTHING")
                .bind(&digest)
                .bind(ver)
                .bind(&params)
                .execute(db)
                .await?;
            Ok(json!({"hash":digest,"plan":params,"created":result.rows_affected()==1}))
        }
        ["plans", hash, "bookmark"] => {
            strict(v, &[])?;
            sqlx::query("SELECT hash FROM plans WHERE hash=$1")
                .bind(*hash)
                .fetch_one(&mut *db)
                .await?;
            let result =
                sqlx::query("INSERT INTO saved_plans(hash) VALUES($1) ON CONFLICT DO NOTHING")
                    .bind(hash)
                    .execute(db)
                    .await?;
            Ok(json!({"hash":hash,"created":result.rows_affected()==1}))
        }
        ["run-batches"] => {
            strict(v, &["hashes", "budget"])?;
            let hashes: Vec<String> = serde_json::from_value(v["hashes"].clone())?;
            ensure!(
                (2..=8).contains(&hashes.len())
                    && hashes
                        .iter()
                        .collect::<std::collections::HashSet<_>>()
                        .len()
                        == hashes.len(),
                "请选择 2–8 个不同方案"
            );
            let budget = v["budget"].as_f64().context("缺少批次预算")?;
            ensure!(budget >= 0., "预算不可为负");
            let mut cost = 0.;
            let mut tasks = vec![];
            let batch: String = sqlx::query_scalar("SELECT txid_current()::text")
                .fetch_one(&mut *db)
                .await?;
            for hash in &hashes {
                let (ver, mut p): (i64, Value) = sqlx::query_as(
                    "SELECT version,params FROM plans JOIN saved_plans USING(hash) WHERE hash=$1",
                )
                .bind(hash)
                .fetch_one(&mut *db)
                .await?;
                let price = p["estimate"]["cost"].as_f64().unwrap_or(0.);
                ensure!(
                    budget == 0. || price > 0.,
                    "限额批次每个方案都需配置调用单价"
                );
                cost += price;
                ensure!(
                    budget == 0. || cost <= budget + 1e-9,
                    "批次预估费用超过预算"
                );
                p["batch"] = json!(batch);
                p["plan_hash"] = json!(hash);
                tasks.push(enqueue(&mut *db, "run", ver, &p, id(&p["calls"])? as i32).await?);
            }
            Ok(json!({"batch":batch,"task_ids":tasks,"cost":cost}))
        }
        ["runs"] => {
            let (ver, p): (i64, Value) =
                sqlx::query_as("SELECT version,params FROM plans WHERE hash=$1")
                    .bind(text(v, "hash")?)
                    .fetch_one(&mut *db)
                    .await?;
            let task = enqueue(&mut *db, "run", ver, &p, id(&p["calls"])? as i32).await?;
            if let Some(at) = v.get("scheduled_at") {
                let stamp = id(at)?;
                let r=sqlx::query("UPDATE tasks SET scheduled_at=to_timestamp($1) WHERE id=$2 AND to_timestamp($1)>now()").bind(stamp as f64/1000.).bind(task).execute(db).await?;
                ensure!(r.rows_affected() == 1, "请选择未来的时间");
            }
            Ok(json!({"task_ids":[task]}))
        }
        ["tasks", _] => {
            strict(v, &["state"])?;
            let state = text(v, "state")?;
            ensure!(matches!(state, "queued" | "cancelled"), "不允许的任务状态");
            let sql = if state == "cancelled" {
                "UPDATE tasks SET state='cancelled' WHERE id=$1 AND state IN ('running','queued')"
            } else {
                "UPDATE tasks SET state='queued',error=NULL WHERE id=$1 AND state IN ('cancelled','failed') AND NOT EXISTS(SELECT 1 FROM deliveries WHERE publication=$1 AND status='unknown')"
            };
            let res = sqlx::query(sql).bind(rid()?).execute(&mut *db).await?;
            if res.rows_affected() == 0 {
                sqlx::query("SELECT id FROM tasks WHERE id=$1")
                    .bind(rid()?)
                    .fetch_one(db)
                    .await?;
            }
            ensure!(
                res.rows_affected() == 1,
                "冲突：任务状态不允许该操作，未知远端写入需要对账"
            );
            Ok(json!({"id":rid()?,"state":state}))
        }
        _ => bail!("未知操作"),
    }
}
