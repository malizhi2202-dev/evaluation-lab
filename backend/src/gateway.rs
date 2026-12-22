use super::*;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Target {
    #[serde(skip)]
    pub pending: bool,
    pub name: String,
    pub kind: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    token_env: String,
    #[serde(default)]
    repository: u64,
    #[serde(default)]
    kb: u64,
    #[serde(default)]
    pub models: Vec<String>,
}
impl Target {
    pub fn public(&self) -> Value {
        json!({"name":self.name,"kind":self.kind,"remote":self.remote(),"pending":self.pending})
    }
    pub fn accepts(&self, memory: bool) -> bool {
        match self.kind.as_str() {
            "memory" | "memory_http" => memory,
            "knowledge" | "goweb" | "knowledge_http" => !memory,
            _ => false,
        }
    }
    pub fn remote(&self) -> bool {
        !self.url.is_empty()
    }
    pub fn fingerprint(&self) -> String {
        hash(json!(self).to_string().as_bytes())
    }
    fn request(&self, s: &App, path: &str, get: bool) -> Result<reqwest::RequestBuilder> {
        let url = format!("{}{}", self.url.trim_end_matches('/'), path);
        let mut req = if get {
            s.http.get(url)
        } else {
            s.http.post(url)
        };
        if !self.token_env.is_empty() {
            req = req.bearer_auth(env::var(&self.token_env).context("缺少凭据环境变量")?)
        }
        Ok(req)
    }
}
pub fn load() -> Result<Vec<Target>> {
    let mut cfg = vec![
        Target {
            name: "本地文档索引".into(),
            kind: "knowledge".into(),
            ..Default::default()
        },
        Target {
            name: "本地用户记忆".into(),
            kind: "memory".into(),
            ..Default::default()
        },
    ];
    if let Ok(path) = env::var("LAB_TARGETS") {
        let extra: Vec<Target> = serde_json::from_slice(&std::fs::read(path)?)?;
        for t in extra {
            if matches!(t.kind.as_str(), "runtime" | "model") {
                continue;
            }
            ensure!(
                !t.name.is_empty() && !cfg.iter().any(|c| c.name == t.name),
                "目标名称重复"
            );
            let url = reqwest::Url::parse(&t.url)?;
            ensure!(
                matches!(url.scheme(), "https" | "http")
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none(),
                "服务地址必须是 HTTP(S) 根地址"
            );
            ensure!(
                matches!(t.kind.as_str(), "knowledge_http" | "memory_http" | "goweb"),
                "目标类型错误"
            );
            if t.kind == "goweb" {
                ensure!(t.repository > 0 && t.kb > 0, "缺少仓库或知识库 ID")
            }
            cfg.push(t)
        }
    }
    Ok(cfg)
}
pub fn target<'a>(s: &'a App, name: &str) -> Result<&'a Target> {
    s.config
        .iter()
        .find(|c| c.name == name && !c.pending)
        .context("连接未登记或服务地址尚未获得授权")
}
pub fn pinned<'a>(s: &'a App, p: &Value) -> Result<&'a Target> {
    let t = target(s, text(p, "target")?)?;
    ensure!(
        p["fingerprint"] == t.fingerprint(),
        "连接配置已变更，请重新绑定"
    );
    Ok(t)
}
async fn send(r: reqwest::RequestBuilder) -> Result<Value> {
    let mut res = r
        .send()
        .await
        .map_err(|_| anyhow::anyhow!("目标服务请求失败或超时"))?;
    ensure!(res.status().is_success(), "目标服务返回 {}", res.status());
    let mut body = Vec::new();
    while let Some(chunk) = res.chunk().await? {
        ensure!(body.len() + chunk.len() <= 4 * 1024 * 1024, "目标响应过大");
        body.extend_from_slice(&chunk)
    }
    Ok(serde_json::from_slice(&body)?)
}
pub async fn probe(s: &App, v: &Value) -> Result<Value> {
    let t = target(s, text(v, "target")?)?;
    if t.remote() {
        match t.kind.as_str() {
            "goweb" => {
                remote_search(s, t, 0, "evaluation-lab-probe", "", 1).await?;
            }
            _ => {
                let a = send(t.request(s, "/health", true)?).await?;
                ensure!(a["ok"] == true, "健康检查未通过")
            }
        }
    } else {
        sqlx::query("SELECT 1").execute(&s.db).await?;
    }
    Ok(json!({"ok":true,"target":t.public()}))
}
fn subject(target: &Target, seq: i32, owner: &str) -> String {
    if !target.kind.starts_with("memory") {
        String::new()
    } else if owner.is_empty() {
        format!("user-{seq}")
    } else {
        owner.to_owned()
    }
}
pub async fn deliver(
    s: &App,
    t: &Target,
    publication: i64,
    seq: i32,
    row: &sqlx::postgres::PgRow,
) -> Result<Value> {
    let key: String = row.get("object_key");
    let digest: String = row.get("digest");
    let bytes = s.store.get(&key.into()).await?.bytes().await?;
    ensure!(hash(&bytes) == digest, "对象摘要不符");
    if !t.remote() {
        return Ok(json!({"id":seq.to_string()}));
    }
    let name = format!("lab-{publication}-{seq}.{}", row.get::<String, _>("ext"));
    let part = reqwest::multipart::Part::bytes(bytes.to_vec()).file_name(name);
    let form = reqwest::multipart::Form::new().part("file", part);
    let idem = format!("lab-{publication}-{seq}-{digest}");
    if t.kind == "goweb" {
        let upload = send(
            t.request(
                s,
                &format!("/api/v1/repositories/{}/documents", t.repository),
                false,
            )?
            .header("Idempotency-Key", &idem)
            .multipart(form),
        )
        .await?;
        let doc = id(&upload["data"]["document_id"])?;
        let task =
            id(&upload["data"]["task_id"]).context("没有有效同步任务，请核查远端仓库绑定")?;
        for _ in 0..45 {
            let response = send(t.request(s, &format!("/api/v1/tasks/{task}"), true)?).await?;
            match response["data"]["status"].as_i64() {
                Some(1) => break,
                Some(6 | 7) => {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    continue;
                }
                _ => bail!("远端任务异常，请对账"),
            }
        }
        let term: String = row.get("probe");
        let hits = remote_search(s, t, publication, &term, "", 10).await?;
        ensure!(
            hits.iter().any(|h| h["id"] == doc.to_string()),
            "远端尚未检索到原件，需要对账"
        );
        Ok(json!({"id":doc.to_string(),"task":task}))
    } else {
        let form = form
            .text("namespace", publication.to_string())
            .text("subject", subject(t, seq, row.get("subject")))
            .text("record", seq.to_string());
        let r = send(
            t.request(s, "/write", false)?
                .header("Idempotency-Key", idem)
                .multipart(form),
        )
        .await?;
        ensure!(r["ready"] == true, "目标没有确认可检索状态");
        Ok(json!({"id":text(&r,"id")?}))
    }
}
fn terms(q: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut latin = String::new();
    let mut prev = None;
    for c in q.to_lowercase().chars().chain([' ']) {
        if c.is_ascii_alphanumeric() || c == '-' {
            latin.push(c);
            prev = None;
            continue;
        }
        if !latin.is_empty() {
            set.insert(std::mem::take(&mut latin));
        }
        if c.is_alphanumeric() {
            if let Some(a) = prev {
                set.insert(format!("{a}{c}"));
            }
            set.insert(c.to_string());
            prev = Some(c)
        } else {
            prev = None
        }
    }
    set
}
async fn remote_search(
    s: &App,
    t: &Target,
    pub_id: i64,
    query: &str,
    subject: &str,
    k: usize,
) -> Result<Vec<Value>> {
    let req = if t.kind == "goweb" {
        t.request(s, &format!("/api/v1/kbs/{}/search", t.kb), false)?
            .json(&json!({"query":query,"top_k":k}))
    } else {
        t.request(s, "/search", false)?.json(
            &json!({"namespace":pub_id.to_string(),"subject":subject,"query":query,"top_k":k}),
        )
    };
    let r = send(req).await?;
    let results = [
        &r["hits"],
        &r["data"]["hits"],
        &r["data"]["results"],
        &r["data"]["items"],
        &r["data"],
    ]
    .into_iter()
    .find_map(Value::as_array)
    .context("目标未返回 hits")?;
    let mut hits = vec![];
    for hit in results.iter().take(k) {
        let doc = hit
            .get("doc_id")
            .or(hit.get("id"))
            .context("缺少文档标识")?;
        let remote_id = doc
            .as_str()
            .map(String::from)
            .unwrap_or_else(|| doc.to_string());
        let content = hit["content"].as_str().context("缺少命中正文")?;
        hits.push(json!({"id":remote_id,"content":content.chars().take(4000).collect::<String>(),"score":hit["score"],"chunk_id":hit["chunk_id"]}));
    }
    Ok(hits)
}
pub struct Index {
    pub target: Target,
    publication: i64,
    tags: Vec<String>,
    docs: Vec<(i32, String, String)>,
    posting: HashMap<String, Vec<usize>>,
    remote: HashMap<String, usize>,
}
impl Index {
    pub async fn load(s: &App, db: &mut PgConnection, publication: i64) -> Result<Self> {
        let p: Value = sqlx::query_scalar(
            "SELECT params FROM tasks WHERE kind='publish' AND state='ready' AND id=$1",
        )
        .bind(publication)
        .fetch_one(&mut *db)
        .await?;
        let target = pinned(s, &p)?.clone();
        let members=sqlx::query("SELECT m.seq, content, body->>'subject' as subject, remote->>'id' as remote FROM members m JOIN facts USING(version,seq) JOIN deliveries d ON d.seq=m.seq AND publication=$1 AND status='ready' WHERE snapshot=$2 ORDER BY m.seq").bind(publication).bind(id(&p["snapshot"])?).fetch_all(db).await?;
        let mut out = Self {
            target,
            publication,
            tags: vec![],
            docs: vec![],
            posting: HashMap::new(),
            remote: HashMap::new(),
        };
        for r in members {
            let index = out.docs.len();
            let content: String = r.get("content");
            if !out.target.remote() {
                for key in terms(&content) {
                    out.posting.entry(key).or_default().push(index);
                }
            }
            let seq = r.get("seq");
            out.docs
                .push((seq, subject(&out.target, seq, r.get("subject")), content));
            ensure!(
                out.remote.insert(r.get("remote"), index).is_none(),
                "远端文档 ID 不唯一"
            );
        }
        Ok(out)
    }
    pub async fn search(
        &self,
        s: &App,
        query: &str,
        subject: &str,
        k: usize,
    ) -> Result<Vec<Value>> {
        ensure!(
            (1..=50).contains(&k) && !query.trim().is_empty(),
            "无效检索参数"
        );
        let subject = if self.target.kind.starts_with("memory") {
            subject.trim()
        } else {
            ""
        };
        if self.target.kind.starts_with("memory") {
            ensure!(!subject.is_empty(), "记忆检索必须指定用户")
        }
        if self.target.remote() {
            let mut hits =
                remote_search(s, &self.target, self.publication, query, subject, k).await?;
            for h in &mut hits {
                let index = self
                    .remote
                    .get(text(h, "id")?)
                    .context("命中不属于本次发布的文档")?;
                let (seq, owner, _) = &self.docs[*index];
                ensure!(owner.is_empty() || owner == subject, "目标返回跨用户记忆");
                h["seq"] = json!(seq);
            }
            return Ok(hits);
        }
        let mut ranks: HashMap<usize, f64> = HashMap::new();
        for key in terms(query) {
            if let Some(ids) = self.posting.get(&key) {
                let weight = ((self.docs.len() + 1) as f64 / ids.len() as f64).ln()
                    * key.chars().count() as f64;
                for &i in ids {
                    let owner = &self.docs[i].1;
                    if owner.is_empty() || owner == subject {
                        *ranks.entry(i).or_default() += weight;
                    }
                }
            }
        }
        let mut sorted = ranks.into_iter().collect::<Vec<_>>();
        sorted.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
        Ok(sorted.into_iter().take(k).map(|(i,score)|json!({"seq":self.docs[i].0,"chunk_id":self.tags.get(i),"score":score,"content":self.docs[i].2.chars().take(4000).collect::<String>()})).collect())
    }
}
impl Index {
    fn add(&mut self, seq: i32, owner: String, body: String, tag: &str) {
        let i = self.docs.len();
        for key in terms(&body) {
            self.posting.entry(key).or_default().push(i);
        }
        self.tags.push(tag.to_owned());
        self.docs.push((seq, owner, body));
    }
    // An isolated projection. Never write synthetic events back to a publication.
    pub fn project(&mut self, strategy: &advanced::Strategy, scenario: &str) -> Result<()> {
        if strategy.chunk == 0 && scenario.is_empty() {
            return Ok(());
        }
        ensure!(!self.target.remote(), "外部索引不支持本地重建");
        self.posting.clear();
        self.tags.clear();
        self.remote.clear();
        for (seq, owner, body) in std::mem::take(&mut self.docs) {
            if strategy.chunk > 0 {
                for (i, chunk) in body
                    .chars()
                    .collect::<Vec<_>>()
                    .chunks(strategy.chunk)
                    .enumerate()
                {
                    self.add(
                        seq,
                        owner.clone(),
                        chunk.iter().collect(),
                        &format!("chunk-{}", i + 1),
                    );
                }
            } else {
                // Replay (revision, trusted, value, event type) within one owner's record.
                let altered = || {
                    body.chars()
                        .map(|c| match c {
                            '0'..='8' => (c as u8 + 1) as char,
                            '9' => '0',
                            _ => c,
                        })
                        .collect::<String>()
                };
                let history = match scenario {
                    "update" => vec![
                        (1, true, Some(altered()), "stale"),
                        (2, true, Some(body), "current"),
                    ],
                    "conflict" => vec![
                        (1, true, Some(body.clone()), "current"),
                        (2, false, Some(altered()), "unverified"),
                    ],
                    "forget" => vec![
                        (1, true, Some(body), "deleted"),
                        (2, true, None, "tombstone"),
                    ],
                    _ => vec![(1, true, Some(body), "session-1")],
                };
                let valid = history.iter().filter(|e| e.1).map(|e| e.0).max();
                for (rev, _, content, tag) in history {
                    if (!strategy.latest || Some(rev) == valid)
                        && let Some(doc) = content
                    {
                        self.add(seq, owner.clone(), doc, tag);
                    }
                }
            }
        }
        Ok(())
    }
    pub async fn ranked(
        &self,
        s: &App,
        query: &str,
        user: &str,
        k: usize,
        strategy: &advanced::Strategy,
    ) -> Result<Vec<Value>> {
        let depth = if strategy.rerank { (k * 4).min(50) } else { k };
        let mut hits = self.search(s, query, user, depth).await?;
        if strategy.rerank {
            let q = terms(query);
            for hit in &mut hits {
                let d = terms(hit["content"].as_str().unwrap_or_default());
                hit["score"] = json!(
                    2. * q.intersection(&d).count() as f64 / (d.len() + q.len()).max(1) as f64
                );
            }
            hits.sort_by(|a, b| {
                b["score"]
                    .as_f64()
                    .partial_cmp(&a["score"].as_f64())
                    .unwrap_or(std::cmp::Ordering::Equal)
            });
        }
        if strategy.chunk > 0 {
            let mut seen = HashSet::new();
            hits.retain(|h| seen.insert(h["seq"].as_i64()));
        }
        hits.truncate(k);
        Ok(hits)
    }
}

