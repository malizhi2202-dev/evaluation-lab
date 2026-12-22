# 衡量实验室前端

[正式工作区](http://127.0.0.1:30004/) 由 React、TypeScript 和 Vite 构建。TanStack Query 请求同源 Rust API，ECharts 按需加载。[交互原型](http://127.0.0.1:30004/prototype.html) 复用正式页面，读取合成测试样例，禁止业务请求和原件访问。正式页面在 API 不可用时显示连接错误，不回退到演示数据。

## 本地启动

以下命令从仓库根目录执行。需要 Rust、Node.js（本机验证为 20.20.2）、npm、PostgreSQL 服务端及 pg_config。发票 PDF 和图像需要 Typst 0.15.0 与 Noto Serif CJK SC 字体，typst 可放在 PATH 或 .lab/bin 下。

在第一个终端运行服务，默认监听 127.0.0.1:30104。

```sh
./scripts/start.sh
```

脚本使用当前普通用户在 .lab/pg 创建仅监听本地 Unix 套接字的数据库，并运行迁移。也可预设 DATABASE_URL 使用专用 PostgreSQL 数据库。文档和报告文件默认保存在 .lab/objects，设置 LAB_BUCKET 后使用 object_store 的 AWS 环境变量配置对象存储。请同时备份数据库和对象目录。

开发时在第二个终端启动 Vite。使用终端打印的地址，开发代理会转发 /api/。

```sh
cd frontend
npm ci
npm run dev
```

部署本地构建时需安装 Nginx，并提供 /etc/nginx/mime.types。以下命令从仓库根目录运行。若 30004 已有本项目的 Nginx，可预设 LAB_NGINX_DIR 指向它的启动目录。

```sh
(cd frontend && npm ci && npm run build)
./scripts/serve-web.sh
curl -fsS http://127.0.0.1:30004/api/health
```

默认仅供单用户在本机使用。尚未实现多租户鉴权，避免直接对公网开放。修改 LAB_PORT 时需同步修改 Vite 与 Nginx 的代理目标。

## 第一轮对比

1. 在[数据集中心](http://127.0.0.1:30004/#corpus?view=generate)生成标准业务记录，检查后冻结。每个大类均可发布至知识库和记忆库。
2. 在问答生成 Agent 选择角度和数量。出题与文档生成都直接读取同一冻结版本。当前使用确定性业务规则，未调用生成模型。
3. 选择多格式文档，生成同源 MD 和 JSON 快照。通用模板也支持 DOCX、XLSX、TXT、CSV、HTML。财务发票另有专用票面模板。图片需核验，本地索引只检索文字。
4. 在同源格式对比页将题集与快照核验并绑定。在数据分发中分别发布，等待两个发布任务就绪。
5. 进入知识库或记忆库测试，可单次检索或选同一题集的两个发布版本，分别指定 Top K。核对计划后提交，到任务中心查看进度，到实验管理打开报告。
6. 报告支持指标、耗时、样本差异、逐题链路与跨实验比较。质量变化筛选由 /api/v1/runs/{id}/diff 分页执行。导出时会在浏览器合并完整明细，请留意大批量导出的内存占用。

每题以对应来源记录为相关项。检索召回率表示命中来源的比例，精确率按命中数除以 K。Agent 可比较同一版本关闭和启用资料库的效果，也可在相同资料上比较两个 Agent 版本。默认按标准值精确匹配，也可选择忽略大小写并合并连续空白。纯检索没有模型计费数据。本地合成样例用于验证流程，不能代表生产环境效果。

## 资料权限与评测流程

业务接口统一使用 `/api/v1`。[接口表](../docs/backend-design.md#4-从接口到可靠执行)列出了路径、方法和参数变化。健康检查仍为 `GET /api/health`。

- 知识库按发布版本共享检索。记忆库使用原记录的用户 ID，未提供时按记录序号分配 user-1、user-2 等合成用户。隔离键为发布版本与用户 ID 的组合。把有用户字段的资料发布到共享知识库前，请确认允许共享。
- [我的 Agent](http://127.0.0.1:30004/#agents)保存本机运行时、启用模型、工作指令、可用库和选定的 Skills，不强制关联发布版本。Skills 作为文本指令追加到系统提示。MCP 页面仅登记服务目录，不执行工具。旧版 HTTP Agent 保留历史记录，需编辑并选择本机运行时后保存为新版本。
- [Agent 评测](http://127.0.0.1:30004/#experiment)按实验选择主发布版本和题集。联合检索最多使用同一文档快照的八个不同资料库。各库返回 Top K 后按记录去重并以倒数排名融合，分值为各库 1 / (60 + 名次) 之和。两个 Agent 对比时只能选双方都绑定的资料库。
- [实验方案](http://127.0.0.1:30004/#plans)核对并冻结参数后，可直接启动，或保存到[自动评测](http://127.0.0.1:30004/#automation)中复用。预约时间按浏览器本地时区输入，后端存储为绝对时间。服务关闭期间到期的任务将在恢复运行后执行。可在[任务中心](http://127.0.0.1:30004/#tasks)取消、重试或查看任务事件。
- [数据集对比](http://127.0.0.1:30004/#datasets)按所选实验的评测类型筛选。同题集趋势也区分知识库、记忆库、单 Agent 资源对照和双 Agent 对照。实例监控显示关联评测的端到端结果，不能作为生产流量或单个组件健康度的直接度量。

## 配置与复用实验

「新建实验」可选择知识库、记忆库或 Agent。选定对照组后，可在本页直接调整样本和验收标准。切换评测类型时，草稿暂存在当前标签页的内存中。刷新或关闭页面会丢弃草稿。长期复用请在核对时选择「保存并设置调度」，随后可在「实验方案」选择已保存的配置。

- 三个快捷选项只调整题数和重复次数。10 题快测、100 题三轮稳定性测试和全量回归使用同一套筛选条件。
- 按用户筛选只对以记忆库为主库的实验开放。指定用户时过滤原始问题，保留原有检索身份。没有共同可答题目会阻止启动。
- 设定随机种子后，同一题集、同一可答范围、同一题量可以复现样本。A、B 两组及每轮回放都使用同一份样本。
- 主指标阈值按百分制填写。检索支持召回率、精确率、MRR、NDCG，Agent 使用答案准确率。质量与 P95 只统计双方成功配对的记录，配对率按成功对数除以总对数。验收未通过与执行失败分别展示。
- 单次超时作用于一个问题的一组调用，单位为秒。0 保留原有调用限制。P95 上限单位为毫秒，0 代表不限。

### 专项评测

| 对象 | 在哪里设置 | 如何看结果 |
| --- | --- | --- |
| 本地知识库 | 在 A、B 两组分别选择整篇或 64 至 1024 字符的固定窗口，可开启词项重排 | 每次实验在内存中重建检索索引，记录命中片段序号。按来源去重。重排候选数为 4 × K，上限 50，采用词项集合的 Dice 相似度 |
| 本地记忆库 | 选择跨会话读取、更新、冲突、删除或未知用户。比较保留历史与只保留最新可信记录 | 读取发布版本到独立索引，用合成事件模拟会话。跨会话测试把题中编号改为“上次讨论的记录”，比较是否在检索时恢复上一次的编号。检查有效文档命中、无旧值和负例零命中。只测试本地规则，不能推断外部记忆库的写入、物理删除或跨会话推理能力 |
| Agent | 开启第二轮核对、检索工具选择或来源引用，可选已接入的另一个 Agent 作裁判 | 查看样本差异中的执行轨迹，核对检索选择、首轮回答、引用和裁判结果。第二轮显式携带上一轮问答。仅允许 search 和 skip 两种动作，不调用任意 MCP 工具 |
| 记忆 Agent | 选择单个本地记忆库并设置遗忘或未知用户 | 将应答改为“未知”，统计应拒答样本的拒答率。模型回答可能与检索层零命中结果不同 |

引用准确率以非空检索结果中引用文档是否为标注来源计算。模型裁判必须绑定评测资料库，另行接收原问题、参考答案、候选回答和返回证据，逐题评估语义正确性和证据支持度。无证据时不计算忠实度。裁判的耗时和 Token 单独展示。回答端的时间不含裁判，单题超时覆盖整个流程。启用裁判前确认数据可发往该运行时使用的模型。

### 批量运行与统计

- 在「并发与预算」设置并行执行的单题组数，检索最高 8，Agent 最高 3。吞吐量按本次执行的单题组数除以实际耗时计算，包括结果写入，索引加载不计入。
- 核对前可设置单次估价、调用上限、预估费用上限。每次检索、工具选择、问答、裁判分别计一次。未配置单价时不估价。此处是运行前上限估算，服务商实际计费、失败重试和内部调用可能不同。
- 在[自动评测](http://127.0.0.1:30004/#automation?matrix=1)选择 2–8 个方案。整批在一个事务里入队，批次内顺序执行。超出批次预算时整批拒绝。不同样本或不同主指标不可直接横向归因。
- 收益分析展示 B 减 A 的配对差异。按来源记录分组，每次有放回抽取相同数量的记录，每条记录保留全部成功配对的问题和重复轮次。重复 1000 次取百分位区间。少于 10 条来源时不计算。区间是探索性估计，未校正多重比较。

## 本机运行时发现

打开[运行时发现](http://127.0.0.1:30004/#runtimes)或点击「重新发现」会读取 GET /api/v1/runtimes。扫描对象为 Rust 服务所在主机及其用户。命令名参考 Multica 的守护进程列表，按指定路径、服务 PATH、启动时获取的登录 PATH 和常见安装目录查找。忽略相对目录和 ~/.multica/hooks，保留实际命令入口。可在服务启动前设置 LAB_HERMES_PATH 或 LAB_CLAUDE_PATH 等绝对路径，也接受对应的 MULTICA_*_PATH。服务启动后更改 PATH 需要重启服务。

本机清单支持识别 ~/.dsh/settings.yaml、~/.hermes/config.yaml、~/.codex/config.toml、~/.claude/settings.json 的默认模型。仅读取简单模型标识，复杂配置可能显示未识别。Linux 上按当前用户的进程名辅助判断状态。仅找到配置时仍列出，已找到命令也不代表登录、推理或协议握手成功。扫描不执行 CLI，不读取进程参数，不导入账号凭据。点击行内「创建 Agent」会带入对应命令和默认模型，Codex 可从本地 models_cache.json 读取模型和推理强度。头像、名称、描述、开场白、指令、技能和资料库绑定随版本保存。

当前自动评测支持 Codex CLI。执行前检查命令路径、文件元数据和模型。每次调用在临时目录中执行 codex exec，使用只读沙箱，忽略用户配置，关闭 shell 工具并从标准输入读取问题和检索资料。需要兼容的 CLI 和登录状态，依赖自定义提供方配置的环境可能无法调用。启动评测会向运行时的模型提供方发送内容并可能产生费用。其他已发现的命令可创建 Agent，暂未接入自动评测。只读检查可运行 `python3 backend/tests/local_runtimes.py`。

## 接入外部服务

在[知识库与记忆库](http://127.0.0.1:30004/#registry)中登记知识库和记忆库。组件使用 POST /api/v1/connections 接收数组，使用 POST /api/v1/connection-checks 检查指定连接。

管理员通过 LAB_ALLOWED_TARGETS 配置允许的地址和凭据组合，多项以逗号分隔。未授权的地址保留为待授权状态。密钥由服务进程环境提供，避免将明文填入表单或提交到仓库。

```sh
export LAB_ALLOWED_TARGETS='https://kb.example.org|LAB_SECRET_KB'
```

也可以设置 LAB_TARGETS 指向私有 JSON 清单文件。修改启动配置后重启 Rust 服务。下面的示例需替换为实际部署信息。

```json
[
  {"name":"文档检索","kind":"knowledge_http","url":"https://kb.example.org","token_env":"LAB_SECRET_KB"},
  {"name":"用户记忆","kind":"memory_http","url":"https://memory.example.org","token_env":"LAB_SECRET_MEMORY"},
  {"name":"自研知识库","kind":"goweb","url":"https://goweb.example.org","repository":1,"kb":1,"token_env":"LAB_SECRET_GOWEB"}
]
```

- knowledge_http 和 memory_http 需要适配服务。GET /health 返回 {"ok":true}。POST /write 接收 multipart 字段 file、namespace、subject、record 和 Idempotency-Key 请求头，索引就绪后返回 {"id":"文档编号","ready":true}。POST /search 接收 namespace、subject、query、top_k，返回 {"hits":[{"id":"文档编号","content":"正文","score":1}]}。记忆服务需要按 subject 隔离。
- goweb 需要已绑定的仓库和知识库。具体请求和返回校验见 [gateway.rs](../backend/src/gateway.rs)。[适配目录](../docs/connector-catalog.md)记录当前支持范围，其他产品需要实现上述协议或提供专用适配器。
- 自动评测支持一次预约与有限次数回放。周期调度、生产流量持续采集、外部 OCR 和任意原件导入尚未实现。

## 验证
容器内的隔离回归步骤和逐页结果见[前端验收记录](../docs/frontend-acceptance.md)。


```sh
cargo test --locked --manifest-path backend/Cargo.toml
(cd frontend && npm run build)
python3 backend/tests/browser.py
python3 backend/tests/library.py
python3 scripts/sync-api-docs.py --check
```

浏览器测试需 Python Playwright 和 Chromium，默认只读。本机可用 .lab/check/bin/python。以下用例会在当前工作区持久化合成数据与报告，分别覆盖知识库、记忆库和发票流程。

```sh
LAB_WRITE_TEST=1 python3 backend/tests/browser.py
python3 backend/tests/library.py
python3 scripts/sync-api-docs.py --check
LAB_WRITE_TEST=1 LAB_TEST_MEMORY=1 python3 backend/tests/browser.py
python3 backend/tests/library.py
python3 scripts/sync-api-docs.py --check
python3 backend/tests/smoke.py
```
