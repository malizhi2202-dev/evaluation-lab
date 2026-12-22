import type { Scores, Task, Pair } from "./api";
export const labels: Record<string, string> = {
  correct: "准确率",
  refusal: "应拒答时回答未知的比例",
  memory_pass: "记忆场景通过率",
  tool_ok: "工具选择正确率",
  citation: "引用来源准确率",
  judged: "裁判认可率",
  faithfulness: "有证据回答忠实度",
  judge_ms: "裁判耗时",
  judge_tokens: "裁判 Token",
  recall: "召回率",
  precision: "精确率",
  mrr: "MRR",
  ndcg: "nDCG",
  ms: "平均耗时",
  search_ms: "检索耗时",
  model_ms: "模型推理",
  tokens: "总 Token",
  input_tokens: "输入 Token",
  output_tokens: "输出 Token",
  turns: "问答轮次",
};
export const percent = (k: string) =>
  [
    "correct",
    "recall",
    "precision",
    "memory_pass",
    "refusal",
    "tool_ok",
    "citation",
    "judged",
    "faithfulness",
  ].includes(k);
export const lower = (k: string) =>
  k.endsWith("ms") || k.includes("tokens") || k === "turns";
export const unit = (k: string) =>
  percent(k) ? "%" : k.endsWith("ms") ? " ms" : "";
export const round = (x: number, k: string) =>
  Number(x.toFixed(k.endsWith("ms") && Math.abs(x) < 1 ? 4 : 3));
export function display(x: number | null | undefined, k: string) {
  return x == null || !Number.isFinite(x)
    ? "—"
    : round(x * (percent(k) ? 100 : 1), k) + unit(k);
}
export const val = (
  a: Scores,
  k: string,
  f: "mean" | "p50" | "p95" | "p99" | "sum" = "mean",
) => display(a[k]?.[f], k);
export function delta(a: Scores, b: Scores, k: string) {
  const x = a[k]?.mean,
    y = b[k]?.mean;
  if (x == null || y == null || a[k].count !== b[k].count)
    return { label: "—", style: "" };
  const d = y - x,
    good = lower(k) ? d < 0 : d > 0;
  return {
    label:
      (d > 0 ? "+" : "") +
      (percent(k)
        ? round(d * 100, k) + " pp"
        : x
          ? round((d / x) * 100, k) + "%"
          : display(d, k)),
    style: d ? (good ? "good" : "bad") : "muted",
  };
}
export const quality = (t: Task) =>
  t.params.policy?.metric || (t.params.agent ? "correct" : "recall");
export const names = (t: Task) =>
  t.params.arms.map((a, i) =>
    t.params.agent && !i && !t.params.baseline_agent
      ? t.params.agent.name + " · 关闭资源"
      : (t.params.agent
          ? (i ? t.params.agent : t.params.baseline_agent)?.name + " · "
          : "") +
        [a.target, ...(t.params.additional || []).map((x) => x.target)].join(
          " / ",
        ) +
        " · S" +
        a.snapshot +
        " · K=" +
        a.k,
  );
export function changed(p: Pair, k: string) {
  const [a, b] = p.arms;
  if (a.error || b.error || a[k] == null || b[k] == null) return "缺失";
  return a[k] === b[k]
    ? "持平"
    : Number(b[k]) > Number(a[k]) !== lower(k)
      ? "改善"
      : "退化";
}
