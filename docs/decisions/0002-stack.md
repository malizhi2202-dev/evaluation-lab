# ADR-002 · 当前运行栈

| 部分 | 当前实现 |
| --- | --- |
| 页面 | React、TypeScript、Vite、TanStack Query、ECharts |
| 原型与文档 | 同一前端的预览模式、MarkdownIt、Mermaid、HTML 图册 |
| 入口 | Nginx 提供静态文件并代理 /api/ |
| 后端 | Rust、Axum、Tokio、SQLx、PostgreSQL |
| 文件 | Rust 模板、发票模块、Typst 和中文字体、object_store |
| 报告 | Arrow、Parquet、DataFusion |
| 运行时 | 主机命令发现，Codex CLI 用于自动评测 |
| 验收 | Rust 测试与 Python Playwright |

API 和后台执行器由同一二进制启动。任务调度依赖 PostgreSQL，当前部署没有独立消息队列、独立推理网关或集群调度服务。依赖版本以 backend/Cargo.lock 和 frontend/package-lock.json 为准。参见[部署步骤](../../frontend/README.md#本地启动)。
