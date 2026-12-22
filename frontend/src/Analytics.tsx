import { preview, fileUrl } from "./api";
import { Statistics } from "./Advanced";
import { Verdict } from "./Policy";
import { lazy, Suspense, useState } from "react";

import { Download } from "lucide-react";
import {
  date,
  download,
  fetchPages,
  go,
  useAction,
  useLab,
  useData,
  type Page,
  type Pair,
  type Task,
  type Scores,
} from "./api";
import {
  Panel,
  Table,
  Title,
  Tabs,
  Pager,
  Dialog,
  Select,
  Next,
  Cards,
} from "./ui";
import {
  changed,
  delta,
  display,
  labels,
  lower,
  names,
  percent,
  quality,
  round,
  unit,
  val,
} from "./metrics";
const Graph = lazy(() => import("./Chart"));
function Chart(props: React.ComponentProps<typeof Graph>) {
  return (
    <Suspense fallback={<div className="chart">正在加载图表…</div>}>
      <Graph {...props} />
    </Suspense>
  );
}
function useSelected() {
  const { runs, q } = useLab();
  return q.has("run")
    ? runs.find((t) => t.id === Number(q.get("run")))
    : runs[0];
}
function Missing() {
  const { page, q } = useLab();
  return (
    <>
      <Title
        title={
          page === "datasets"
            ? "数据集对比"
            : page === "results"
              ? "链路追踪"
              : "收益分析"
        }
      />
      {q.has("run") ? (
        <Panel title="指定实验不存在或尚未完成">
          <Next href="jobs">查看实验管理</Next>
        </Panel>
      ) : (
        <Empty />
      )}
    </>
  );
}
function Empty() {
  return (
    <Panel title="尚无已完成实验">
      <p>发布资料后执行检索对比，或创建 Agent 评测资源带来的变化。</p>
      <div className="row">
        <Next href="knowledge">测知识库</Next>
        <Next href="experiment">评测 Agent</Next>
      </div>
    </Panel>
  );
}
function Picker({ t }: { t: Task }) {
  const { runs, title, page, q } = useLab();
  return (
    <div className="filters">
      <Select
        label="实验"
        value={t.id}
        options={runs.map((r) => [r.id, title(r)])}
        onChange={(v) =>
          go(page + "?run=" + v + "&view=" + (q.get("view") || ""))
        }
      />
      <div className="row">
        {[
          ["overview", "收益分析"],
          ["results", "链路追踪"],
          ["datasets", "数据集对比"],
        ]
          .filter(([key]) => key !== page)
          .map(([key, label]) => (
            <a key={key} href={"#" + key + "?run=" + t.id}>
              {label} →
            </a>
          ))}
        <a href={"#plans?copy=" + t.id}>复用本次配置 →</a>
      </div>
      {names(t).map((n, i) => (
        <label key={i}>
          {i ? "候选" : "基线"}
          <input readOnly value={(i ? "B" : "A") + " · " + n} title={n} />
        </label>
      ))}
      <label>
        样本
        <input
          readOnly
          value={"共同成功 " + t.result!.arms[0].matched + " 对"}
        />
      </label>
    </div>
  );
}
function Export({ t }: { t: Task }) {
  const { busy, run } = useAction();
  return (
    <button
      disabled={busy}
      className="blue"
      onClick={() =>
        run(async () =>
          download("experiment-" + t.id, {
            run: t,
            rows: await fetchPages("runs/" + t.id + "/diff"),
          }),
        )
      }
    >
      <Download size={16} />
      导出报告
    </button>
  );
}
function Kpis({ t, probe = false }: { t: Task; probe?: boolean }) {
  const [a, b] = t.result!.arms;
  const metrics =
    t.params.policy?.metric === "memory_pass"
      ? ["memory_pass", "ms", "p95"]
      : t.params.agent
        ? ["correct", "ms", "tokens", "turns", "model_ms"]
        : ["recall", "precision", "ms", "p95", ...(probe ? [] : ["mrr"])];
  return (
    <Cards
      strip={!probe}
      items={metrics.map((k) => {
        if (k === "p95") {
          const d = (b.ms?.p95 ?? 0) - (a.ms?.p95 ?? 0);
          return [
            "查询 P95",
            val(b, "ms", "p95"),
            <span className={d > 0 ? "bad" : "good"}>
              原方案 {val(a, "ms", "p95")}
            </span>,
          ];
        }
        const diff = delta(a, b, k);
        return [
          labels[k],
          val(b, k),
          <>
            原方案 {val(a, k)}　<b className={diff.style}>{diff.label}</b>
          </>,
        ];
      })}
    />
  );
}
function DetailTable({ t, stage = false }: { t: Task; stage?: boolean }) {
  const [a, b] = t.result!.arms;
  const keys = Object.keys(labels).filter(
    (k) => (a[k] || b[k]) && (!stage || lower(k)),
  );
  return (
    <Table
      headers={[
        "指标",
        "A 均值",
        "B 均值",
        "变化",
        "A P50",
        "B P50",
        "A P95",
        "B P95",
        "累计节省",
      ]}
      rows={keys.map((k) => {
        const diff = delta(a, b, k);
        return [
          labels[k],
          val(a, k),
          val(b, k),
          <b className={diff.style}>{diff.label}</b>,
          val(a, k, "p50"),
          val(b, k, "p50"),
          val(a, k, "p95"),
          val(b, k, "p95"),
          lower(k) && a[k] && b[k] && a[k].count === b[k].count
            ? display(a[k].sum - b[k].sum, k)
            : "—",
        ];
      })}
    />
  );
}
function TraceDetail({ t, p, close }: { t: Task; p: Pair; close: () => void }) {
  return (
    <Dialog title={p.arms[0].qid + "　·　第 " + p.rep + " 轮"} close={close}>
      <h3>{p.arms[0].prompt}</h3>
      <p>标准答案　{p.arms[0].gold}</p>
      <div className="columns">
        {p.arms.map((x, i) => (
          <Panel key={i} title={(i ? "B　" : "A　") + names(t)[i]}>
            <p className={x.error ? "bad" : ""}>
              {x.error || x.answer || "检索排名　" + (x.rank ?? "未命中")}
            </p>
            <Table
              headers={["环节 / 指标", "实测值"]}
              rows={Object.keys(labels)
                .filter((k) => x[k] != null)
                .map((k) => [labels[k], display(Number(x[k]), k)])}
            />
            {Array.isArray(x.trajectory) && (
              <details open>
                <summary>执行轨迹</summary>
                {x.trajectory.map((step, j) => (
                  <div key={j}>
                    <b>
                      {j + 1} · {step.step}
                    </b>
                    <pre>{JSON.stringify(step, null, 2)}</pre>
                  </div>
                ))}
              </details>
            )}
            <h3>返回证据</h3>
            <Table
              headers={["名次", "来源文档", "分数"]}
              rows={(x.hits || []).map((h, j) => [
                j + 1,
                preview ? (
                  <details>
                    <summary>
                      记录 #{h.seq} {h.chunk_id}
                    </summary>
                    <pre>{h.content}</pre>
                  </details>
                ) : (
                  <a
                    target="_blank"
                    rel="noreferrer"
                    href={fileUrl(t.params.arms[i].snapshot, h.seq)}
                  >
                    记录 #{h.seq} {h.chunk_id} ↗
                  </a>
                ),
                h.score?.toFixed?.(4),
              ])}
            />
          </Panel>
        ))}
      </div>
    </Dialog>
  );
}
function Samples({
  t,
  stage = false,
  details = true,
  initial = "全部",
}: {
  t: Task;
  stage?: boolean;
  details?: boolean;
  initial?: string;
}) {
  const [metric, set] = useState(stage ? "search_ms" : quality(t)),
    [offset, move] = useState(0),
    [filter, choose] = useState(initial),
    [pick, show] = useState<Pair>(),
    [axis, setAxis] = useState("按题目顺序");
  const { runs, runKind } = useLab();
  const change = filter === "全部" ? "" : filter;
  const { data, error } = useData<Page<Pair>>(
    `runs/${t.id}/diff?offset=${offset}&limit=30&change=${encodeURIComponent(change)}`,
  );
  if (error) return <p className="bad">{error.message}</p>;
  if (!data) return <p>正在载入逐题结果…</p>;
  const keys = Object.entries(labels).filter(
    ([k]) => t.result!.arms.some((s) => s[k]) && (!stage || lower(k)),
  );
  const k = keys.some(([a]) => a === metric) ? metric : keys[0]?.[0] || "ms";
  const samples = data.items;
  const history = runs
    .filter(
      (r) =>
        r.params.suite === t.params.suite &&
        runKind(r) === runKind(t) &&
        !!r.params.baseline_agent === !!t.params.baseline_agent,
    )
    .reverse();
  const asNumber = (v: unknown) =>
    typeof v === "number" ? round(v * (percent(k) ? 100 : 1), k) : null;
  const byRun = axis === "按实验顺序";
  const chartRows = byRun
    ? history.map((r) => "#" + r.id)
    : samples.map((_, i) => String(offset + i + 1));
  return (
    <>
      <div className="row between">
        <h3>{stage ? "环节趋势" : "指标趋势"}</h3>
        <div className="filters compact">
          <Select
            label="横轴"
            options={["按题目顺序", "按实验顺序"]}
            value={axis}
            onChange={setAxis}
          />
          <Select label="指标" options={keys} value={k} onChange={set} />
          <Select
            label="质量变化"
            options={["全部", "改善", "退化", "持平", "缺失"]}
            value={filter}
            onChange={(v) => {
              choose(v);
              move(0);
            }}
          />
        </div>
      </div>
      {chartRows.length ? (
        <Chart
          labels={chartRows}
          series={[0, 1].map((i) =>
            byRun
              ? history.map((r) => asNumber(r.result!.arms[i][k]?.mean))
              : samples.map((p) => asNumber(p.arms[i][k])),
          )}
          suffix={unit(k)}
          onPick={(i) =>
            byRun ? go("overview?run=" + history[i].id) : show(samples[i])
          }
        />
      ) : (
        <p>当前筛选没有样本。</p>
      )}
      <small>
        {byRun
          ? "同题集历史实验均值，点击数据点打开对应实验。"
          : "横轴为当前页样本序号，点击数据点查看逐题链路。"}{" "}
        缺失值保留为空。
      </small>
      {details && (
        <Table
          headers={[
            "题号 / 轮",
            "问题",
            "A · " + labels[k],
            "B · " + labels[k],
            "质量变化",
            "操作",
          ]}
          rows={samples.map((p) => [
            p.arms[0].qid + " · " + p.rep,
            <div className="long">{p.arms[0].prompt}</div>,
            ...p.arms.map((a) =>
              a.error ? "失败" : display(a[k] as number, k),
            ),
            changed(p, quality(t)),
            <button className="link" onClick={() => show(p)}>
              链路详情
            </button>,
          ])}
        />
      )}
      {(!byRun || details) && (
        <Pager offset={offset} next={data.next} set={move} />
      )}
      {pick && <TraceDetail t={t} p={pick} close={() => show(undefined)} />}
    </>
  );
}
function StageChart({ t }: { t: Task }) {
  const [unitType, choose] = useState("耗时");
  const keys = (
    unitType === "耗时"
      ? ["ms", "search_ms", "model_ms"]
      : ["input_tokens", "output_tokens", "tokens"]
  ).filter((k) => t.result!.arms.some((a) => a[k]));
  return (
    <Panel
      title="环节对比"
      action={
        t.params.agent && (
          <select
            aria-label="环节单位"
            className="small"
            value={unitType}
            onChange={(e) => choose(e.target.value)}
          >
            <option>耗时</option>
            <option>Token</option>
          </select>
        )
      }
    >
      {keys.length ? (
        <Chart
          axis="horizontal"
          suffix={unitType === "耗时" ? " ms" : ""}
          labels={keys.map((k) => labels[k])}
          series={t.result!.arms.map((a) =>
            keys.map((k) => (a[k] ? round(a[k].mean, k) : null)),
          )}
        />
      ) : (
        <p>运行时没有上报用量。</p>
      )}
    </Panel>
  );
}
function Distribution({ t }: { t: Task }) {
  const [k, set] = useState("ms");
  const quantiles = (["p50", "p95", "p99"] as const).filter((f) =>
    t.result!.arms.some((a) => a[k]?.[f] != null),
  );
  return (
    <Panel
      title="分布对比"
      action={
        <select
          className="small"
          aria-label="分布指标"
          value={k}
          onChange={(e) => set(e.target.value)}
        >
          {Object.keys(labels)
            .filter((x) => t.result!.arms.some((a) => a[x]))
            .map((x) => (
              <option key={x} value={x}>
                {labels[x]}
              </option>
            ))}
        </select>
      }
    >
      <Chart
        axis="bar"
        labels={quantiles.map((f) => f.toUpperCase())}
        series={t.result!.arms.map((a) =>
          quantiles.map((f) =>
            a[k]?.[f] != null
              ? round(a[k][f]! * (percent(k) ? 100 : 1), k)
              : null,
          ),
        )}
        suffix={unit(k)}
      />
    </Panel>
  );
}
export function Overview() {
  const t = useSelected(),
    { q } = useLab();
  const view = q.get("view") || "metrics";
  const set = (view: string) => go("overview?run=" + t?.id + "&view=" + view);
  if (!t) return <Missing />;
  const [a, b] = t.result!.arms;
  return (
    <>
      <Title title="收益分析">
        <Export t={t} />
      </Title>
      <Picker t={t} />
      <p>
        题集 Q{t.params.suite} 共 {t.params.all} 题，双方共同可答{" "}
        {t.params.eligible} 题。按成功配对计算，A / B 失败{" "}
        {a.attempts - a.successes} / {b.attempts - b.successes}{" "}
        次。未上报项显示为 —。
      </p>
      <Verdict task={t} />
      <Statistics task={t} />
      <Kpis t={t} />
      <div className="columns">
        <StageChart t={t} />
        <Distribution t={t} />
      </div>
      <Panel>
        <Tabs
          items={{
            metrics: "指标明细",
            stages: "环节拆解",
            samples: "样本差异",
            config: "方案配置",
          }}
          value={view}
          change={set}
        />
        {view === "config" ? (
          <pre>{JSON.stringify(t.params, null, 2)}</pre>
        ) : (
          <>
            <Samples
              key={view}
              t={t}
              stage={view === "stages"}
              details={view === "samples"}
            />
            {view !== "samples" && (
              <DetailTable t={t} stage={view === "stages"} />
            )}
          </>
        )}
      </Panel>
    </>
  );
}
export function ProbeResult({ run: t }: { run: Task }) {
  const [view, set] = useState("quality");
  return (
    <>
      <div className="row between">
        <b>
          #{t.id}　{t.params.name || "检索对照"} · 题集 Q{t.params.suite} ·{" "}
          {t.params.count} 题
        </b>
        <Export t={t} />
      </div>
      <div className="space" />
      <Verdict task={t} />
      <Statistics task={t} />
      <Kpis t={t} probe />
      <div className="note">
        原方案 {names(t)[0]}　→　新方案 {names(t)[1]}
        。每题有一个相关来源，召回率按是否命中统计，精确率以 K 个位置为分母。
      </div>
      <Panel>
        <Tabs
          items={{
            quality: "质量与耗时",
            items: "逐题核对",
            trends: "趋势与告警",
          }}
          value={view}
          change={set}
        />
        {view === "quality" ? (
          <DetailTable t={t} />
        ) : (
          <Samples t={t} details={view === "items"} />
        )}
        <Next href={"regression?run=" + t.id}>查看回归判定</Next>
      </Panel>
    </>
  );
}
export function TracePage() {
  const { q, runs, version, title, page, runKind } = useLab(),
    t = useSelected();
  const comparison = page === "datasets";
  const view = q.get("view") || (comparison ? "groups" : "avg");
  const set = (view: string) => go(page + "?run=" + t?.id + "&view=" + view);
  if (!t) return <Missing />;
  return (
    <>
      <Title title={comparison ? "数据集对比" : "链路追踪"}>
        <Next href={"overview?view=samples&run=" + t.id}>返回样本差异</Next>
      </Title>
      <Tabs
        pills
        items={
          comparison
            ? { groups: "问答集对比", datasets: "跨数据集对比" }
            : { avg: "总体平均", trace: "单题追踪" }
        }
        value={view}
        change={set}
      />
      <Picker t={t} />
      {view === "avg" ? (
        <>
          <Verdict task={t} />
          <Statistics task={t} />
          <Kpis t={t} />
          <StageChart t={t} />
          <Panel title="平均每题的调用过程">
            <DetailTable t={t} stage />
          </Panel>
        </>
      ) : view === "trace" ? (
        <Panel title="逐题链路">
          <Samples t={t} initial={q.get("filter") || "全部"} />
        </Panel>
      ) : (
        <Panel
          title={view === "groups" ? "按问答集查看每次实验" : "跨数据集均值"}
        >
          <p>仅比较相同评测类型的候选组。每行显示一次实验的成功配对均值。</p>
          <Table
            headers={[
              "实验",
              "数据集",
              "题集",
              "配对数",
              "召回率",
              "准确率",
              "耗时",
              "Token",
              "P95",
            ]}
            rows={runs
              .filter(
                (r) =>
                  runKind(t) === runKind(r) &&
                  !!r.params.baseline_agent === !!t.params.baseline_agent &&
                  (view === "datasets" || r.version === t.version),
              )
              .map((r) => {
                const b = r.result!.arms[1];
                return [
                  <a href={"#results?run=" + r.id}>{title(r)}</a>,
                  version(r.version)?.name,
                  "Q" + r.params.suite,
                  b.matched,
                  val(b, "recall"),
                  val(b, "correct"),
                  val(b, "ms"),
                  val(b, "tokens"),
                  val(b, "ms", "p95"),
                ];
              })}
          />
        </Panel>
      )}
    </>
  );
}
export function Regression() {
  const { runs, title, db, q, runKind } = useLab();
  const initial = runs.find((r) => r.id === Number(q.get("run"))) || runs[0];
  const [type, pickType] = useState<string>(
    initial ? runKind(initial) : "knowledge",
  );
  const [threshold, setT] = useState(
      +((!preview && localStorage.labQuality) || 2),
    ),
    [latency, setL] = useState(+((!preview && localStorage.labLatency) || 20)),
    [scope, setS] = useState(0),
    [filter, setF] = useState("全部"),
    [id, choose] = useState(Number(q.get("run")));
  const items = runs
    .filter((t) => runKind(t) === type && (!scope || t.version === scope))
    .map((t) => {
      const [a, b] = t.result!.arms,
        k = quality(t);
      const difference = (a[k]?.mean - b[k]?.mean) * 100;
      const slower = a.ms?.p95 ? (b.ms?.p95 / a.ms.p95 - 1) * 100 : NaN;
      const warn = [
        difference >= threshold ? "质量下降" : "",
        slower > latency ? "P95 增长" : "",
        b.matched < b.attempts ? "存在失败" : "",
      ].filter(Boolean);
      return { t, warn, difference, slower };
    });
  const filtered = items.filter(
    (x) => filter === "全部" || (filter === "告警") === !!x.warn.length,
  );
  const current = filtered.find((x) => x.t.id === id) || filtered[0],
    t = current?.t;
  return (
    <>
      <Title
        title="回归与告警"
        desc="按同一实验的 A 组检查候选质量和 P95。阈值保存到当前浏览器。"
      >
        <Next href="health">实例监控</Next>
      </Title>
      <Tabs
        items={{ agent: "Agent", knowledge: "知识库", memory: "记忆库" }}
        value={type}
        change={(v) => {
          pickType(v);
          setS(0);
          setF("全部");
        }}
      />
      <Cards
        items={[
          ["已检查", items.length],
          ["告警方案", items.filter((i) => i.warn.length).length],
          [
            "质量告警",
            items.filter((i) => i.difference >= threshold).length,
            "下降至少 " + threshold + " pp",
          ],
          [
            "P95 告警",
            items.filter((i) => i.slower > latency).length,
            "增长超过 " + latency + "%",
          ],
        ]}
      />
      <Panel>
        <div className="grid">
          <Select
            label="数据集范围"
            options={[
              [0, "全部数据集"],
              ...db.versions.map((v) => [v.id, v.name] as [number, string]),
            ]}
            value={scope}
            onChange={(v) => setS(+v)}
          />
          <Select
            label="检查结果"
            options={["全部", "告警", "通过"]}
            value={filter}
            onChange={setF}
          />
          <Select
            label="准确率或召回率下降至少（pp）"
            options={[1, 2, 3, 5, 10, 20]}
            value={threshold}
            onChange={(v) => {
              setT(+v);
              if (!preview) localStorage.labQuality = v;
            }}
          />
          <Select
            label="耗时 P95 增长超过（%）"
            options={[5, 10, 20, 30, 50]}
            value={latency}
            onChange={(v) => {
              setL(+v);
              if (!preview) localStorage.labLatency = v;
            }}
          />
        </div>
        <Select
          label="重点对比"
          value={t?.id || 0}
          options={filtered.map((i) => [i.t.id, title(i.t)])}
          onChange={(v) => choose(+v)}
        />
      </Panel>
      {t ? (
        <>
          <Panel
            title={title(t)}
            action={
              <b className={current.warn.length ? "bad" : "good"}>
                {current.warn.join("、") || "通过"}
              </b>
            }
          >
            <Verdict task={t} />
            <Statistics task={t} />
            <Kpis t={t} />
            <div className="row">
              <Next href={"overview?run=" + t.id}>复查方案</Next>
              <Next href={"results?view=trace&filter=退化&run=" + t.id}>
                只看退化题
              </Next>
            </div>
          </Panel>
          <Panel title="两组表现如何变化">
            <Samples key={t.id} t={t} details={false} />
          </Panel>
        </>
      ) : (
        <Panel title="暂无符合条件的实验">
          <Next href="jobs">查看全部实验</Next>
        </Panel>
      )}
    </>
  );
}
