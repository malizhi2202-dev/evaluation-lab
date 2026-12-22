import { preview, fileUrl } from "./api";
import { val } from "./metrics";
import { useEffect, useState } from "react";
import {
  afterWrite,
  api,
  date,
  go,
  useAction,
  useData,
  useLab,
  type Agent,
  type Hit,
  type Target,
  type Task,
} from "./api";
import { Cards, Next, Panel, Select, Table, Tabs, Title } from "./ui";
import { Plus, RefreshCw } from "lucide-react";
const kinds: Record<string, string> = {
  knowledge: "本地文档索引",
  memory: "本地用户记忆",
  knowledge_http: "HTTP 知识库",
  memory_http: "HTTP 记忆库",
  goweb: "goweb_kb_platform",
};
export const memory = (t?: Target) => !!t?.kind.startsWith("memory");
function Status({ t }: { t: Target }) {
  const { db } = useLab();
  const r = db.probes.find((p) => p.target === t.name);
  return t.pending ? (
    <span className="bad">待授权</span>
  ) : r ? (
    <span className={r.ok ? "good" : "bad"}>
      {r.ok ? "检测通过" : "检测失败"} · {date(r.checked)}
    </span>
  ) : (
    <span className="muted">未检测</span>
  );
}
type LocalRuntime = {
  name: string;
  command: string;
  path: string | null;
  running: boolean;
  config: string | null;
  model: string | null;
  models: string[];
  efforts: Record<string, string[]>;
  evaluation: boolean;
  fingerprint: string | null;
};
export function available(config: Agent, tools?: LocalRuntime[]) {
  return tools?.some(
    (t) =>
      t.evaluation &&
      t.command === config.runtime &&
      t.fingerprint === config.fingerprint &&
      (!config.model || t.models.includes(config.model)),
  );
}
export function useInventory() {
  return useData<{ items: LocalRuntime[] }>("runtimes");
}
function ServiceFields() {
  return (
    <div className="grid">
      <label>
        服务根地址
        <input name="url" type="url" placeholder="https://服务域名" required />
      </label>
      <label>
        Bearer 凭据环境变量（可选）
        <input
          name="token_env"
          pattern="LAB_SECRET_[A-Z0-9_]+"
          placeholder="LAB_SECRET_SERVICE"
        />
      </label>
    </div>
  );
}

export function Runtime() {
  const local = useInventory();
  const { db } = useLab();
  const tools = local.data?.items || [];

  const { notify } = useLab();
  return (
    <>
      <Title
        title="运行时发现"
        desc="检查本机安装的执行环境。进程和配置可用于识别，不能证明运行时已经可调用。"
      >
        <button
          disabled={local.isFetching}
          onClick={async () => {
            const scan = await local.refetch();
            notify(
              scan.isError
                ? "扫描失败"
                : "本机发现 " + scan.data?.items.length + " 项",
            );
          }}
        >
          <RefreshCw size={16} />
          重新发现
        </button>
      </Title>
      <Panel
        title={"本机运行时 · " + tools.length}
        action={
          <span role="status">
            {local.isFetching
              ? "正在扫描…"
              : local.isError
                ? "扫描失败，请重试"
                : "上次扫描 " +
                  new Date(local.dataUpdatedAt).toLocaleTimeString()}
          </span>
        }
      >
        <Table
          headers={[
            "运行时",
            "可执行文件与配置",
            "默认模型",
            "运行状态",
            "已建 Agent",
            "操作",
          ]}
          rows={tools.map((t) => [
            <b>{t.name}</b>,
            <div className="long">
              {t.path || "未找到 " + t.command}
              <small>{t.config}</small>
            </div>,
            <div className="long">{t.model || "未识别"}</div>,
            <>
              <span className={t.fingerprint ? "good" : "muted"}>
                {t.fingerprint
                  ? t.running
                    ? "进程运行中"
                    : "已安装"
                  : t.running
                    ? "仅发现进程"
                    : "仅发现配置"}
              </span>
              <small>
                {t.fingerprint
                  ? t.evaluation
                    ? "支持自动评测"
                    : "仅支持创建"
                  : "请安装命令后重新发现"}
              </small>
            </>,
            <Next href={"agents?runtime=" + t.command}>
              {db.agents.filter((a) => a.config.runtime === t.command).length}{" "}
              个版本
            </Next>,
            t.fingerprint ? (
              <a
                className="btn primary"
                href={"#create-agent?runtime=" + t.command}
              >
                创建 Agent
              </a>
            ) : (
              <button disabled>创建 Agent</button>
            ),
          ])}
          empty={
            local.isFetching
              ? "正在扫描本机"
              : "未找到运行时，请检查本机安装和 PATH"
          }
        />
      </Panel>
    </>
  );
}

