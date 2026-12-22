# ADR-002 采用 Rust 实现评测平台后端

2026-12-21 · 设计选型，尚未部署 · [后端设计](../backend-design.md) · [存储决策](0001-storage.md) · [实测记录](../../validation/rust-formats/README.md)

## 决策与边界

本次修订取代原 Go API、Python Worker 与 DuckDB 的组合提案。平台自研的 API、调度、数据生成、渲染、适配、评分与分析都用 Rust。被测知识库、记忆库和既有模型运行时仍通过协议接入，无需迁移语言。主要收益是多个任务共享同一套强类型业务规则、字段路径和版本校验，减少金额、时间、缺失值在进程间转换时产生的偏差。

首版需要 PostgreSQL 与私有 S3 兼容存储。仅在选择旧版 Office 转换或 OCR 验收时启用独立外部进程。验证夹具用到的 Python、Java、Maven 不随业务服务发布。Rust 程序仍可能依赖系统库，专项样例中的 legacy 二进制动态链接 libz。构建验收需在目标镜像中核对动态库、字体、许可证和启动探针。

## 推荐依赖

下表为拟采用的库。仅下节列明的专项能力和[出题样例](../examples/record-first/src/main.rs)已经做过本地验证。版本锁以各验证工程的 Cargo.lock 为准，尚无生产锁文件。

| 职责 | Rust 选型 | 设计约束 |
| --- | --- | --- |
| HTTP、SSE、运行时和组件连接 | [Axum](https://docs.rs/axum/)、Tokio、Tower、reqwest、utoipa | 鉴权、请求上限、超时、限流与取消统一处理。模型调用复用已部署运行时 |
| 事务与迁移 | PostgreSQL、[SQLx](https://docs.rs/sqlx/) 和 SQLx migrations | 租约、outbox、版本与权限使用显式 SQL。连接池按进程设限，项目上下文限制在事务内 |
| 大文件与分片 | [aws-sdk-s3](https://docs.rs/aws-sdk-s3/) | 上传分段与恢复、按任务签发短期授权、流式读取。出题身份仅能读标准记录分片 |
| 规则与契约 | serde、serde_json、thiserror、time、rust_decimal、rand_chacha | 拒绝未知字段，金额优先整数分及扩大位宽的中间运算。记录种子、生成器版本和舍入规则 |
| 文本和结构化导出 | csv、quick-xml、minijinja、serde_json | 按业务字段白名单投影，转义由对应格式写入器处理。行业模板与判分规则独立版本化 |
| 中文编码与字体 | [encoding_rs](https://docs.rs/encoding_rs/)、[ttf-parser](https://docs.rs/ttf-parser/)、fontdb | 明确编码后严格解码，字体匹配后检查实际字符。候选编码探测只提供复核提示 |
| 提取与分析 | Arrow、parquet、[DataFusion](https://datafusion.apache.org/) | 分片写入，按授权清单加载，按组裁剪列和分区。锁定兼容的 Arrow 类型版本，预留溢写目录和内存上限 |
| 链路与运维 | tracing、tracing-opentelemetry、metrics-exporter-prometheus | 复用现有 Collector / Prometheus / Grafana。线上抽样与全量离线统计分开 |
| 测试 | cargo test、Clippy、wiremock、独立阅读器 | 合同样例、跨版本拒绝、超时对账、中文回读和跨用户隔离均纳入验收 |

## 文件能力按实测开放

存储、生成、字段定位、独立回读和目标库可检索性分别登记。某库通过基础样本，只说明该条路径可继续试点。具体构建参数和失败样例见[复测报告](../../validation/rust-formats/results.txt)。

| 能力 | 实测或候选方案 | 首版处理 |
| --- | --- | --- |
| 文本、DOCX、XLSX、PDF、JPG | 文本模板、docx-rs、rust_xlsxwriter、calamine、Typst / typst-pdf / typst-render、image / imageproc | 优先打通这五类。[Typst CLI 双页中文财务表](../../validation/stage2/layout/README.md)通过，进程内集成、字段坐标及图像扰动待验 |
| PPTX | pptx 0.1.0 生成两页表格。ppt-rs 0.2.39 显式启用 pdf-native 生成两页文字 | 基础字段和转 PDF 后的中文回读通过。按模板选一种，复杂母版和 PowerPoint 原生显示待验 |
| 图片 OFD | ofd-rs 0.2.0 单页图片一致，独立阅读器打开页面 | 限扫描件实验，仍需视觉验收 |
| 文字 OFD | easyofd 0.2.0 整包编译受间接依赖限制。子库可提取文字，独立读取字体引用失败 | 保留默认输出拦截。[Rust 固定模板](../../validation/stage2/layout/README.md)嵌入 TrueType 子集后通过 OFDRW 读回和渲染，可限模板试点 |
| XLS 97 | easyexcel-writer 0.1.0-alpha.1 默认封装回读失败。单 Workbook 流用 cfb 0.14.0 重封装 V3 后通过 | 仅对自生成的基础单流表格试用，复杂表格可选 LibreOffice。禁止重封装未知外来文件 |
| DOC 97 | LibreOffice 转换，docboss-doc 与 docboss-model 0.3.0 读回 | 按需启用外部转换。未验证 Rust 原生写入 |
| 中文 OCR | Tesseract 4.1.1 与 chi_sim。清晰样例通过，倾斜出现错字，模糊未识别 | 可选成品验收或独立 OCR 对照组。严禁据此恢复标准答案 |

## 部署和演进

- 初期用一个 Cargo Workspace 组织业务代码。API 与调度可同镜像分命令启动。每种执行角色单独进程和服务身份。渲染字体、分析依赖及外部转换器按角色裁剪。无对应工具时明确禁用该能力，保留其余评测路径。
- Tokio 管网络和租约。CPU 密集任务通过有界工作池执行，渲染和分析设置独立并发、内存与临时盘配额。外部进程使用隔离目录、禁网、禁宏、超时终止和输出大小限制。不要在数据库事务内等待转换或远端调用。
- PostgreSQL 统一调度与对账。只有多消费者需要独立重放时再评估 Kafka，有明确热点瓶颈再评估 Redis。DataFusion 批量复算后持久化摘要，连续压测证实并发扫描仍超出目标时再比较 ClickHouse。
- 代价包括编译时间、字体和模板一致性、旧格式支持差异。上线前锁定工具链、依赖、字体、镜像与外部工具版本。按相同样本重跑回读和指标基准，再批准升级。
