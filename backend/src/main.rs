mod advanced;
mod api;
mod domain;
mod engine;
mod gateway;
mod local;
mod render;
mod report;
use anyhow::{Context, Result, bail, ensure};
use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use object_store::{ObjectStore, ObjectStoreExt};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::{env, sync::Arc, time::Duration};

#[derive(Clone)]
struct App {
    db: PgPool,
    store: Arc<dyn ObjectStore>,
    config: Arc<Vec<gateway::Target>>,
    http: reqwest::Client,
}
struct Error(anyhow::Error);
impl<E: Into<anyhow::Error>> From<E> for Error {
    fn from(e: E) -> Self {
        Self(e.into())
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let msg = self.0.to_string();
        let (code, reason) = if self.0.is::<sqlx::Error>() {
            if matches!(
                self.0.downcast_ref::<sqlx::Error>(),
                Some(sqlx::Error::RowNotFound)
            ) {
                (404, "找不到对应记录")
            } else {
                eprintln!("database error: {msg}");
                (500, "数据库操作失败")
            }
        } else if msg.starts_with("冲突") {
            (409, msg.as_str())
        } else {
            (422, msg.as_str())
        };
        (
            StatusCode::from_u16(code).unwrap(),
            Json(json!({"error":reason})),
        )
            .into_response()
    }
}
type Reply = std::result::Result<Json<Value>, Error>;
fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn id(v: &Value) -> Result<i64> {
    v.as_i64().filter(|x| *x > 0).context("需要有效编号")
}
fn text<'a>(v: &'a Value, k: &str) -> Result<&'a str> {
    v[k].as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 2048)
        .with_context(|| format!("请填写 {k}"))
}
fn strict(v: &Value, allowed: &[&str]) -> Result<()> {
    for k in v.as_object().context("需要 JSON 对象")?.keys() {
        ensure!(allowed.contains(&k.as_str()), "请求包含未授权字段 {k}");
    }
    Ok(())
}
fn arr(rows: Vec<Value>) -> Value {
    Value::Array(rows)
}
async fn guard(req: axum::extract::Request, next: axum::middleware::Next) -> Response {
    let h = req.headers();
    let host = h
        .get("host")
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default();
    if !matches!(host.split(':').next(), Some("localhost" | "127.0.0.1"))
        || h.get("sec-fetch-site").is_some_and(|s| s == "cross-site")
        || h.get("origin")
            .is_some_and(|s| s != format!("http://{host}").as_str())
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let mut response = next.run(req).await;
    response
        .headers_mut()
        .insert("x-content-type-options", "nosniff".parse().unwrap());
    response
        .headers_mut()
        .insert("cache-control", "no-store".parse().unwrap());
    response
}
#[tokio::main]
async fn main() -> Result<()> {
    let db = sqlx::postgres::PgPoolOptions::new()
        .max_connections(12)
        .connect(&env::var("DATABASE_URL")?)
        .await?;
    sqlx::migrate!().run(&db).await?;
    let store: Arc<dyn ObjectStore> = if let Ok(bucket) = env::var("LAB_BUCKET") {
        Arc::new(
            object_store::aws::AmazonS3Builder::from_env()
                .with_bucket_name(bucket)
                .build()?,
        )
    } else {
        Arc::new(object_store::local::LocalFileSystem::new_with_prefix(
            std::path::Path::new(&env::var("LAB_HOME")?).join("objects"),
        )?)
    };
    let config = gateway::load()?;
    let state = App {
        db,
        store,
        config: Arc::new(config),
        http: reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(45))
            .build()?,
    };
    let port = env::var("LAB_PORT")
        .unwrap_or("30104".into())
        .parse::<u16>()?;
    let tcp = tokio::net::TcpListener::bind(("127.0.0.1", port)).await?;
    let mut exclusive = state.db.acquire().await?;
    ensure!(
        sqlx::query_scalar::<_, bool>("SELECT pg_try_advisory_lock(7134905)")
            .fetch_one(&mut *exclusive)
            .await?,
        "已有工作进程"
    );
    sqlx::query(
        "UPDATE tasks SET state='failed',error='进程中断，请检查任务后重试' WHERE state='running'",
    )
    .execute(&state.db)
    .await?;
    tokio::spawn(engine::worker(state.clone()));
    let app = Router::new()
        .route("/api/health", get(api::health))
        .nest("/api/v1", api::routes())
        .layer(axum::middleware::from_fn(guard))
        .with_state(state);
    println!("Evaluation Lab on 127.0.0.1:{port}");
    axum::serve(tcp, app).await?;
    Ok(())
}
