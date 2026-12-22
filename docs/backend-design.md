# Rust 后端 · 当前架构与接口

[技术图册](architecture.html) · [PDF](architecture.pdf) · [架构总图](architecture.svg) · [存储分工](decisions/0001-storage.md)

## 1. 运行结构

单用户本机部署。Nginx 在 30004 提供前端并代理 API 到 127.0.0.1 的 30104 端口。Rust 在同一进程内启动 Axum 服务和 Tokio 后台任务。服务检查 Host、Origin 和跨站请求。没有多租户认证，勿直接暴露到公网。

```mermaid
flowchart TD
 UI[React 工作区] --> N[Nginx]
 N --> A[Axum API]
 A --> DB[(PostgreSQL)]
 A --> R[命令与配置发现]
 DB --> W[进程内任务执行器]
 W --> D[文档渲染]
 W --> G[本地索引或外部适配器]
 W --> C[可选 Codex CLI]
 W --> P[逐题写库与 DataFusion 报告]
 D --> O[本地对象目录或 S3]
 P --> O
 P --> DB
```

## 2. 版本与评测

标准记录按版本冻结。题集与多格式文档分别派生，再按字段依据绑定。发布版本提供检索目标，方案锁定组别、题集、资源、评测策略与估算。执行前验证共同可答范围，按记录序号、问题位置和重复序号配对。参见[数据生成](data-agents.md)与[接入协议](connector-design.md)。

## 3. 运行与恢复

启动时获取 PostgreSQL 咨询锁，阻止重复执行器。中断遗留的 running 任务标为 failed，需检查后重试。后台按 ID 领取已到期任务，一次执行一个任务。运行内通过 JoinSet 限制并行度。界面轮询工作区，有排队或运行中任务时约 1.4 秒一次，其他时候约 30 秒一次。事件按任务查询。

## 4. 从接口到可靠执行

下表路径相对 /api/v1，健康检查单独使用 GET /api/health。前端写入发送 JSON 和 Idempotency-Key。经过写入事务的请求使用同一键、操作和请求体可重取结果，键相同而内容不同会冲突。批量提交超预算整批拒绝。

<!-- routes:start -->
| 方法 | 资源路径 |
| --- | --- |
| GET | `/workspace` |
| GET | `/templates` |
| GET | `/runtimes` |
| GET | `/files/{task}/{seq}` |
| GET / POST | `/agents` |
| GET | `/agents/{id}` |
| GET / POST | `/connections` |
| POST | `/connection-checks` |
| GET / POST | `/extensions` |
| GET | `/extensions/{id}` |
| GET / POST | `/record-versions` |
| GET / PATCH | `/record-versions/{id}` |
| GET | `/record-versions/{id}/records` |
| POST | `/record-versions/{id}/suites` |
| POST | `/record-versions/{id}/renders` |
| GET | `/suites` |
| GET | `/suites/{id}` |
| GET | `/suites/{id}/questions` |
| POST | `/suites/{id}/bindings` |
| GET | `/bindings/{id}` |
| GET | `/snapshots/{id}/members` |
| PATCH | `/snapshots/{id}/members/{seq}` |
| GET / POST | `/publications` |
| GET | `/publications/{id}` |
| GET | `/snapshots` |
| GET | `/snapshots/{id}` |
| GET | `/publications/{id}/deliveries` |
| POST | `/searches` |
| GET / POST | `/plans` |
| GET | `/plans/{hash}` |
| PUT / GET | `/plans/{hash}/bookmark` |
| GET / POST | `/runs` |
| POST | `/run-batches` |
| GET | `/runs/{id}` |
| GET | `/runs/{id}/report` |
| GET | `/runs/{id}/diff` |
| GET | `/tasks` |
| GET / PATCH | `/tasks/{id}` |
| GET | `/tasks/{id}/events` |
<!-- routes:end -->

## 5. 代码位置

| 模块 | 代码 |
| --- | --- |
| 生命周期、请求检查、数据库和对象存储 | backend/src/main.rs |
| 路由、参数与事务 | backend/src/api.rs |
| 领域数据与文档 | backend/src/domain.rs、render.rs、crates/invoice |
| 本机命令与外部库 | backend/src/local.rs、gateway.rs |
| 计划编译、执行和专项评测 | backend/src/engine.rs、advanced.rs |
| 指标、区间和 Parquet | backend/src/report.rs |
