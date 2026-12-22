# Evaluation Lab · 通用数据集与评测中台

[打开正式前端](http://127.0.0.1:30004/) · [运行、接入与验证](frontend/README.md) · [数据集中心](http://127.0.0.1:30004/#corpus) · [实验管理](http://127.0.0.1:30004/#jobs)

正式前端位于 `frontend/`，通过同源 `/api/` 调用 `backend/` 中的 Rust 服务。工作区数据写入 PostgreSQL，文件默认保存在 `.lab/objects`。首次启动请参阅[运行说明](frontend/README.md)。

[Rust 文档格式与中文 OCR 独立验证](validation/rust-formats/README.md) · [中文乱码处理与验收](validation/rust-formats/chinese.md)

[技术架构与流程图册](docs/architecture.html) · [横版 PDF](docs/architecture.pdf) · [架构总图 SVG](docs/architecture.svg)

[后端设计与验收](docs/backend-design.md) · [后端依赖库与部署](docs/decisions/0002-stack.md) · [数据库与存储选型](docs/decisions/0001-storage.md) · [Rust 出题契约](docs/examples/record-first/src/main.rs) · [SQL 验证样例](docs/examples/evidence.sql) · [混合格式文档存储](docs/document-storage.md)

[统一读写原型](http://127.0.0.1:30004/prototype.html#gateway) · [中间层技术方案](docs/connector-design.md) · [知识库与记忆库适配目录](docs/connector-catalog.md)

## 原型与文档

打开[原型与文档](http://127.0.0.1:30004/#library)查看交互原型、技术图册和当前使用说明。原型与正式工作区共用前端页面，使用隔离测试的合成样例，禁止提交。旧链接 /prototype.html 保留页面和参数并转到预览模式，需通过本地服务访问。

[当前功能](docs/spec.md) · [实验配置](docs/plan.md) · [统计口径](docs/operations.md) · [验收](docs/frontend-acceptance.md)

## 同步规则

以 frontend/src 和 backend/src 实现为准。历史设计留在 docs/archive/2026-12-21，仅用于追溯，不发布到资料目录。

1. 修改路由后执行 python3 scripts/sync-api-docs.py 更新接口表，用 --check 可单独校验。
2. 修改 docs/architecture.html 后执行 python3 scripts/render-atlas.py 同步 SVG 和 PDF，需要 Playwright 及 Chromium。
3. 重新构建前端。Vite 根据 frontend/src/catalog.ts 发布文档，测试命令见前端说明。