export function Agents() {
  const { db, q, task } = useLab();
  const inventory = useInventory();
  const [rt, set] = useState(q.get("runtime") || "");
  return (
    <>
      <Title
        title="我的 Agent"
        desc="保存执行环境、模型、工作指令和可用资料库。题集与发布版本在实验时选择。"
      >
        <a className="btn primary" href="#create-agent">
          <Plus size={16} />
          创建 Agent
        </a>
      </Title>
      <Panel title="Agent 列表">
        <Select
          label="运行时筛选"
          options={[
            ["", "所有运行时"],
            ...new Set([
              ...(rt ? [rt] : []),
              ...db.agents.map((a) => a.config.runtime),
            ]),
          ]}
          value={rt}
          onChange={set}
        />
        <Table
          headers={["Agent", "运行时", "启用模型", "记忆库 / 知识库", "操作"]}
          rows={db.agents
            .filter((a) => !rt || a.config.runtime === rt)
            .map(({ id, config: c }) => [
              <>
                <b>
                  {c.avatar} {c.name} · V{id}
                </b>
                <small>{c.description || c.instructions}</small>
                {c.starters && <small>开场白 · {c.starters}</small>}
              </>,
              c.runtime,
              c.model || "运行时默认",
              c.resources?.join("、") ||
                (c.publication ? task(c.publication)?.params.target : "未绑定"),
              <div className="row">
                {available(c, inventory.data?.items) ? (
                  <a className="btn primary" href={"#experiment?agent=" + id}>
                    用于评测
                  </a>
                ) : (
                  <small>暂不可评测</small>
                )}
                <a href={"#create-agent?copy=" + id}>编辑或复制</a>
              </div>,
            ])}
          empty={<Next href="runtimes">从已部署的运行时创建 Agent</Next>}
        />
      </Panel>
    </>
  );
}
export function AgentForm() {
  const { db, q, resources } = useLab(),
    { busy, run } = useAction();
  const initial = db.agents.find((a) => a.id === Number(q.get("copy")))?.config;
  const inventory = useInventory();
  const runtimes = inventory.data?.items.filter((t) => t.fingerprint) || [];
  const [choice, set] = useState(q.get("runtime") || initial?.runtime || "");
  const rt =
    runtimes.find((t) => t.command === choice) ||
    (!choice ? runtimes.find((t) => t.evaluation) || runtimes[0] : undefined);
  const [selection, pick] = useState<string | undefined>(initial?.model);
  const model = selection ?? rt?.model ?? "";
  const efforts = rt?.efforts[model] || [];
  return (
    <>
      <Title title={initial ? "编辑 Agent 并创建新版本" : "创建 Agent"}>
        <Next href="agents">返回我的 Agent</Next>
      </Title>
      {!runtimes.length ? (
        <Panel
          title={
            inventory.isFetching
              ? "正在发现运行时…"
              : inventory.isError
                ? "扫描失败"
                : "未发现可执行的运行时"
          }
        >
          <Next href="runtimes">重新发现运行时</Next>
        </Panel>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fields = new FormData(e.currentTarget);
            const raw = Object.fromEntries(fields);
            run(async () => {
              await api("agents", {
                ...raw,
                runtime: rt?.command,
                model,
                resources: fields.getAll("resources"),
                skills: fields.getAll("skills").map(Number),
              });
              await afterWrite("agents");
            });
          }}
        >
          <Panel title="基本信息">
            <div className="grid">
              <label>
                头像
                <select name="avatar" defaultValue={initial?.avatar || "🤖"}>
                  {["🤖", "🧠", "🔎", "📚", "🧾", "🛠️", "💬", "🦉"].map((a) => (
                    <option key={a}>{a}</option>
                  ))}
                </select>
              </label>
              <label>
                Agent 名称
                <input
                  name="name"
                  maxLength={100}
                  placeholder="例如 财务核对助手"
                  defaultValue={initial?.name}
                  required
                />
              </label>
              <label>
                描述
                <input
                  name="description"
                  maxLength={500}
                  defaultValue={initial?.description}
                  placeholder="简述职责和使用场景"
                />
              </label>
            </div>
          </Panel>
          <Panel
            title="执行环境"
            action={<Next href="runtimes">查看运行时</Next>}
          >
            <div className="grid">
              <Select
                label="运行时"
                value={rt?.command || ""}
                options={[
                  ...(!rt
                    ? [["", "请重新选择运行时"] as [string, string]]
                    : []),
                  ...runtimes.map(
                    (t) => [t.command, t.name] as [string, string],
                  ),
                ]}
                onChange={(v) => {
                  set(v);
                  pick(undefined);
                }}
              />
              <Select
                label="启用模型"
                value={model}
                options={[
                  ...(model && !rt?.models.includes(model)
                    ? [[model, "原模型不可用"] as [string, string]]
                    : []),
                  ...(!rt?.model || !model
                    ? [["", "运行时默认"] as [string, string]]
                    : []),
                  ...(rt?.models || []),
                ]}
                onChange={pick}
              />
              {!!efforts.length && (
                <label>
                  推理强度
                  <select
                    key={rt?.command + ":" + model}
                    name="effort"
                    defaultValue={
                      initial?.model === model ? initial.effort : ""
                    }
                  >
                    <option value="">默认</option>
                    {efforts.map((e) => (
                      <option key={e}>{e}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {rt && (
              <p className="long">
                {rt.path} ·{" "}
                {rt.evaluation
                  ? "可用于自动评测，执行时需要本机已登录"
                  : "可以保存 Agent，当前运行时尚未接入自动评测"}
              </p>
            )}
            {model && !rt?.models.includes(model) && (
              <p className="bad">原模型已不可用，请重新选择。</p>
            )}
          </Panel>
          <Panel title="行为与技能">
            <label>
              工作指令
              <textarea
                rows={5}
                name="instructions"
                maxLength={1800}
                required
                defaultValue={
                  initial?.instructions ||
                  "请根据已有资料回答，只返回答案值，金额保留两位小数，不含单位。缺少依据时回答“未知”。"
                }
              />
            </label>
            <label>
              对话开场白（每行一条，仅用于展示）
              <textarea
                rows={2}
                name="starters"
                maxLength={800}
                defaultValue={initial?.starters}
                placeholder="例如 帮我核对这张发票的价税合计"
              />
            </label>
            <h3>技能指令</h3>
            <div className="row">
              {db.extensions
                .filter((e) => e.kind === "skill")
                .map((e) => (
                  <label key={e.id}>
                    <input
                      type="checkbox"
                      name="skills"
                      value={e.id}
                      defaultChecked={initial?.skills?.includes(e.id)}
                    />
                    {e.name}
                  </label>
                ))}
              <Next href="skills">管理 Skills</Next>
            </div>
          </Panel>
          <Panel title="知识库与记忆库">
            <p>可多选，评测时再指定发布版本和题集。</p>
            <div className="row">
              {db.targets
                .filter((t) => !t.pending)
                .map((t) => (
                  <label key={t.name}>
                    <input
                      type="checkbox"
                      name="resources"
                      value={t.name}
                      defaultChecked={
                        initial && resources(initial).includes(t.name)
                      }
                    />
                    {t.name} · {memory(t) ? "记忆库" : "知识库"}
                  </label>
                ))}
            </div>
          </Panel>
          <button
            className="primary"
            disabled={busy || !rt || (!!model && !rt.models.includes(model))}
          >
            保存 Agent 版本
          </button>
        </form>
      )}
    </>
  );
}
export function Registry() {
  const { db, q } = useLab(),
    { busy, run } = useAction();
  const [kind, setKind] = useState(
      Object.hasOwn(kinds, q.get("kind") || "")
        ? q.get("kind")!
        : "knowledge_http",
    ),
    [filter, setFilter] = useState("all");
  const remote = !["knowledge", "memory"].includes(kind);
  return (
    <>
      <Title
        title="组件接入"
        desc="接入知识库和记忆库，检测连接后可在统一读写中发布资料和检索。"
      />
      <Panel title="配置连接">
        <form
          key={kind}
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const raw = Object.fromEntries(new FormData(f));
            const payload = {
              name: String(raw.name).trim(),
              kind,
              ...(remote ? { url: raw.url, token_env: raw.token_env } : {}),
              ...(kind === "goweb"
                ? { repository: Number(raw.repo), kb: Number(raw.kb) }
                : {}),
            };
            run(async () => {
              await api("connections", [payload]);
              f.reset();
            }, "配置已保存，检测连接后可用于发布或评测");
          }}
        >
          <div className="grid">
            <Select
              label="组件与接入方式"
              options={Object.entries(kinds)}
              value={kind}
              onChange={setKind}
            />
            <label>
              实例名称
              <input
                name="name"
                required
                maxLength={48}
                placeholder="例如 制度检索 · 灰度"
              />
            </label>
            {kind === "goweb" && (
              <>
                <label>
                  文档仓库 ID
                  <input type="number" name="repo" required min={1} />
                </label>
                <label>
                  检索知识库 ID
                  <input type="number" name="kb" required min={1} />
                </label>
              </>
            )}
          </div>
          {remote && (
            <>
              <ServiceFields />
              <p>
                {kind === "goweb"
                  ? "仓库上传、任务跟踪、目标库检索。"
                  : "适配器需实现 GET /health、POST /write 与 POST /search。"}
                服务端需授权根地址和凭据引用，未授权时仅保存配置。
              </p>
            </>
          )}
          <button disabled={busy} className="primary">
            保存连接
          </button>
        </form>
      </Panel>
      <Panel title={"项目组件 · " + db.targets.length}>
        <Tabs
          pills
          items={{
            all: "全部",
            knowledge: "知识库",
            memory: "记忆库",
          }}
          value={filter}
          change={setFilter}
        />
        <Table
          headers={["实例名称", "类型", "能力", "连接状态", "操作"]}
          rows={db.targets
            .filter(
              (t) =>
                filter === "all" ||
                t.kind.startsWith(filter) ||
                (filter === "knowledge" && t.kind === "goweb"),
            )
            .map((t) => [
              t.name,
              kinds[t.kind],
              "检索与发布",
              <Status t={t} />,
              <div className="row">
                <button
                  className="link"
                  disabled={busy || t.pending}
                  onClick={() =>
                    run(
                      () => api("connection-checks", { target: t.name }),
                      "连接正常",
                    )
                  }
                >
                  检测连接
                </button>
                <a href="#gateway">统一读写</a>
              </div>,
            ])}
        />
      </Panel>
    </>
  );
}
function Read() {
  const { publications, pubName, q, db } = useLab(),
    { busy, run } = useAction();
  const [id, set] = useState(
    Number(q.get("publication")) || publications[0]?.id,
  );
  const [hits, setHits] = useState<{ hits: Hit[]; ms: number }>();
  const pub = publications.find((t) => t.id === id);
  const mem = memory(db.targets.find((t) => t.name === pub?.params.target));
  const query = pub?.version === 1 ? "住宿服务" : "生效日期";
  useEffect(() => {
    if (!preview || !id) return;
    let current = true;
    api<NonNullable<typeof hits>>("searches", {
      publication: id,
      query,
      subject: mem ? "user-1" : "",
      top_k: 3,
    })
      .then((x) => {
        if (current) setHits(x);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [id, mem, query]);
  if (!pub) return <Next href="gateway">请先向目标库发布文档</Next>;
  return (
    <>
      <Select
        label="发布版本"
        value={id}
        options={publications.map((t) => [t.id, pubName(t)])}
        onChange={(v) => {
          set(+v);
          setHits(undefined);
        }}
      />
      <form
        className="controls"
        key={id}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setHits(undefined);
          run(async () =>
            setHits(
              await api("searches", {
                publication: id,
                query: f.get("query"),
                subject: f.get("subject") || "",
                top_k: Number(f.get("k")),
              }),
            ),
          );
        }}
      >
        <label>
          检索问题
          <input
            name="query"
            defaultValue={preview ? query : ""}
            placeholder="输入业务编号、文档关键词或问题"
            required
          />
        </label>
        {mem && (
          <label>
            用户 ID
            <input
              name="subject"
              defaultValue={preview ? "user-1" : ""}
              required
              placeholder="例如 user-1"
            />
          </label>
        )}
        <label className="small">
          Top K
          <input
            name="k"
            defaultValue={3}
            type="number"
            min={1}
            max={50}
            required
          />
        </label>
        <button className="primary" disabled={busy}>
          查询证据
        </button>
      </form>
      {hits && (
        <>
          <h3>
            命中 {hits.hits.length} 条 · {hits.ms.toFixed(3)} ms
          </h3>
          {hits.hits.map((h, i) => (
            <div key={i} className="shade">
              <div className="row between">
                <b>
                  {i + 1}　记录 {h.seq} · 分数{" "}
                  {h.score?.toFixed?.(4) ?? "未上报"}
                </b>
                {preview ? (
                  <small>模拟检索证据</small>
                ) : (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={fileUrl(pub.params.snapshot, h.seq)}
                  >
                    查看原件 ↗
                  </a>
                )}
              </div>
              <pre>{h.content}</pre>
            </div>
          ))}
        </>
      )}
    </>
  );
}
export function Gateway() {
  const { q, db, fmt, version } = useLab(),
    { busy, run } = useAction();
  const view = q.get("view") || "write";
  const [id, set] = useState(Number(q.get("binding")) || db.bindings[0]?.id);
  const b = db.bindings.find((b) => b.id === id);
  const [selected, choose] = useState<string[]>([]);
  const targets = db.targets.filter((t) => !t.pending);
  return (
    <>
      <Title
        title="数据分发"
        desc="同一批原始资料可分发给多个库。应用通过统一接口读取证据。"
      />
      <Panel>
        <Tabs
          items={{ write: "批量写入", read: "检索调试" }}
          value={view}
          change={(v) => go("gateway?view=" + v)}
        />
        {view === "read" ? (
          <Read />
        ) : b ? (
          <>
            <Select
              label="原始数据集与证据绑定"
              options={db.bindings.map((b) => [
                b.id,
                `B${b.id} · ${version(b.version)?.name} / ${fmt(b.snapshot)} / Q${b.suite} · ${b.eligible} 道可答题`,
              ])}
              value={id}
              onChange={(v) => {
                set(+v);
                choose([]);
              }}
            />
            <div className="flow">
              {["核验原始文件", "统一写入接口", "目标库处理", "验证可用"].map(
                (x, j) => (
                  <div className="box" key={x}>
                    <b>{x}</b>
                    <small>
                      {
                        [
                          "S" + b.snapshot + " · " + fmt(b.snapshot),
                          "按目标分发并记录状态",
                          "索引与检索",
                          "检索调试与独立评测",
                        ][j]
                      }
                    </small>
                  </div>
                ),
              )}
            </div>
            <h3>选择发布目标</h3>
            <p>
              知识库按共享资料检索。记忆库按用户隔离，缺少用户的记录按序号分配
              user-1、user-2 等测试用户。
            </p>
            <div className="row pills">
              {targets.map((t) => (
                <button
                  key={t.name}
                  aria-pressed={selected.includes(t.name)}
                  onClick={() =>
                    choose(
                      selected.includes(t.name)
                        ? selected.filter((x) => x !== t.name)
                        : [...selected, t.name],
                    )
                  }
                >
                  {selected.includes(t.name) ? "✓ " : ""}
                  {t.name}
                </button>
              ))}
            </div>
            <Table
              headers={["目标实例", "适配器", "配置", "操作"]}
              rows={targets.map((t) => [
                t.name,
                kinds[t.kind],
                <Status t={t} />,
                <button
                  className="link"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => api("connection-checks", { target: t.name }),
                      "检测通过",
                    )
                  }
                >
                  检测连接
                </button>,
              ])}
            />
            <div className="actions">
              <button
                disabled={!selected.length || busy}
                className="primary"
                onClick={() => {
                  if (
                    confirm(
                      "确认向 " + selected.join("、") + " 发布已核验原件？",
                    )
                  )
                    run(async () => {
                      for (const target of selected)
                        await api("publications", { binding: id, target });
                      await afterWrite("tasks?kind=publish");
                    });
                }}
              >
                发布到 {selected.length} 个目标
              </button>
              <Next href="corpus?view=formats">管理证据绑定</Next>
              <Next href="registry">配置更多实例</Next>
            </div>
          </>
        ) : (
          <Next href="corpus?view=formats">请先关联题集与文档快照</Next>
        )}
      </Panel>
    </>
  );
}
export function Health() {
  const { db, runs, title } = useLab(),
    { busy, run } = useAction();
  const [choice, set] = useState("");
  const [type, change] = useState("knowledge");
  const [scope, scopeSet] = useState("retrieval");
  const instances = db.targets.filter((t) => memory(t) === (type === "memory"));
  const selected = instances.find((t) => t.name === choice) || instances[0];
  const name = selected?.name;
  const tabs = (
    <Tabs
      items={{
        knowledge: "知识库",
        memory: "记忆库",
        runtime: "运行时",
        agents: "Agent",
      }}
      value={type}
      change={change}
    />
  );
  if (type === "runtime")
    return (
      <>
        <Title title="运行时监控">
          <Next href="runtimes">运行时发现</Next>
        </Title>
        {tabs}
        <Panel title="运行时问答表现">
          <Table
            headers={["运行时", "实验", "组别", "端到端成功率", "P95"]}
            rows={runs.flatMap((r) =>
              r.params.agent
                ? r.result!.arms.map((arm, i) => [
                    (i === 0 ? r.params.baseline_agent : null)?.runtime ||
                      r.params.agent!.runtime,
                    <Next href={"overview?run=" + r.id}>{title(r)}</Next>,
                    i ? "B" : "A",
                    arm.attempts
                      ? ((100 * arm.successes) / arm.attempts).toFixed(2) + "%"
                      : "—",
                    val(arm, "ms", "p95"),
                  ])
                : [],
            )}
          />
        </Panel>
      </>
    );
  if (type === "agents")
    return (
      <>
        <Title title="Agent 监控" />
        {tabs}
        <Panel title="已完成问答实验">
          <Table
            headers={["实验", "Agent", "成功配对", "候选准确率", "端到端 P95"]}
            rows={runs
              .filter((r) => r.params.agent)
              .map((r) => [
                <Next href={"overview?run=" + r.id}>{title(r)}</Next>,
                r.params.agent!.name,
                r.result!.arms[1].matched,
                val(r.result!.arms[1], "correct"),
                val(r.result!.arms[1], "ms", "p95"),
              ])}
          />
        </Panel>
      </>
    );
  if (!selected)
    return (
      <>
        <Title title="实例监控" />
        {tabs}
        <Panel title="该类型暂无实例">
          <Next href="registry">管理组件</Next>
        </Panel>
      </>
    );
  const related = runs
    .filter((r) => (scope === "agent") === !!r.params.agent)
    .flatMap((r) =>
      r.params.arms.flatMap((arm, i) =>
        (arm.target === name ||
          r.params.additional?.some((x) => x.target === name)) &&
        (!r.params.agent || i === 1 || r.params.baseline_agent)
          ? [{ r, i, s: r.result!.arms[i] }]
          : [],
      ),
    );
  const attempts = related.reduce((a, x) => a + x.s.attempts, 0),
    successes = related.reduce((a, x) => a + x.s.successes, 0);
  const probe = db.probes.find((p) => p.target === name);
  return (
    <>
      <Title
        title="实例监控"
        desc="仅统计关联实验的端到端结果。下方成功率包含检索和问答环节，不能直接作为单个服务的可用率。"
      >
        <Next href="registry">管理组件 </Next>
      </Title>
      {tabs}
      <div className="filters">
        <Select
          label="选择实例"
          options={instances.map((t) => t.name)}
          value={name}
          onChange={set}
        />
        {
          <Select
            label="评测来源"
            value={scope}
            onChange={scopeSet}
            options={[
              ["retrieval", "独立检索"],
              ["agent", "Agent 问答"],
            ]}
          />
        }
        <Status t={selected} />
        <button
          disabled={selected.pending || busy}
          onClick={() =>
            run(() => api("connection-checks", { target: name }), "检测成功")
          }
        >
          检测连接
        </button>
      </div>
      <Cards
        items={[
          ["关联评测样本", attempts],
          [
            "端到端成功率",
            attempts ? ((100 * successes) / attempts).toFixed(2) + "%" : "—",
          ],
          ["最近探测耗时", probe ? probe.elapsed_ms.toFixed(2) + " ms" : "—"],
        ]}
      />
      <Panel title="关联实验">
        <Table
          headers={["实验", "组别", "完成时间", "请求数", "失败", "端到端 P95"]}
          rows={related.map(({ r, i, s }) => [
            <a href={"#overview?run=" + r.id}>{title(r)}</a>,
            i ? "B" : "A",
            date(r.updated),
            s.attempts,
            s.attempts - s.successes,
            s.ms?.p95.toFixed(3),
          ])}
        />
      </Panel>
    </>
  );
}

