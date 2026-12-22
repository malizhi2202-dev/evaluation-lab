import { useState, useEffect, type Dispatch, type SetStateAction } from "react";
import { useLab, type Plan, type Task } from "./api";
import { Select } from "./ui";

const drafts = new Map<string, unknown>();
const recent = new Map<string, string>();
const modes = [
  ["knowledge", "知识库"],
  ["memory", "记忆库"],
  ["experiment", "Agent"],
  ["plans", "实验方案"],
];
export function useDraft<T>(
  field: string,
  initial: T,
): [T, Dispatch<SetStateAction<T>>] {
  const { page, q } = useLab();
  const key = page + "?" + q.toString() + "#" + field;
  const load = () => (drafts.has(key) ? (drafts.get(key) as T) : initial);
  const [draft, write] = useState(() => ({ key, value: load() }));
  const v = draft.key === key ? draft.value : load();
  const set: Dispatch<SetStateAction<T>> = (next) =>
    write((prev) => ({
      key,
      value:
        typeof next === "function"
          ? (next as (old: T) => T)(prev.key === key ? prev.value : v)
          : next,
    }));

  useEffect(() => {
    drafts.set(key, v);
    if (drafts.size > 200) drafts.delete(drafts.keys().next().value!);
  }, [key, v]);
  return [v, set];
}
export function resumeLink(page: string) {
  return recent.get(page) || "#" + page;
}
export function Switcher() {
  const { page, q } = useLab();
  useEffect(() => {
    if (modes.some(([id]) => id === page)) {
      recent.delete(page);
      recent.set(page, "#" + page + (q.size ? "?" + q : ""));
    }
  }, [page, q]);
  if (!modes.some(([id]) => id === page)) {
    return recent.size ? (
      <div className="row draftLinks">
        <small>继续配置</small>
        {[...recent].slice(-1).map(([id, href]) => (
          <a key={id} href={href}>
            {modes.find((m) => m[0] === id)?.[1]}
          </a>
        ))}
      </div>
    ) : null;
  }
  return (
    <nav aria-label="切换评测" className="row draftLinks">
      {modes.map(([id, title]) => (
        <a
          key={id}
          aria-current={page === id ? "page" : undefined}
          href={recent.get(id) || "#" + id}
        >
          {title}
        </a>
      ))}
      <small>切换保留草稿 · 刷新后重置</small>
    </nav>
  );
}
export type Policy = {
  advanced?: import("./Advanced").Options;
  angle: string;
  subject: string;
  seed: number | null;
  timeout: number;
  scoring: string;
  metric: string;
  minimum: number;
  max_p95: number;
  min_pairs: number;
};
export const metrics: Record<string, string> = {
  correct: "答案准确率",
  judged: "裁判认可率",
  memory_pass: "记忆场景通过率",
  recall: "召回率",
  precision: "精确率",
  mrr: "MRR",
  ndcg: "NDCG",
};
export function defaults(agent: boolean): Policy {
  return {
    angle: "",
    subject: "",
    seed: null,
    timeout: 0,
    scoring: "exact",
    metric: agent ? "correct" : "recall",
    minimum: 0,
    max_p95: 0,
    min_pairs: 100,
  };
}
export function PolicyFields({
  policy: p,
  set,
  suite,
  agent,
  memory,
}: {
  policy: Policy;
  set: (p: Policy) => void;
  suite?: number;
  agent: boolean;
  memory: boolean;
}) {
  const { db } = useLab();
  const s = db.suites.find((t) => t.id === suite),
    v = db.versions.find((t) => t.id === s?.version);
  const invoice = v?.domain === "财务" && v.category === "发票";
  const angles: Record<string, string> = invoice
    ? {
        date: "开票日期",
        currency: "币种",
        rate: "税率",
        net: "净额",
        total: "价税合计",
        tax: "税额计算",
        limit: "规则判断",
        difference: "差值计算",
      }
    : {
        date: "生效日期",
        attribute: "多条件查询",
        total: "总量",
        part: "分项",
        diff: "差值计算",
        limit: "规则判断",
        unit: "计量单位",
        history: "变更追踪",
      };
  function number(
    label: string,
    key: "seed" | "timeout" | "minimum" | "max_p95" | "min_pairs",
    max: number,
  ) {
    return (
      <label>
        {label}
        <input
          type="number"
          min={0}
          max={max}
          step={1}
          required
          value={p[key] ?? 0}
          onChange={(e) =>
            set({
              ...p,
              [key]: Math.max(
                0,
                Math.min(max, Math.floor(Number(e.target.value))),
              ),
            })
          }
        />
      </label>
    );
  }
  return (
    <div className="policy">
      <h3>
        测试样本 · Q{suite}　{v?.domain} / {v?.category} ·{" "}
        {s?.n.toLocaleString()} 题
      </h3>
      <div className="grid">
        <Select
          label="问题类型"
          options={[
            ["", "全部题型"],
            ...Object.entries(angles).filter(
              ([k]) => !s?.angles?.length || s.angles.includes(k),
            ),
          ]}
          value={p.angle}
          onChange={(angle) => set({ ...p, angle })}
        />
        <Select
          label="抽样方式"
          options={[
            ["ordered", "按记录顺序"],
            ["random", "固定种子随机抽样"],
          ]}
          value={p.seed === null ? "ordered" : "random"}
          onChange={(x) => set({ ...p, seed: x === "random" ? 42 : null })}
        />
        {p.seed !== null && number("随机种子", "seed", 2147483647)}
        {memory && (
          <label>
            记忆所属用户
            <input
              placeholder="留空按每题原用户检索"
              maxLength={64}
              value={p.subject}
              onChange={(e) => set({ ...p, subject: e.target.value })}
            />
          </label>
        )}
        {agent && (
          <Select
            label="答案判分"
            options={[
              ["exact", "精确匹配"],
              ["normalized", "忽略大小写、合并连续空白"],
            ]}
            value={p.scoring}
            onChange={(scoring) => set({ ...p, scoring })}
          />
        )}
        {number("单题每组超时（秒，0 沿用默认）", "timeout", 600)}
      </div>
      <h3>候选组验收标准</h3>
      <div className="grid">
        <Select
          label="主指标"
          options={Object.entries(metrics).filter(([k]) =>
            p.advanced?.scenario && !agent
              ? k === "memory_pass"
              : agent
                ? k === "correct" || (k === "judged" && !!p.advanced?.judge)
                : !["correct", "judged", "memory_pass"].includes(k),
          )}
          value={p.metric}
          onChange={(metric) => set({ ...p, metric })}
        />
        {number("主指标下限（%）", "minimum", 100)}
        {number("成功配对率下限（%）", "min_pairs", 100)}
        {number("P95 上限（毫秒，0 不限）", "max_p95", 600000)}
      </div>
      <p>
        {memory ? "只筛选指定用户的原始问题，检索时保留每题的用户身份。" : ""}
        两组使用相同样本。失败和超时计入配对率，质量和延迟按成功配对统计。
      </p>
    </div>
  );
}
export function Criteria({ plan: p }: { plan: Plan }) {
  const c = p.policy;
  return c ? (
    <p>
      题型 {c.angle || "全部"} ·{" "}
      {c.seed === null ? "按记录顺序" : "随机种子 " + c.seed}{" "}
      {c.subject && " · 用户 " + c.subject} · {metrics[c.metric]} ≥ {c.minimum}%
      · 配对率 ≥ {c.min_pairs}%{" "}
      {c.max_p95 > 0 && " · P95 ≤ " + c.max_p95 + " ms"}{" "}
      {c.timeout > 0 && " · 超时 " + c.timeout + " 秒"}
    </p>
  ) : null;
}
export function Verdict({ task: t }: { task: Task }) {
  const r = t.result?.acceptance;
  if (!r || !t.params.policy) return null;
  return (
    <section className="note">
      <b className={r.passed ? "good" : "bad"}>
        {r.passed
          ? t.params.policy.minimum === 0 && t.params.policy.max_p95 === 0
            ? "配对率达标 · 未设质量与耗时门槛"
            : "验收通过"
          : "验收未通过"}
      </b>
      　候选组 {metrics[t.params.policy.metric]}{" "}
      {r.score == null ? "—" : r.score.toFixed(2) + "%"} · 成功配对{" "}
      {r.paired.toFixed(2)}% · P95{" "}
      {r.p95 == null ? "—" : r.p95.toFixed(2) + " ms"}
      <Criteria plan={t.params} />
    </section>
  );
}