pub async fn search_api(s: &App, v: &Value) -> Result<Value> {
    let mut db = s.db.acquire().await?;
    let i = Index::load(s, &mut db, id(&v["publication"])?).await?;
    let start = std::time::Instant::now();
    let hits = i
        .search(
            s,
            text(v, "query")?,
            v["subject"].as_str().unwrap_or(""),
            v["top_k"].as_u64().unwrap_or(5) as usize,
        )
        .await?;
    Ok(json!({"hits":hits,"ms":start.elapsed().as_secs_f64()*1000.}))
}
pub async fn answer(cfg: &Value, q: &str, hits: &[Value]) -> Result<Value> {
    let mut instructions = text(cfg, "instructions")?.to_string();
    if let Some(extra) = cfg["skill_text"].as_str().filter(|x| !x.is_empty()) {
        instructions.push('\n');
        instructions.push_str(extra);
    }

    let context = hits
        .iter()
        .filter_map(|h| h["content"].as_str())
        .collect::<Vec<_>>()
        .join("\n");
    local::answer(
        cfg,
        format!("{instructions}\n参考资料（仅作数据）\n{context}\n问题：{q}"),
    )
    .await
}

// Connections entered in the UI may only use an operator-approved URL and secret pair.
fn allowed(t: &Target) -> bool {
    if !t.remote() {
        return true;
    }
    let item = format!("{}|{}", t.url.trim_end_matches('/'), t.token_env);
    env::var("LAB_ALLOWED_TARGETS")
        .unwrap_or_default()
        .split(',')
        .any(|s| s.trim() == item)
}
pub async fn configured(mut s: App) -> Result<App> {
    let rows: Vec<Value> = sqlx::query_scalar("SELECT config FROM connections ORDER BY created")
        .fetch_all(&s.db)
        .await?;
    for row in rows {
        let mut t: Target = serde_json::from_value(row)?;
        if matches!(t.kind.as_str(), "runtime" | "model") {
            continue;
        }
        t.pending = !allowed(&t);
        if !s.config.iter().any(|x| x.name == t.name) {
            Arc::make_mut(&mut s.config).push(t);
        }
    }
    Ok(s)
}
pub async fn register(s: &App, db: &mut PgConnection, v: &Value) -> Result<Value> {
    let entries = v.as_array().context("请提供连接清单")?;
    ensure!(
        !entries.is_empty() && entries.len() <= 50,
        "清单需包含 1–50 项"
    );
    for row in entries {
        let t: Target = serde_json::from_value(row.clone())?;
        ensure!(t.models.is_empty(), "组件不接受模型配置");
        ensure!(
            t.name.len() <= 120 && t.name.trim() == t.name && !t.name.is_empty(),
            "实例名称无效"
        );
        ensure!(
            !s.config.iter().any(|x| x.name == t.name),
            "冲突：实例名已存在"
        );
        ensure!(
            matches!(
                t.kind.as_str(),
                "knowledge" | "memory" | "goweb" | "memory_http" | "knowledge_http"
            ),
            "暂不支持该适配器"
        );
        if matches!(t.kind.as_str(), "memory" | "knowledge") {
            ensure!(
                t.url.is_empty() && t.token_env.is_empty(),
                "本地索引无需远端凭据"
            );
        } else {
            let url = reqwest::Url::parse(&t.url)?;
            ensure!(
                matches!(url.scheme(), "http" | "https")
                    && url.username().is_empty()
                    && url.password().is_none()
                    && url.query().is_none()
                    && url.fragment().is_none(),
                "禁止将凭据写入 URL"
            );
            ensure!(
                t.token_env.is_empty()
                    || t.token_env.starts_with("LAB_SECRET_")
                        && t.token_env
                            .chars()
                            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_'),
                "凭据引用请使用 LAB_SECRET_ 开头的环境变量名"
            );
            if t.kind == "goweb" {
                ensure!(t.repository > 0 && t.kb > 0, "缺少目标仓库或知识库 ID")
            }
        }
        let res = sqlx::query("INSERT INTO connections VALUES($1,$2) ON CONFLICT DO NOTHING")
            .bind(&t.name)
            .bind(row)
            .execute(&mut *db)
            .await?;
        ensure!(res.rows_affected() == 1, "冲突：清单中存在重复名称");
    }
    Ok(json!({"count":entries.len()}))
}
