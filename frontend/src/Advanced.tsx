import { useState } from "react";
import {
  api,
  afterWrite,
  useLab,
  useAction,
  type Plan,
  type Task,
} from "./api";
import { Select, Panel, Table, Next } from "./ui";
import { useInventory, available } from "./Connections";
import { labels, val, quality } from "./metrics";

type Strategy = { chunk: number; rerank: boolean; latest: boolean };
export type Options = {
  strategies: Strategy[];
  scenario: string;
  dialogue: boolean;
  tools: boolean;
  citations: boolean;
  judge: number | null;
  concurrency: number;
  max_calls: number;
  budget: number;
  unit_cost: number;
};
export const initial = (): Options => ({
  strategies: [0, 1].map(() => ({ chunk: 0, rerank: false, latest: false })),
  scenario: "",
  tools: false,
  dialogue: false,
  citations: false,
  judge: null,
  concurrency: 1,
  max_calls: 0,
  budget: 0,
  unit_cost: 0,
});
const scenarios: Record<string, string> = {
  "": "原始记忆检索",
  session: "跨会话读取",
  update: "旧版本更新",
  conflict: "可信记录与未确认信息冲突",
  forget: "收到删除指令后遗忘",
  abstain: "未知用户应返回空结果",
};
function Judge({
  value,
  change,
}: {
  value: number | null;
  change: (id: number | null) => void;
}) {
  const { db } = useLab(),
    r = useInventory();
  const list = db.agents.filter((a) => available(a.config, r.data?.items));
  return (
    <>
      <Select
        label="模型裁判"
        options={[
          [0, "不调用裁判"],
          ...list.map(
            (a) => [a.id, a.config.name + " · V" + a.id] as [number, string],
          ),
        ]}
        value={value || 0}
        onChange={(x) => change(Number(x) || null)}
      />
      {value && (
        <p>
          裁判使用所选 Agent
          的指令与模型，额外读取问题、标准答案、回答和证据。请使用已绑定相同资料库的独立版本。
          {!list.some((a) => a.id === value) && "裁判版本不可用，请重新选择。"}
        </p>
      )}
    </>
  );
}
export function Advanced({
  config: c,
  change,
  agent,
  memory,
  local,
  disabled,
}: {
  config: Options;
  change: (c: Options) => void;
  agent: boolean;
  memory: boolean;
  local: boolean;
  disabled: boolean;
}) {
  const set = (patch: Partial<Options>) => change({ ...c, ...patch });
  const strategy = (i: number, patch: Partial<Strategy>) =>
    set({
      strategies: c.strategies.map((x, j) =>
        i === j ? { ...x, ...patch } : x,
      ),
    });
  const amount = (label: string, key: "max_calls" | "budget" | "unit_cost") => (
    <label>
      {label}
      <input
        type="number"
        min={0}
        step={key === "max_calls" ? 1 : 0.0001}
        value={c[key]}
        onChange={(e) =>
          set({
            [key]: Math.max(
              0,
              key === "max_calls"
                ? Math.floor(+e.target.value)
                : +e.target.value,
            ),
          })
        }
      />
    </label>
  );
  return (
    <>
      {memory && local && (
        <>
          <h3>记忆回放</h3>
          <div className="grid">
            <Select
              label="会话场景"
              options={Object.entries(scenarios)}
              value={c.scenario}
              onChange={(scenario) =>
                set({
                  scenario,
                  strategies: c.strategies.map((s, i) => ({
                    ...s,
                    latest: !!scenario && i === 1,
                  })),
                })
              }
            />
            <p>
              在隔离索引中模拟写入和后续检索。更新与冲突要求命中有效记录且不带旧值，遗忘和未知用户要求零命中。原库保持不变。
              {agent && "遗忘和未知用户场景以回答“未知”为正确拒答。"}
            </p>
          </div>
        </>
      )}
      <h3>检索策略</h3>
      <div className="columns">
        {c.strategies.map((x, i) => (
          <div key={i}>
            <b>{i ? "B · 候选" : "A · 基线"}</b>
            {!i && disabled ? (
              <p>关闭检索，仅使用 Agent 自身能力。</p>
            ) : (
              <>
                {local && !memory && (
                  <Select
                    label={(i ? "B" : "A") + " · 切块长度"}
                    value={x.chunk}
                    options={[
                      [0, "整篇文档"],
                      ...[64, 128, 256, 512, 1024].map(
                        (n) => [n, n + " 字符"] as [number, string],
                      ),
                    ]}
                    onChange={(n) => strategy(i, { chunk: +n })}
                  />
                )}
                {c.scenario === "session" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={x.latest}
                      onChange={(e) =>
                        strategy(i, { latest: e.target.checked })
                      }
                    />{" "}
                    {i ? "B" : "A"} 检索时补回上一会话的记录编号
                  </label>
                )}
                {c.scenario &&
                  ["update", "conflict", "forget"].includes(c.scenario) && (
                    <Select
                      label={(i ? "B" : "A") + " · 历史处理"}
                      value={x.latest ? "valid" : "all"}
                      options={[
                        ["all", "保留历史记录"],
                        ["valid", "只保留最新可信版本并应用删除"],
                      ]}
                      onChange={(v) => strategy(i, { latest: v === "valid" })}
                    />
                  )}
                <label>
                  <input
                    type="checkbox"
                    checked={x.rerank}
                    onChange={(e) => strategy(i, { rerank: e.target.checked })}
                  />{" "}
                  {i ? "B" : "A"} 词项重排
                </label>
              </>
            )}
          </div>
        ))}
      </div>
      <p>
        重排先取最多 4 × K 条候选（上限 50），再按问题与片段的词项重合度排序。
        {local && !memory ? "分块使用等长无重叠窗口，按来源文档去重。" : ""}
      </p>
      {agent && (
        <>
          <h3>Agent 行为与评分</h3>
          <div className="row">
            {(
              [
                ["dialogue", "第二轮核对首轮回答"],
                ["tools", "检验检索工具选择"],
                ["citations", "要求引用来源"],
              ] as const
            ).map(([k, label]) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={c[k]}
                  onChange={(e) => set({ [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <p>
            工具只允许选择检索或跳过。开启任一专项后，回答须包含答案和来源序号，引用按是否指向标准来源评分。
          </p>
          <div className="grid">
            <Judge value={c.judge} change={(judge) => set({ judge })} />
          </div>
        </>
      )}
      <details open={c.budget > 0 || c.concurrency > 1 || c.max_calls > 0}>
        <summary>
          并发与预算 · 并发 {c.concurrency || 1} · {c.max_calls || "不限"} 次
        </summary>
        <div className="grid">
          <Select
            label="并发执行数"
            options={agent ? [1, 2, 3] : [1, 2, 3, 4, 6, 8]}
            value={c.concurrency || 1}
            onChange={(n) => set({ concurrency: +n })}
          />
          {amount("调用上限（0 不限）", "max_calls")}
          {amount("每次调用估价（元）", "unit_cost")}
          {amount("预估费用上限（元，0 不限）", "budget")}
        </div>
        <p>
          核对计划时按检索、回答、工具选择和裁判的最大调用次数估算。实际账单取决于服务商。
        </p>
      </details>
    </>
  );
}
export function Estimate({ p }: { p: Plan }) {
  const x = p.estimate,
    c = p.policy?.advanced;
  if (!x || !c) return null;
  return (
    <p>
      最多检索 {x.retrievals} 次、调用模型 {x.models} 次（含裁判） · 并发{" "}
      {c.concurrency || 1} ·{" "}
      {x.cost ? "预估 " + x.cost.toFixed(4) + " 元" : "未配置单价"}{" "}
      {c.scenario && " · " + scenarios[c.scenario]}
    </p>
  );
}
export function Statistics({ task: t }: { task: Task }) {
  const x = t.result?.interval,
    y = t.result?.throughput;
  if (!x || !y) return null;
  return (
    <details className="note" open>
      <summary>
        性能与配对统计 · 并发 {y.concurrency} · 每秒 {y.per_second.toFixed(2)}{" "}
        次评测
      </summary>
      <p>
        本次执行 {y.attempts} 次，用时 {y.seconds.toFixed(2)}{" "}
        秒，包含裁判和结果写入。单题耗时不含裁判。
      </p>
      {x.lower != null ? (
        <p>
          {labels[quality(t)]} B − A 的 95% 置信区间为 [
          {(100 * x.lower).toFixed(2)}, {(100 * x.upper!).toFixed(2)}]
          个百分点，{x.excludes_zero ? "区间不含零" : "差异尚不明确"}。按{" "}
          {x.records} 条来源记录分组，自助抽样 1,000 次。
        </p>
      ) : (
        <p>有效来源记录 {x.records} 条，少于 10 条时不展示置信区间。</p>
      )}
      <Estimate p={t.params} />
    </details>
  );
}
export function Matrix() {
  const { db, q } = useLab(),
    { busy, run } = useAction();
  const [hashes, set] = useState<string[]>([]),
    [budget, price] = useState(0);
  const selected = db.plans.filter((p) => hashes.includes(p.hash));
  const cost = selected.reduce((a, p) => a + (p.params.estimate?.cost || 0), 0);
  return (
    <Panel title="多方案对比" action={<Next href="plans">配置方案</Next>}>
      {db.tasks.some((t) => t.params.batch) && (
        <div className="row">
          <small>最近批次</small>
          {[...new Set(db.tasks.map((t) => t.params.batch).filter(Boolean))]
            .slice(0, 5)
            .map((id) => (
              <Next key={id} href={"tasks?kind=run&batch=" + id}>
                #{id}
              </Next>
            ))}
        </div>
      )}
      {db.plans.length < 2 ? (
        <p>核对计划并保存至少两个方案，即可批量运行。</p>
      ) : (
        <details open={q.has("matrix")}>
          <summary>选择 2–8 个已保存方案 · 已选 {selected.length} 个</summary>
          <Table
            headers={[
              "选择",
              "方案",
              "题集",
              "题数 × 轮次",
              "主指标",
              "最多调用",
              "预估费用",
            ]}
            rows={db.plans.map(({ hash, params: p }) => [
              <input
                aria-label={"选择 " + hash.slice(0, 6)}
                type="checkbox"
                checked={hashes.includes(hash)}
                disabled={!hashes.includes(hash) && hashes.length >= 8}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...hashes, hash]
                      : hashes.filter((x) => x !== hash),
                  )
                }
              />,
              <Next href={"plans?template=" + hash}>
                {p.name || "实验"} · {hash.slice(0, 6)}
              </Next>,
              "Q" + p.suite,
              p.count + " × " + p.repeat,
              labels[p.policy?.metric || "recall"],
              p.estimate?.calls ?? "—",
              p.estimate?.cost ? p.estimate.cost.toFixed(4) + " 元" : "未定价",
            ])}
          />
          <div className="row">
            <label>
              批次预算（元，0 不限）
              <input
                type="number"
                min={0}
                value={budget}
                onChange={(e) => price(Math.max(0, +e.target.value))}
              />
            </label>
            <span>
              {selected.every((p) => p.params.estimate?.cost)
                ? "合计预估 " + cost.toFixed(4) + " 元"
                : "部分方案未定价"}
            </span>
            <button
              className="primary"
              disabled={busy || selected.length < 2}
              onClick={() => {
                if (confirm("确认将所选方案依次排队？模型调用可能产生费用。"))
                  run(async () => {
                    const r = await api<{ batch: string }>("run-batches", {
                      hashes,
                      budget,
                    });
                    await afterWrite("tasks?kind=run&batch=" + r.batch);
                  });
              }}
            >
              启动批次
            </button>
          </div>
        </details>
      )}
    </Panel>
  );
}
export function Batch({ rows }: { rows: Task[] }) {
  return (
    <Panel title="批次结果 · 各方案独立统计">
      <Table
        headers={["方案", "题集", "状态", "主指标 · B", "P95", "操作"]}
        rows={rows.map((t) => [
          t.params.name,
          "Q" + t.params.suite,
          {
            ready: "已完成",
            failed: "失败",
            running: "执行中",
            queued: "排队中",
            cancelled: "已取消",
          }[t.state],
          t.result
            ? labels[quality(t)] + " " + val(t.result.arms[1], quality(t))
            : "—",
          t.result ? val(t.result.arms[1], "ms", "p95") : "—",
          t.state === "ready" ? (
            <Next href={"overview?run=" + t.id}>查看报告</Next>
          ) : (
            "—"
          ),
        ])}
      />
      <p>只有相同样本和指标适合直接比较。置信区间在每个方案内独立计算。</p>
    </Panel>
  );
}