export function Adapters() {
  return (
    <>
      <Title
        title="适配器管理"
        desc="查看已实现的读写协议。在组件接入中创建连接。"
      >
        <Next href="registry">组件接入</Next>
      </Title>
      <Panel>
        {" "}
        <Table
          headers={["适配器", "写入", "读取"]}
          rows={Object.entries(kinds).map(([k, l]) => [
            l,
            k === "goweb"
              ? "仓库文件上传与同步跟踪"
              : k.includes("http")
                ? "POST /write"
                : "已核验的文字内容",
            k === "goweb"
              ? "知识库检索"
              : k.includes("http")
                ? "POST /search"
                : "本地词项检索",
          ])}
        />
      </Panel>
    </>
  );
}
export function Extensions() {
  const { db, page } = useLab(),
    { busy, run } = useAction();
  const skill = page === "skills",
    kind = skill ? "skill" : "mcp";
  return (
    <>
      <Title
        title={skill ? "Skills" : "MCP 工具"}
        desc={
          skill
            ? "登记可复用的工作指令。绑定到 Agent 后随版本一起冻结。"
            : "登记工具服务目录。当前仅保存端点，不发送请求或执行工具。"
        }
      />
      <Panel title={skill ? "新增技能指令" : "登记 MCP 端点"}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const data = Object.fromEntries(new FormData(form));
            run(async () => {
              await api("extensions", { kind, ...data });
              form.reset();
            }, "已登记");
          }}
        >
          <label>
            名称
            <input name="name" maxLength={40} required />
          </label>
          {skill ? (
            <label>
              技能指令
              <textarea name="content" rows={4} required maxLength={600} />
            </label>
          ) : (
            <label>
              服务地址（不含凭据）
              <input
                type="url"
                name="content"
                placeholder="https://example.org/mcp"
                required
              />
            </label>
          )}
          <button className="primary" disabled={busy}>
            保存
          </button>
        </form>
      </Panel>
      <Panel title={skill ? "可用技能" : "已登记工具"}>
        <Table
          headers={["名称", skill ? "指令" : "端点"]}
          rows={db.extensions
            .filter((x) => x.kind === kind)
            .map((x) => [x.name, <div className="long">{x.content}</div>])}
        />
      </Panel>
    </>
  );
}
