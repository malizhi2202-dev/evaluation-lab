# 通用评测与数据集中台 · 首版方案

[统一读写原型](http://127.0.0.1:30004/#gateway) · [中间层技术方案](connector-design.md) · [知识库与记忆库适配目录](connector-catalog.md)

2026-12-21 · 讨论稿。以下是拟建能力和验收方式，未部署、未取得客户对比结果。Hermes 指 Nous Research Hermes Agent，DSH 指 DeepSeek Harness。

## 1. 只做一个闭环

平台发现项目有权限使用的已部署运行时。用户在选定实例中创建自己的 Agent，设置指令，绑定必要的记忆库、知识库与工具，启用运行时提供的模型。评测人员选择任务集、基线 Agent 和候选配置，固定其他条件后回放同一批任务。可以只对比两个智能体、切换记忆策略或工具，也可以把知识库作为其中一个变量。没有知识库的实验直接使用任务集，不需要上传文档。

报告先回答准确率变化多少、在哪个环节节省了多少时间与 Token、减少了几轮问答、P50 与 P95 是否同时改善。再按方案实际使用的能力展示检索证据、记忆读写或工具调用。每个差异可以追溯到任务及调用记录。实例健康与实验得分分开呈现。

首版自研三件事：连接器与组合配置、可重放的实验调度、统一的证据和计分口径。原件存储、标注、底层检索和实验看板复用已有产品。生产知识库是被测目标之一，评测中台独立部署、独立数据库、通过公开接口操作。

### 控制面与实施入口

- [交互原型与控制面](spec.md)从运行时发现和创建 Agent 开始，提供组件接入、监控、实验配置、任务执行与结果复查。检索横评和接库收益作为专项分析。
- [批量处理与监控方案](operations.md)说明如何按业务、容器、版式、权限和容量组织语料，如何绑定运行环境、工具、记忆和目标库，以及不同指标的来源、分母、聚合、告警与限制。
- [底层编排与实验设计](plan.md)覆盖开源选型、不可变计划、幂等恢复与统计归因。下文的微型样例仅用于接口冒烟验证，生产任务以快照和分区为调度单位。

## 2. 运行时与 Agent 的关系

一个运行时可以承载多个独立版本的 Agent。实验引用 Agent 版本、数据快照、问题集、资源对照配置和评分规则。运行时和模型由 Agent 版本确定，实验记录实际生效的配置。连接只保存一次，可在多套实验复用。组合保存时锁定版本和非敏感配置摘要，运行时再按身份注入凭据。

| 类型 | 接入示例 | 其他可选适配 | 统一操作 |
|---|---|---|---|
| 运行时 | [Hermes](https://hermesagent.com/docs/user-guide/features/mcp/)、[DSH](https://github.com/deepseek-ai/DeepSeek-Harness) | 自定义 HTTP / SSE Agent | 创建隔离会话、执行一轮、收集事件、结束 |
| 工具 | MCP 只读检索、记忆读写、固定网页快照查询 | Hermes 原生搜索、浏览、文件工具及其他 MCP 服务 | 发现工具定义、授权、调用、记录结果；原生工具仅在支持的运行时可选 |
| 记忆 | 关闭、[Mem0](https://github.com/mem0ai/mem0)、[Hermes 原生记忆](https://hermesagent.com/docs/user-guide/features/memory/) | [Graphiti](https://github.com/getzep/graphiti) 等时序图记忆 | 写会话事件、按用户召回、纠正、隔离或重建 |
| 运行时提供的模型 | 统一推理接口 | 自定义推理服务 | 在 Agent 中启用，记录模型版本、参数、输入输出用量与时延 |
| 知识库 | 自定义检索 API、[RAGFlow](https://github.com/infiniflow/ragflow) | [WeKnora](https://github.com/Tencent/WeKnora)、[Dify](https://docs.dify.ai/en/cloud/use-dify/knowledge/test-retrieval)、[FastGPT](https://github.com/labring/FastGPT)、[MaxKB](https://github.com/1Panel-dev/MaxKB) | 上传、等就绪、检索、可选对话与删除 |
| 评分 | 规则、人工复核 | Ragas、固定裁判模型 | 输入相同逐题记录，输出指标、理由、评分版本 |

每种连接声明 capabilities，例如 search、chat、write_memory、reset、list_chunks、citations。只支持 Chat 的产品只能参加端到端赛道。Hermes 原生记忆无法直接挂给 DSH 时，在两端改用同一个外部记忆服务。工具名称冲突按连接起别名。多库同时挂载可选“智能体自主选库”或“固定并行查库”，两种策略分别计分。无论接几个库，总证据 token 预算相同。

**Hermes 与 DSH 的共同入口。** 中台提供只读 MCP 工具 search_evidence(question)，返回来源、原文位置、块 ID 和片段。工具后端在实验配置中绑定，不让模型传租户或切换授权库。记忆单列 remember、recall、forget 能力，按实验组、重复轮次、用户隔离。Hermes 用独立 profile 的 mcp_servers 配置；DSH 复用 [网关配置](../../goweb_kb_platform/agent-runtime/profile/cordis.patch.yml) 的 streamable-http 客户端，在试验副本绑定相同工具。运行前校验 initialize、tools/list 和一次有标准答案的 tools/call。

项目现有 [MCP 工具](../../goweb_kb_platform/backend/cmd/server/mcp_tools.go) 包含列库、文档读取等能力。不能用列库成功代替检索接通。未发现通用正文检索工具时，独立桥接器调用平台 Search。原生 MCP 的会话短令牌、检索 API Key 和 DSH 网关令牌分别管理。

## 3. 数据集与评测模块如何部署

| 独立部署单元 | 建议首版 | 数据归属 |
|---|---|---|
| 数据集平台 | PostgreSQL + S3 兼容对象存储，复核可选 [Label Studio](https://labelstud.io/guide/install) | 原件、来源、许可、页码、问题、证据、人工裁决 |
| 评测平台 | Rust API + Rust Worker + DataFusion，可选 [Phoenix](https://arize.com/docs/phoenix/self-hosting/deployment-options/docker)；已有 [Langfuse](https://langfuse.com/docs/evaluation/overview) 时换结果发布器 | 实验配置、任务状态、原始输出、指标和报告 |
| 运行环境 | Docker Compose 起步，Tokio 调度 Rust Worker，PostgreSQL 记录业务租约，文件只传对象引用 | 每次尝试单独留档；超时回收任务，已完成题不用重跑 |

部署顺序：先建独立网络、卷、服务身份和数据库 → 启动存储与评测 API → 启动采集、入库、回放、评分 Worker → 注册连接 → 用一份 5 题冻结样本验收。外部服务访问密钥不进入题集或报告。原始结果先落中台，再发布到看板，避免换工具就丢实验。

[后端设计](backend-design.md)将标准记录分别关联到题集和文件或事件快照。suite_binding 根据字段核验各快照。目标库的 delivery 单独维护原件哈希、目标系统、库 ID、外部文档 ID、状态和版本。问题和答案不进入被测库。

## 4. 大量数据如何获取、切片、自动出题

| 数据源 | 获取和处理 | 应测内容 |
|---|---|---|
| [T2Retrieval](https://huggingface.co/datasets/C-MTEB/T2Retrieval) 与 [相关性标注](https://huggingface.co/datasets/C-MTEB/T2Retrieval-qrels)、[BEIR](https://github.com/beir-cellar/beir) | 分开下载正文、查询、相关文档表。先抽 100 题，保留所有正例，再补到 3,000 篇候选 | 中文与跨领域文档召回，不能把相关文档标注当成标准答案 |
| [OmniDocBench](https://huggingface.co/datasets/opendatalab/OmniDocBench)、[HotpotQA](https://huggingface.co/datasets/hotpotqa/hotpot_qa) | 保留页面坐标、阅读顺序或跨文档支持事实 | 解析、表格关系、证据完整性 |
| [LongMemEval](https://github.com/xiaowu0162/LongMemEval)、[LoCoMo](https://github.com/snap-research/locomo) | 按用户、会话和时间顺序回放历史，封存测试问题后的消息 | 跨会话记忆、更新、时间推理、拒答 |
| 授权网络与自有资料 | URL 白名单、站点地图、公开 API、压缩包或对象存储；限速、断点续传、哈希去重，记录抓取时间与许可 | 真实业务分布、增量更新、撤回和角色隔离 |
| 可控合成 | 从同一事实表生成 TXT、Markdown、HTML、CSV、JSON、Word、Excel、PPT、单栏及双栏 PDF、扫描 PDF、PNG、JPEG | 每种格式单独入库，避免扫描件问题由 TXT 副本代答 |

公开数据可用 [HF CLI](https://huggingface.co/docs/huggingface_hub/guides/cli) 先估算容量，再按固定提交下载。以下命令获取中文语料与标注，正式快照应追加各自的 --revision 提交号。

```bash
hf download C-MTEB/T2Retrieval --repo-type dataset --local-dir raw/t2
hf download C-MTEB/T2Retrieval-qrels --repo-type dataset --local-dir raw/t2-labels
```

### 切片与出题分开

1. **保留真值。** 统一给原件、页、段、单元格、会话事件分配稳定 ID。先按文档家族、版本和用户分开发集与盲测集，再生成题。正文去重必须保留版本差异。
2. **明确谁切片。** 产品赛道让各知识库用原生方式解析与切片，保存实际参数；算法赛道统一按标题和段落切片并禁止二次拆分，做不到的产品单列。记忆库按时间写事件，不把整段对话一次性作为文档上传。
3. **生成。** 已有标注优先复用。自动出题只从冻结的标准记录读取事实、条件和字段路径，生成直接题、口语题、跨段题、相似编号干扰题、时效题和无答案题。跨文档题至少两条独立证据。无答案题需在整个授权快照复查。只有原件时允许测试入库性能，自动出题需先提供标准记录。
4. **质检。** 先做原文定位、数字单位和重复校验，再由独立模型盲答和人工抽检。争议题不发布。按格式和难度展示通过率。按分层抽样预算扩展，低覆盖的格式单独补采。
5. **发布。** 每题保存 question_id、角色、查询时点、必需证据组、可接受答案、禁止事实、可回答标识。金标准引用记录和字段，独立映射到各文档范围，不依赖某家引擎的块 ID。被测系统只收到问题及允许的上下文。

## 5. 适配示例 · 现有知识库的入库和监控

**首次接入。** 在隔离空间建立手动同步的资产项目，绑定一个空 KB。导入凭据具有 documents 写入权限，助手只持限目标库的 search Key。先发布一个覆盖目标格式的试验分片，后续按失败率和解析积压调整并发。数据清单只允许正文文件。

| 步骤 | 现有接口，前缀 /api/v1 | 通过条件 |
|---|---|---|
| 上传 | POST /repositories/{repo_id}/documents，multipart 字段 file，X-API-Key 鉴权 | 持久化 document_id、task_id、request_id。手动模式 task_id 可为 0 |
| 同步 | POST /repositories/{repo_id}/sync；多库指定目标用 POST /documents/{doc_id}/sync?kb_id={kb_id} | auto 已触发任务时避免重复。超时先查映射再补传 |
| 核对 | GET /tasks/{id}/logs，GET /kbs/{kb_id}/documents?view=synced 或 unsynced | 比对原件清单、就绪状态与失败项；检查元数据过滤结果 |
| 抽检 | POST /kbs/{kb_id}/search，传 {"query":"抽检问题","top_k":5,"mode":"hybrid"} | 保存 data 数组的 doc_id、chunk_id、content、citation 与 request_id，按映射回查来源 |
| 对话 | POST /kbs/{kb_id}/chat，传 {"question":"问题"} | 分离 SSE 的 answer、references、error、complete；HTTP 200 不代表流成功 |

依据：[上传与同步](../../goweb_kb_platform/backend/internal/repositoryapi/handler.go)、[检索入口](../../goweb_kb_platform/backend/internal/search/handler.go)、[会话入口](../../goweb_kb_platform/backend/internal/chat/handler.go)。重复入库以数据版本、目标库、文件哈希和切片配置指纹识别。保留同内容的来源别名，切片参数变化需重建或重解析。

**无需修改被测业务代码的观测分三级。**

- 纯黑盒：客户端记录题号、身份、目标、首个答案时间、总时延、错误、引用、可见片段。只开放 Chat 时仅评价答案和时延，不反推隐藏召回率。
- 现有证据：用有权限的管理会话查询 [GET /traces/search](../../goweb_kb_platform/backend/internal/trace/handler.go)，关联 request_id、engine_ms、total_ms、hits；配合任务日志和原生控制台。查询命中内容不等于浏览全库切片。
- 工具边界：独立 MCP 网关记录调用、参数摘要、结果 ID、耗时与失败。区分未调用、调用失败、召回不全、模型未采用。没有权限或端点的内部数据标记不可见。

## 6. 专项实验示例 · 同一智能体、不同知识与记忆组合

示例：企业制度规定“住宿超额须审批”，用户第一轮说“我在上海”，第二轮更正为“已调杭州”。测试问“按我现在所在城市应执行哪个标准，超额找谁？”答案同时依赖最新个人事实和现行制度。另一个用户不得读到该记忆。同一题对所有组固定用户问题，不在题干透露杭州。

| 组 | 工具配置 | 用来回答的问题 |
|---|---|---|
| A | 无记忆、无知识库 | 模型本身能答多少 |
| B | 仅外部记忆 M | 记忆能否正确保留并更新用户事实 |
| C | 仅检索实例 K | 能否找到现行制度 |
| D | M + K | 两类证据能否同时被使用 |
| E | M + 检索实例 K₂ | 相同记忆下，两个实例的差别 |
| F | 直接提供人工核对证据，关闭工具 | 生成模型是否具备答题能力 |

- 两套运行时 × 六组 × 100 题 × 三次重复 = 3,600 次评分回合，另计历史会话写入与裁判调用。首次只跑 5 题 × 两套运行时 × 六组 = 60 次，先查隔离与日志。
- 分别计算 C−A、D−B 的接库收益，B−A、D−C 的记忆收益，D−C−B+A 的交互作用，D−E 的实例相对收益。统一用同题事实正确率算差值，引用、权限另列。按制度题、记忆题和混合题分层；缺失必需信息时合理拒答另行计分。
- 固定模型版本、系统提示词、工具说明、温度、最大轮次、证据预算、权限和时间快照。禁用非目标网页、文件和长期记忆；每组从同一初始状态克隆，每次重复重置。无法重置用独立命名空间重放。按题随机组序，防止顺序和缓存偏差。
- 从项目已登记实例中选择基线与候选。比较封装开销时复用同一索引并核对下游请求，比较交付效果时分别建库。仅支持对话的实例进入端到端评测，不能据此推断检索质量。

## 7. 报告和验收

| 指标 | 计算及判读 |
|---|---|
| 文档召回 | 前 K 个不同文档命中的标准文档数 / 标准文档数。只看得到 K 块时单列前 K 块覆盖率 |
| 完整证据 | 所有必需证据组各命中至少一项才算全齐；另报首个相关结果排名倒数的均值 MRR |
| 记忆 | 最新事实命中、已撤回事实残留、时间顺序、跨用户泄露；遗忘测试以删除后新会话验证 |
| 智能体 | 应调用 → 实际调用 → 工具成功 → 证据齐全 → 答对；另报误调用、连续三次成功和最终状态 |
| 回答 | 事实正确率、引用支持率、无答案误答率、有答案误拒率。人工盲审校准模型评分 |
| 效率 | P50/P95/P99 首字与总时延、失败率、入库到可检索耗时、操作人时、每次合格回答总费用 |

报告必须给出样本数、错误与超时、同题由错变对和由对变错清单。按文档家族或用户做配对重采样，给出 95% 区间。缺数据不填零，权限泄露或原件丢失单列并阻断发布。保留冻结响应，可换评分器离线重算。

**实施顺序**

1. 数据闭环：一个公开集、一套自有制度、一个多会话集。验收原件到证据双向可追溯，题库与正文隔离，重复导入可恢复。
2. 接入闭环：任选两个检索实例、一个外部记忆库和两个智能体，另跑一次不配置知识库的对照。验收 60 次冒烟运行各有结果或明确失败，能证明闭卷组未访问外部知识。
3. 评测闭环：按失败样本调整后冻结方案，跑正式配对实验，导出配置和逐题明细。新增第二个引擎时不修改评分规则。

第一阶段暂缓自研向量索引、训练模型、全量接通所有工具和生产环境自动调优。优先交付一个客户能自己选组件、跑对照、复查失败原因的独立产品。
