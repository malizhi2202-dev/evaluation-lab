import { preview } from "./api";
import {
  Advanced,
  Estimate,
  Matrix,
  Batch,
  initial as newOptions,
} from "./Advanced";
import {
  PolicyFields,
  Criteria,
  defaults,
  useDraft,
  type Policy,
} from "./Policy";
import { useEffect, useState } from "react";
import {
  afterWrite,
  api,
  date,
  download,
  fetchPages,
  go,
  num,
  useAction,
  useLab,
  useData,
  type Page,
  type Pair,
  type Plan,
  type Task,
} from "./api";
import {
  Cards,
  Dialog,
  Panel,
  Select,
  Table,
  Tabs,
  TaskTable,
  Title,
  Next,
  stateLabels,
} from "./ui";
import { delta, display, labels, names, quality, val } from "./metrics";
import { available, useInventory, memory } from "./Connections";
import { ProbeResult } from "./Analytics";
export function Home() {
  const { runs, db, version, runKind } = useLab();
  const [id, set] = useState(runs[0]?.id);
  const t = runs.find((t) => t.id === id) || runs[0];
  const sample = useData<Page<Pair>>("runs/" + t?.id + "/diff?limit=1", !!t)
    .data?.items[0];
  const scores = t?.result?.arms;
  return (
    <>
      <div className="intro">
        <h1>对比资料检索和 Agent 回答效果</h1>
        <p>
          准备题集，检验知识库和记忆库的召回效果，再用 Agent 对比准确率、耗时和
          Token 用量。
        </p>
      </div>
      <div className="steps">
        {[
          ["corpus", "准备数据", "生成标准记录、文档和问答"],
          ["agents", "我的 Agent", "配置工作指令、资源并启用模型"],
          ["experiment", "评测 Agent", "选择对照组，比较接入前后的表现"],
        ].map(([href, title, desc], i) => (
          <a href={"#" + href} key={href}>
            <b>
              {i + 1}　{title}
            </b>
            <p>{desc} →</p>
          </a>
        ))}
      </div>
      <div className="row">
        只关心能不能找到正确资料？ <Next href="knowledge">测知识库</Next>
        <Next href="memory">测记忆库</Next>
      </div>
      <div className="space" />
      {t && scores ? (
        <Panel>
          <div className="row between">
            <div className="row pills">
              {runs.slice(0, 4).map((r) => (
                <button
                  key={r.id}
                  aria-pressed={t.id === r.id}
                  onClick={() => set(r.id)}
                >
                  #{r.id} ·{" "}
                  {r.params.agent
                    ? "Agent"
                    : version(r.version)?.domain +
                      (runKind(r) === "memory" ? "记忆检索" : "知识检索")}
                </button>
              ))}
            </div>
            <small>最近完成 · {date(t.updated)}</small>
          </div>
          <h2>
            {t.params.name || version(t.version)?.name} ·{" "}
            {t.params.agent
              ? "接入资源后回答更准确吗？"
              : "哪组检索能找到更多依据？"}
          </h2>
          <p>
            对照题集 Q{t.params.suite}，共 {t.params.count} 道题，
            {scores[0].matched} 对成功配对。
            {t.params.agent
              ? "按标准答案精确匹配。"
              : "每道题以来源文档为相关项。"}
          </p>
          <div className="duel">
            {scores.map((s, i) => (
              <div key={i}>
                <b>
                  <span className={"tag " + (i ? "B" : "A")}>
                    {i ? "B" : "A"}
                  </span>
                  {names(t)[i]}
                </b>
                <div className={"bar " + (i ? "B" : "A")}>
                  <div
                    style={{ width: 100 * (s[quality(t)]?.mean || 0) + "%" }}
                  />
                </div>
                <div className="numbers">
                  {[
                    quality(t),
                    t.params.agent ? "tokens" : "precision",
                    "ms",
                  ].map((k) => (
                    <div key={k}>
                      <small>{labels[k]}</small>
                      <strong>{val(s, k)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="note">
            B 相比 A，{labels[quality(t)]}变化{" "}
            {delta(scores[0], scores[1], quality(t)).label}，平均耗时变化{" "}
            {delta(scores[0], scores[1], "ms").label}。
            {scores[0].matched ? "" : "请在链路追踪中查看失败原因。"}
          </div>
          <div className="row between">
            <h3>同一道题的两组结果</h3>
            <Next href={"results?view=trace&run=" + t.id}>查看调用过程</Next>
          </div>
          {sample && (
            <div className="shade">
              <b>{sample.arms[0].prompt}</b>
              <div className="columns">
                {sample.arms.map((a, i) => (
                  <div key={i}>
                    <h3>
                      {i ? "B 候选组" : "A 基线组"}　
                      <span className={a[quality(t)] ? "good" : "bad"}>
                        {a.error
                          ? "失败"
                          : a[quality(t)]
                            ? "✓ " + (t.params.agent ? "答对" : "命中")
                            : t.params.agent
                              ? "答错"
                              : "未命中"}
                      </span>
                    </h3>
                    {a.error ||
                      a.answer ||
                      "检索排名 " +
                        (a.rank ?? "—") +
                        "　·　" +
                        display(Number(a.ms), "ms")}
                  </div>
                ))}
              </div>
              <br />
              <small>
                标准答案　{sample.arms[0].gold}　·　记录 #{sample.seq}
              </small>
            </div>
          )}
          <div className="row between">
            <Next href="jobs">全部实验</Next>
            <a className="btn primary" href={"#overview?run=" + t.id}>
              看完整对比报告 →
            </a>
          </div>
        </Panel>
      ) : (
        <Panel title="先准备一组可比较的资料">
          <p>
            从标准记录生成文档与题集，核对依据后发布到库。这里将展示实际完成的评测结果。
          </p>
          <Next href="corpus?view=generate">生成数据集</Next>
        </Panel>
      )}
      <Panel title="工作区数据" action={<Next href="corpus">数据集中心</Next>}>
        <Cards
          items={[
            ["记录版本", db.versions.length],
            [
              "文档快照",
              db.tasks.filter((t) => t.kind === "render" && t.state === "ready")
                .length,
            ],
            ["题集版本", db.suites.length],
            ["评测实验", runs.length],
          ]}
          strip
        />
      </Panel>
    </>
  );
}
type Params = {
  policy?: Policy;
  name: string;
  baseline: number;
  candidate: number;
  k_a: number;
  k_b: number;
  agent?: number;
  baseline_agent?: number;
  additional?: number[];
  limit: number;
  repeat: number;
};
type Targets = Pick<
  Params,
  "name" | "baseline" | "candidate" | "agent" | "baseline_agent" | "additional"
>;
function Setup({ targets, prior }: { targets: Targets; prior?: Plan }) {
  const { db, publications, isMemory } = useLab();
  const first = publications.find((p) => p.id === targets.baseline);
  const suite = db.bindings.find((b) => b.id === first?.params.binding)?.suite;
  const agent = !!targets.agent;
  const mem = !!first && isMemory(first);
  const [ka, setKa] = useDraft("ka", prior?.arms[0].k || 3);
  const [kb, setKb] = useDraft("kb", prior?.arms[1].k || 3);
  const [limit, setL] = useDraft("limit", prior?.limit || prior?.count || 100);
  const [repeat, setR] = useDraft("repeat", prior?.repeat || 1);
  const [policy, change] = useDraft(
    "policy-" + suite + "-" + mem,
    (prior?.suite === suite && prior?.policy) || defaults(agent),
  );
  const options = (nums: number[], n: number) =>
    [...new Set([...nums, n])].sort((a, b) => a - b);
  const disabled = agent && !targets.baseline_agent;
  const local =
    !targets.additional?.length &&
    [targets.baseline, targets.candidate].every((id) =>
      db.targets.some(
        (t) =>
          !t.remote &&
          t.name === publications.find((p) => p.id === id)?.params.target,
      ),
    );
  const stored = policy.advanced || newOptions();
  const scenario = mem && local ? stored.scenario : "";
  const advanced = {
    ...stored,
    scenario,
    strategies: stored.strategies.map((x, i) => ({
      chunk: !mem && local && (!disabled || i) ? x.chunk : 0,
      rerank: (!disabled || !!i) && x.rerank,
      latest: !!scenario && x.latest,
    })),
  };
  const submitPolicy = {
    ...policy,
    advanced,
    subject: mem ? policy.subject : "",
    metric:
      scenario && !agent
        ? "memory_pass"
        : policy.metric === "memory_pass"
          ? "recall"
          : policy.metric === "judged" && !advanced.judge
            ? "correct"
            : policy.metric,
  };

  return (
    <div className="setup">
      <div className="row between">
        <small>同一题集按题号配对</small>
        <Next href="automation?matrix=1">多方案对比</Next>
      </div>
      <h3>执行设置</h3>
      <div className="row">
        <small>快速设置</small>
        {(
          [
            [10, 1, "10 题快测"],
            [100, 3, "100 题稳定性测试"],
            [80000, 1, "全量回归"],
          ] as const
        ).map(([n, r, label]) => (
          <button
            key={n}
            aria-pressed={limit === n && repeat === r}
            onClick={() => {
              setL(n);
              setR(r);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="space" />
      <div className="grid">
        <Select
          label="题量上限"
          options={options([10, 50, 100, 1000, 8000, 80000], limit).map((n) => [
            n,
            n === 80000 ? "全部题目" : n.toLocaleString() + " 题",
          ])}
          value={limit}
          onChange={(x) => setL(+x)}
        />
        <Select
          label="重复次数"
          options={options([1, 2, 3, 5, 10], repeat)}
          value={repeat}
          onChange={(x) => setR(+x)}
        />
        {disabled ? (
          <label>
            基线组 A<input readOnly value="关闭检索" />
          </label>
        ) : (
          <Select
            label="A · Top K"
            options={options([1, 3, 5, 10, 20, 50], ka)}
            value={ka}
            onChange={(x) => setKa(+x)}
          />
        )}
        <Select
          label="B · Top K"
          options={options([1, 3, 5, 10, 20, 50], kb)}
          value={kb}
          onChange={(x) => setKb(+x)}
        />
      </div>
      <Advanced
        config={advanced}
        change={(next) =>
          change({
            ...policy,
            advanced: next,
            metric:
              next.scenario && !agent
                ? "memory_pass"
                : policy.metric === "memory_pass"
                  ? "recall"
                  : !next.judge && policy.metric === "judged"
                    ? "correct"
                    : policy.metric,
          })
        }
        agent={agent}
        disabled={disabled}
        memory={mem}
        local={local}
      />
      <PolicyFields
        policy={submitPolicy}
        set={change}
        memory={mem}
        suite={suite}
        agent={agent}
      />
      <div className="actions">
        <span>
          {disabled
            ? "对比同一 Agent 关闭与开启检索"
            : targets.baseline === targets.candidate && ka === kb && !agent
              ? "两组相同，适合重复性测试"
              : "A / B 使用同一题集"}{" "}
          · 最多{" "}
          {(
            Math.min(limit, db.suites.find((s) => s.id === suite)?.n || limit) *
            repeat *
            2
          ).toLocaleString()}{" "}
          次评测（A、B 合计）
        </span>
        <Launch
          params={{
            ...targets,
            k_a: ka,
            k_b: kb,
            limit,
            repeat,
            policy: submitPolicy,
          }}
        />
      </div>
    </div>
  );
}
function Launch({ params }: { params: Params }) {
  const [result, set] = useState<{ plan: Plan; hash: string }>();
  const { busy, run } = useAction();
  return (
    <>
      <button
        className="primary"
        disabled={
          busy ||
          !params.name.trim() ||
          !params.baseline ||
          !params.candidate ||
          (params.additional?.length || 0) > 7
        }
        onClick={() => run(async () => set(await api("plans", params)))}
      >
        核对评测计划 →
      </button>
      {result && (
        <Dialog title="确认评测计划" close={() => set(undefined)}>
          <Cards
            items={[
              ["题集总题数", result.plan.all],
              ["筛选后共同可答", result.plan.eligible],
              ["本次题数", result.plan.count],
              ["两组评测次数", result.plan.calls],
            ]}
          />
          <p>
            固定题集 Q{result.plan.suite}，同一批样本执行 {result.plan.repeat}{" "}
            轮。
            {result.plan.agent
              ? "将通过本机运行时调用模型，可能产生费用。"
              : "仅检索证据，不调用大模型。"}
          </p>
          <Criteria plan={result.plan} />
          <Estimate p={result.plan} />
          {result.plan.agent && (
            <p>
              基线 ·{" "}
              {result.plan.baseline_agent?.name || result.plan.agent.name}　候选
              · {result.plan.agent.name}　
              {result.plan.policy?.scoring === "normalized"
                ? "忽略大小写并合并空白"
                : "精确匹配"}
            </p>
          )}
          <p>
            A ·{" "}
            {result.plan.agent && !result.plan.baseline_agent
              ? "关闭检索"
              : result.plan.arms[0].target + " / Top " + result.plan.arms[0].k}
            　B · {result.plan.arms[1].target} / Top {result.plan.arms[1].k}
          </p>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api("plans/" + result.hash + "/bookmark", {}, "PUT");
                set(undefined);
              }, "方案已保存，可继续调整参数")
            }
          >
            保存并继续配置
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api("plans/" + result.hash + "/bookmark", {}, "PUT");
                await afterWrite("automation?hash=" + result.hash);
              })
            }
          >
            保存并设置调度
          </button>
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              run(async () => {
                const r = await api<{ task_ids: number[] }>("runs", {
                  hash: result.hash,
                });
                await afterWrite("tasks?kind=run&task=" + r.task_ids[0]);
              })
            }
          >
            启动评测
          </button>
        </Dialog>
      )}
    </>
  );
}
export function Probe() {
  const { page, q, db, pubName, publications, runs, runKind, isMemory } =
    useLab();
  const isMem = page === "memory",
    kind = isMem ? "记忆库" : "知识库";
  const options = publications.filter((p) => isMem === isMemory(p));
  const [a, setA] = useDraft("a", Number(q.get("a")) || options[0]?.id);
  const first = options.find((t) => t.id === a) || options[0];
  const scope = (t?: Task) =>
    db.bindings.find((b) => b.id === t?.params.binding)?.suite;
  const same = options.filter((t) => scope(t) === scope(first));
  const [b, setB] = useDraft("b", Number(q.get("b")) || 0);
  const second = same.find((t) => t.id === b) || same[1] || same[0];
  const [name, rename] = useDraft("name", kind + "检索对比");
  const [view, setView] = useDraft("view", q.get("view") || "dual");
  const history = runs.filter((t) => runKind(t) === page);
  const [chosen, pick] = useDraft("chosen", 0);
  const current = history.find((t) => t.id === chosen) || history[0];
  return (
    <>
      <Title
        title={kind + "测试与对比"}
        desc={
          isMem
            ? "按用户检索历史记录，比较不同版本的记忆召回、排序和响应时间。"
            : "在同一题集上比较两种检索配置的召回率、精确率和响应时间。"
        }
      >
        <Next href="gateway">统一读写</Next>
      </Title>
      <Panel>
        <div className="row">
          <Tabs
            pills
            items={{
              single: "单次检索",
              dual: "批量对比",
              history: "历史报告",
            }}
            value={view}
            change={setView}
          />
          <Next href="corpus?view=formats">选择关联题集</Next>
          <Next href="health">实例监控</Next>
        </div>
        {view === "history" ? (
          <Table
            headers={["实验", "题集", "题数", "操作"]}
            rows={history.map((t) => [
              t.params.name || "#" + t.id,
              "Q" + t.params.suite,
              t.params.count,
              <button className="link" onClick={() => pick(t.id)}>
                查看本次结果
              </button>,
            ])}
          />
        ) : !first ? (
          <Next href="gateway">先向{kind}发布资料</Next>
        ) : view === "single" ? (
          <Single items={options} initial={first.id} />
        ) : (
          <>
            <div className="grid">
              <Select
                label="原方案"
                options={options.map((t) => [t.id, pubName(t)])}
                value={first.id}
                onChange={(s) => setA(+s)}
              />
              <Select
                label="新方案 · 同一题集"
                options={same.map((t) => [t.id, pubName(t)])}
                value={second.id}
                onChange={(s) => setB(+s)}
              />
              <label>
                实验名称
                <input
                  value={name}
                  maxLength={80}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
            </div>
            <Setup
              targets={{ name, baseline: first.id, candidate: second.id }}
            />
          </>
        )}
      </Panel>
      {current && view === "history" && (
        <ProbeResult key={current.id} run={current} />
      )}
    </>
  );
}
function Single({ items, initial }: { items: Task[]; initial: number }) {
  const { pubName, page } = useLab();
  const [pub, select] = useState(initial);
  const { busy, run } = useAction();
  const [result, set] = useState<{
    hits: { seq: number; content: string; score: number }[];
    ms: number;
  }>();
  const example = items.find((t) => t.id === pub)?.version;
  const query = example === 1 ? "住宿服务" : "生效日期";
  const user = page === "memory" ? "user-1" : "";
  useEffect(() => {
    if (!preview) return;
    let current = true;
    api<NonNullable<typeof result>>("searches", {
      publication: pub,
      query,
      subject: user,
      top_k: 3,
    })
      .then((x) => {
        if (current) set(x);
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [pub, query, user]);
  return (
    <>
      <form
        key={pub}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          set(undefined);
          run(async () =>
            set(
              await api("searches", {
                publication: pub,
                query: f.get("q"),
                subject: f.get("user") || "",
                top_k: Number(f.get("k")),
              }),
            ),
          );
        }}
      >
        <div className="grid">
          <Select
            label="目标实例"
            value={pub}
            options={items.map((t) => [t.id, pubName(t)])}
            onChange={(v) => {
              select(+v);
              set(undefined);
            }}
          />
          <label>
            检索内容
            <input name="q" defaultValue={preview ? query : ""} required />
          </label>
          <label>
            用户 ID（记忆库必填）
            <input
              name="user"
              defaultValue={preview ? user : ""}
              required={page === "memory"}
            />
          </label>
          <label>
            Top K
            <input
              name="k"
              type="number"
              defaultValue={3}
              min={1}
              max={50}
              required
            />
          </label>
          <button className="primary" disabled={busy}>
            运行单次检索
          </button>
        </div>
      </form>
      {result && (
        <>
          <p>
            {result.hits.length} 条命中 · {display(result.ms, "ms")}
          </p>
          {result.hits.map((h, i) => (
            <details key={i} open={i === 0}>
              <summary>
                #{i + 1} · 记录 {h.seq} · 分数 {h.score ?? "—"}
              </summary>
              <pre>{h.content}</pre>
            </details>
          ))}
        </>
      )}
    </>
  );
}
export function Experiment() {
  const { db, q, resources, publications, pubName } = useLab();
  const inventory = useInventory();
  const candidates = db.agents.filter((a) =>
    available(a.config, inventory.data?.items),
  );
  const [selected, set] = useDraft("selected", Number(q.get("agent")));
  const id = selected || candidates[0]?.id;
  const [base, setBase] = useDraft("base", 0),
    [pid, pick] = useDraft("pid", 0),
    [extra, choose] = useDraft<number[]>("extra", []);
  const [name, rename] = useDraft("name", "接入资源前后对比");
  const agent = candidates.find((a) => a.id === id);
  const baseline = candidates.find((a) => a.id === base);
  const allowed = (a: typeof agent, p: Task) =>
    !a ||
    (a.config.publication
      ? a.config.publication === p.id
      : resources(a.config).includes(p.params.target));
  const options = publications.filter(
    (p) => allowed(agent, p) && allowed(baseline, p),
  );
  const pub = options.find((x) => x.id === pid) || options[0];
  const other = options.filter(
    (t, i) =>
      t.params.snapshot === pub?.params.snapshot &&
      t.params.target !== pub.params.target &&
      options.findIndex(
        (p) =>
          p.params.snapshot === t.params.snapshot &&
          p.params.target === t.params.target,
      ) === i,
  );
  const agents = candidates.map(
    (a) => [a.id, a.config.name + " · V" + a.id] as [number, string],
  );
  return (
    <>
      <Title
        title="Agent 评测"
        desc="比较同一 Agent 启用资料前后的表现，或让两个 Agent 使用相同证据回答同一组问题。"
      >
        <Next href="agents">我的 Agent</Next>
      </Title>
      {!agent ? (
        <Panel
          title={
            inventory.isFetching
              ? "正在检查运行时…"
              : db.agents.length
                ? "所选 Agent 当前不可评测，请检查运行时或重新保存版本"
                : "暂无可评测的 Agent"
          }
        >
          <p>
            在「我的 Agent」中配置运行时和资料库，保存版本后即可在这里选择。
          </p>
        </Panel>
      ) : (
        <Panel title="实验条件">
          <div className="grid">
            <label>
              实验名称
              <input
                value={name}
                onChange={(e) => rename(e.target.value)}
                maxLength={80}
              />
            </label>
            <Select
              label="候选 Agent"
              value={id}
              onChange={(v) => {
                set(+v);
                setBase(0);
                choose([]);
              }}
              options={agents}
            />
            <Select
              label="基线 Agent"
              value={base}
              onChange={(v) => {
                setBase(+v);
                choose([]);
              }}
              options={[
                [0, "同一 Agent · 关闭检索"],
                ...agents.filter(([k]) => k !== id),
              ]}
            />
          </div>
          <p>
            {agent.config.name} · {agent.config.runtime} /{" "}
            {agent.config.model || "运行时默认"}　{agent.config.instructions}
          </p>
          {pub ? (
            <>
              <Select
                label="发布版本与题集"
                value={pub.id}
                onChange={(v) => {
                  pick(+v);
                  choose([]);
                }}
                options={options.map((p) => [p.id, pubName(p)])}
              />
              {other.length > 0 && (
                <>
                  <h3>联合检索 · 同一文档快照</h3>
                  <div className="row">
                    {other.map((t) => (
                      <label key={t.id}>
                        <input
                          type="checkbox"
                          checked={extra.includes(t.id)}
                          onChange={(e) =>
                            choose(
                              e.target.checked
                                ? [...extra, t.id]
                                : extra.filter((i) => i !== t.id),
                            )
                          }
                        />
                        {pubName(t)}
                      </label>
                    ))}
                  </div>
                  <p>
                    各库分别检索，按倒数排名融合并去重。最多选择 7 个附加库。
                  </p>
                </>
              )}
              <Setup
                targets={{
                  name,
                  agent: id,
                  baseline_agent: base || undefined,
                  baseline: pub.id,
                  candidate: pub.id,
                  additional: extra,
                }}
              />
            </>
          ) : (
            <p>
              缺少可供当前方案使用的已发布资料。请检查绑定库和发布记录。{" "}
              <Next href="gateway">发布资料</Next>
            </p>
          )}
        </Panel>
      )}
    </>
  );
}
export function Plans() {
  const { q, db, publications, pubName, runs } = useLab();
  const prior = q.has("template")
    ? db.plans.find((p) => p.hash === q.get("template"))
    : runs.find((t) => t.id === Number(q.get("copy")));
  const saved = prior?.params.agent;
  const agent = db.agents.find(({ id, config: c }) =>
    prior?.params.agent_id
      ? id === prior.params.agent_id
      : saved
        ? c.name === saved.name &&
          c.instructions === saved.instructions &&
          c.runtime === saved.runtime &&
          c.publication === saved.publication &&
          c.model === saved.model
        : id === Number(q.get("agent")),
  );
  const [a, setA] = useDraft(
    "a",
    Number(q.get("pub")) ||
      agent?.config.publication ||
      prior?.params.arms[0].publication ||
      publications[0]?.id,
  );
  const suite = (id: number) =>
    db.bindings.find(
      (b) => b.id === publications.find((t) => t.id === id)?.params.binding,
    )?.suite;
  const first = publications.find((p) => p.id === a);
  const choices = publications.filter(
    (p) =>
      suite(p.id) === suite(a) &&
      p.params.target &&
      first &&
      memory(db.targets.find((t) => t.name === p.params.target)) ===
        memory(db.targets.find((t) => t.name === first.params.target)),
  );
  const baseline =
    prior?.params.baseline_agent_id || Number(q.get("base")) || undefined;
  const extra =
    prior?.params.additional?.map((t) => t.publication) ||
    q.get("extra")?.split(",").map(Number).filter(Boolean) ||
    [];

  const [b, setB] = useDraft("b", prior?.params.arms[1].publication || 0);
  const [name, setName] = useDraft(
    "name",
    q.get("name") || prior?.params.name || "重复回放",
  );
  if (
    ((q.has("copy") || q.has("template")) && !prior) ||
    ((saved || q.has("agent")) && !agent)
  )
    return (
      <Panel title="找不到原方案或对应的 Agent">
        <Next href="jobs">返回实验管理</Next>
      </Panel>
    );
  return (
    <>
      <Title
        title="实验方案"
        desc="锁定题集与资源版本，按题号配对，提交后由后台任务执行。"
      >
        <Next href="automation?matrix=1">多方案对比</Next>
      </Title>
      {db.plans.length > 0 && (
        <Panel title="复用已保存方案">
          <Select
            label="方案来源"
            value={q.get("template") || ""}
            options={[
              ["", q.has("copy") ? "历史实验副本" : "手动配置"],
              ...db.plans.map(
                (p) =>
                  [
                    p.hash,
                    (p.params.name || "未命名") +
                      " · Q" +
                      p.params.suite +
                      " · " +
                      p.params.count +
                      " 题 · " +
                      p.hash.slice(0, 6),
                  ] as [string, string],
              ),
            ]}
            onChange={(v) => go(v ? "plans?template=" + v : "plans")}
          />
        </Panel>
      )}
      {publications.length ? (
        <>
          <Panel
            title="评测方案"
            action={
              agent ? (
                <Next href={"experiment?agent=" + agent.id}>
                  调整 Agent 对照
                </Next>
              ) : undefined
            }
          >
            <div className="grid">
              <label>
                实验名称
                <input
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              {agent ? (
                <>
                  <label>
                    Agent
                    <input readOnly value={agent.config.name} />
                  </label>
                  <label>
                    启用模型
                    <input
                      readOnly
                      value={agent.config.model || "运行时默认"}
                    />
                  </label>
                  <label>
                    基线
                    <input
                      readOnly
                      value={
                        db.agents.find((x) => x.id === baseline)?.config.name ||
                        "关闭检索"
                      }
                    />
                  </label>
                  <label>
                    资料与题集
                    <input
                      readOnly
                      value={
                        first
                          ? [
                              pubName(first),
                              ...extra.map((id) => "P" + id),
                            ].join("、")
                          : "发布版本不存在"
                      }
                    />
                  </label>
                </>
              ) : (
                <>
                  <Select
                    label="基线版本"
                    value={a}
                    options={publications.map((t) => [t.id, pubName(t)])}
                    onChange={(v) => setA(+v)}
                  />
                  <Select
                    label="候选版本"
                    value={
                      choices.find((x) => x.id === b)?.id || choices[1]?.id || a
                    }
                    options={choices.map((t) => [t.id, pubName(t)])}
                    onChange={(v) => setB(+v)}
                  />
                </>
              )}
            </div>
          </Panel>
          <Panel title="样本与验收">
            <Setup
              prior={prior?.params}
              targets={{
                name,
                baseline: a,
                candidate: agent
                  ? a
                  : choices.find((x) => x.id === b)?.id || choices[1]?.id || a,
                agent: agent?.id,
                baseline_agent: baseline,
                additional: extra,
              }}
            />
          </Panel>
        </>
      ) : (
        <Next href="gateway">先发布资料</Next>
      )}
      <Next href="automation">已保存方案与调度</Next>
    </>
  );
}
export function Automation() {
  const { db, q } = useLab(),
    { run, busy } = useAction();
  const [hash, set] = useState(q.get("hash") || db.plans[0]?.hash);
  const [at, time] = useState("");
  const plan = db.plans.find((p) => p.hash === hash);
  return (
    <>
      <Title
        title="自动评测"
        desc="复用已冻结的方案，立即执行或指定一次启动时间。定时任务在服务运行时执行。"
      >
        <Next href="plans">新建实验方案</Next>
      </Title>
      <Matrix />
      {plan ? (
        <Panel title="调度已保存方案">
          <Select
            label="实验方案"
            value={hash}
            options={db.plans.map((p) => [
              p.hash,
              (p.params.name || "实验") +
                " · Q" +
                p.params.suite +
                " · " +
                p.hash.slice(0, 8),
            ])}
            onChange={set}
          />
          <p>
            {plan.params.count} 题 × {plan.params.repeat} 轮 ·{" "}
            {plan.params.calls} 次调用 ·{" "}
            {plan.params.agent ? "使用模型，可能产生费用" : "仅检索"}
          </p>
          <details>
            <summary>查看冻结配置</summary>
            <Criteria plan={plan.params} />
            <Estimate p={plan.params} />
            <pre>{JSON.stringify(plan.params, null, 2)}</pre>
          </details>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (confirm("确认执行该方案？"))
                run(async () => {
                  await api("runs", {
                    hash,
                    scheduled_at: at ? new Date(at).getTime() : undefined,
                  });
                  await afterWrite("tasks?kind=run");
                });
            }}
          >
            <label>
              本地启动时间（留空立即执行）
              <input
                type="datetime-local"
                value={at}
                onChange={(e) => time(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              {at ? "预约执行" : "立即执行"}
            </button>
          </form>
        </Panel>
      ) : (
        <Panel title="尚未保存方案">
          <Next href="plans">核对计划并保存</Next>
        </Panel>
      )}
      <Panel title="最近评测任务">
        <TaskTable
          rows={db.tasks.filter((t) => t.kind === "run").slice(0, 6)}
        />
      </Panel>
    </>
  );
}
export function Tasks() {
  const { db, q } = useLab();
  const kind = q.get("kind") || "all";
  return (
    <>
      <Title
        title="任务中心"
        desc="查看后台任务的进度、失败记录与重试状态。标准数据和问答同步生成，结果在数据集中心查看。"
      />
      <Tabs
        items={{
          all: "全部任务",
          render: "文档渲染",
          publish: "发布与索引",
          run: "评测任务",
        }}
        value={kind}
        change={(v) => go("tasks?kind=" + v)}
      />
      {q.has("batch") && (
        <Batch
          rows={db.tasks.filter((t) => t.params.batch === q.get("batch"))}
        />
      )}
      <Panel title="渲染、发布与评测">
        <TaskTable
          rows={db.tasks.filter(
            (t) =>
              (!q.has("batch") || t.params.batch === q.get("batch")) &&
              (kind === "all" || kind === t.kind),
          )}
        />
      </Panel>
    </>
  );
}
export function Jobs() {
  const { runs, title, version, runKind } = useLab();
  const [type, select] = useState("all");
  return (
    <>
      <Title title="实验管理">
        <Next href="tasks">任务中心</Next>
      </Title>
      <Tabs
        items={{
          all: "全部实验",
          agent: "Agent",
          knowledge: "知识库",
          memory: "记忆库",
        }}
        value={type}
        change={select}
      />
      <Panel
        title={
          "已完成实验 · " +
          runs.filter((r) => type === "all" || runKind(r) === type).length
        }
      >
        <Table
          headers={[
            "实验名称",
            "完成时间",
            "来源",
            "数据集",
            "题集",
            "配对任务",
            "操作",
          ]}
          rows={runs
            .filter((r) => type === "all" || runKind(r) === type)
            .map((r) => [
              title(r),
              date(r.updated),
              r.params.agent
                ? "Agent"
                : runKind(r) === "memory"
                  ? "记忆库"
                  : "知识库",
              version(r.version)?.name,
              "Q" + r.params.suite,
              r.result?.arms[0].matched,
              <div className="row">
                <a href={"#overview?run=" + r.id}>收益分析</a>
                <a href={"#results?run=" + r.id}>追踪</a>
                <a href={"#plans?copy=" + r.id}>复制方案</a>
              </div>,
            ])}
          empty={<Next href="knowledge">开始检索对比</Next>}
        />
      </Panel>
    </>
  );
}
