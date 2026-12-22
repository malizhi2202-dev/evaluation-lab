import sample from "./demo.json";
import type {
  State,
  Task,
  Version,
  Plan,
  Trace,
  Pair,
  Scores,
  Fact,
} from "./api";
import { initial } from "./Advanced";
import { defaults } from "./Policy";
import { labels, quality } from "./metrics";

// Only loaded in preview. Keep one source of truth for records, evidence, traces and reports.
const ago = (minutes: number) =>
  new Date(Date.now() - minutes * 60000).toISOString();
const targets = [
  ["财务制度库", "knowledge"],
  ["财税票据 · 自研 KB", "goweb"],
  ["商品与售后中心", "knowledge_http"],
  ["研发文档库", "knowledge"],
  ["用户偏好记忆", "memory"],
  ["客服会话记忆", "memory_http"],
  ["订单历史记忆", "memory"],
].map(([name, kind]) => ({
  name,
  kind,
  remote: !["knowledge", "memory"].includes(kind),
}));
const state: State = {
  catalog: sample.catalog,
  targets,
  probes: targets.map(({ name }, i) => ({
    target: name,
    checked: ago(i + 1),
    elapsed_ms: [18, 72, 95, 12, 23, 118, 34][i],
    ok: true,
  })),
  extensions: [
    ["发票要素核对", "核对发票号码、开票日期和价税合计，引用对应票据。"],
    ["用户偏好合并", "以最近一次确认的收件信息为准，忽略已撤销的记录。"],
    ["订单售后判断", "结合签收时间和商品品类判断退换货时限。"],
    ["接口变更检查", "核对参数名称、接口版本与变更日期。"],
    ["订单查询", "https://orders.example.com/mcp"],
    ["票据验真", "https://invoice.example.com/mcp"],
    ["物流轨迹", "https://delivery.example.com/mcp"],
    ["文档索引", "https://docs.example.com/mcp"],
  ].map(([name, content], i) => ({
    id: i + 1,
    name,
    content,
    kind: i < 4 ? "skill" : "mcp",
  })),
  agents: [],
  versions: [],
  suites: [],
  bindings: [],
  tasks: [],
  plans: [],
};
const runtimes = sample.runtimes.items.map((item, i) => ({
  ...item,
  running: i !== 3,
  model: ["demo-reasoning", "demo-chat", "demo-tools", "demo-code"][i],
  models: [
    ["demo-reasoning", "demo-chat", "demo-tools", "demo-code"][i],
    "demo-lite",
  ],
}));
state.agents = [
  [
    "财务报销助手",
    "核对票面金额、税额与差旅标准",
    "这张住宿发票的价税合计是多少？",
  ],
  ["售后政策助手", "解释商品规格与售后政策", "签收后还能申请退货吗？"],
  [
    "客服记忆助手",
    "按用户和时间核对最新收件信息",
    "上次确认的收件城市是哪里？",
  ],
  ["研发文档助手", "对比接口版本和分页参数", "如何获取下一页数据？"],
  ["证据复核员", "独立判断回答是否正确、是否有证据支持", "请复核答案的引用。"],
  ["合同审阅助手", "提取合同条款和争议处理方式", "签约后如何申请变更？"],
  ["仓配助手", "核对配送状态与库位", "这个批次还有多少件未签收？"],
  ["运维值班助手", "排查延迟与错误率变化", "请求总量是多少？"],
].map(([name, description, starters], i) => {
  const rt = runtimes[Math.max(0, i - 4)];
  return {
    id: i + 1,
    config: {
      name,
      description,
      starters,
      instructions:
        description + "。优先引用可核验的资料，缺少依据时说明未知。",
      runtime: rt.command,
      model: rt.model,
      fingerprint: rt.fingerprint,
      skills: i < 4 ? [[1, 3, 2, 4][i]] : [],
      resources: targets
        .filter((_, n) =>
          [
            [0, 1],
            [2, 6],
            [4, 5, 6],
            [3],
            [0, 1, 2, 3, 4, 5, 6],
            [0],
            [2, 6],
            [3],
          ][i].includes(n),
        )
        .map((t) => t.name),
    },
  };
});
state.agents.push({
  id: 9,
  config: {
    ...state.agents[0].config,
    name: "票据初审助手",
    instructions: "提取开票日期与票面金额，按原始格式回答。",
    skills: [],
  },
});
const general = ["md", "docx", "xlsx", "json", "txt", "csv", "html"];
function invoice(v: Version) {
  return v.domain === "财务" && v.category === "发票";
}
const formats = (v: Version) =>
  invoice(v) ? [...general, "pdf", "jpg", "png"] : general;
const angles = (v: Version) =>
  invoice(v)
    ? ["date", "currency", "rate", "net", "total", "tax", "limit", "difference"]
    : [
        "date",
        "attribute",
        "total",
        "part",
        "diff",
        "limit",
        "unit",
        "history",
      ];
const pad = (n: number, k = 2) => String(n).padStart(k, "0");
function record(v: Version, seq: number): Fact {
  const entry = sample.catalog.find((c) => c.domain === v.domain)!;
  const j = entry.specs.findIndex((row) => row[1] === v.category);
  const [attribute, ...values] = entry.facts[j % entry.facts.length];
  const [, total, part, unit, limit] = entry.theme;
  const id = "D" + pad(v.id) + "-" + pad(seq, 6),
    subject = "user-" + seq,
    date =
      "2026-" +
      pad(1 + (Math.floor(seq / 28) % 12)) +
      "-" +
      pad(1 + ((seq - 1) % 28));
  const x = 100 + ((seq * 137) % 900),
    y = 1 + ((seq * 29) % (x - 1)),
    net = ((seq * 379) % 19800) + 460,
    tax = Math.round(net * 6) / 100;
  const fields: string[][] = invoice(v)
    ? [
        ["invoice_no", "发票号码", "26000" + pad(seq, 15)],
        ["issued_on", "开票日期", date],
        ["currency", "币种", "人民币"],
        ["tax_rate_bp", "税率", "6%"],
        ["net_fen", "不含税金额", net.toFixed(2)],
        ["tax_fen", "税额", tax.toFixed(2)],
        ["total_fen", "价税合计", (net + tax).toFixed(2)],
        ["item", "项目名称", ["会议服务", "住宿服务", "交通服务"][seq % 3]],
        [
          "seller",
          "销售方",
          ["青禾会展中心", "云栖商务酒店", "星途客运公司"][seq % 3],
        ],
      ]
    : [
        ["id", "业务编号", id],
        ["kind", "资料小类", v.category],
        ["date", "生效日期", date],
        ["attribute", attribute, values[seq % values.length]],
        ["previous", "上次登记值", values[(seq + 1) % values.length]],
        ["total", total, String(x)],
        ["part", part, String(y)],
        ["unit", "计量单位", unit],
        ["limit", limit, "500"],
        ["subject", "用户", subject],
      ];
  const data = Object.fromEntries(fields.map(([k, , val]) => [k, val]));
  return {
    seq,
    body: { key: invoice(v) ? "inv-" + seq : id, subject, fields, data },
  };
}
function question(v: Version, index: number) {
  const seq = Math.floor(index / 8) + 1,
    pos = index % 8,
    angle = angles(v)[pos];
  const { key, fields } = record(v, seq).body;
  const [, label] = fields[3],
    value = (n: number) => fields[n][2];
  const amount = Number(value(6));
  const [prompt, answer, field] = (
    invoice(v)
      ? ([
          ["开票日期是哪天", value(1), 1],
          ["使用什么币种", value(2), 2],
          ["适用税率是多少", value(3), 3],
          ["不含税金额是多少元", value(4), 4],
          ["价税合计是多少元", value(6), 6],
          ["税额是多少元", value(5), 5],
          ["价税合计超过一万元吗", amount > 10000 ? "是" : "否", 6],
          [
            "含税金额与一万元相差多少元",
            Math.abs(amount - 10000).toFixed(2),
            6,
          ],
        ] as const)
      : ([
          ["生效日期是哪天", value(2), 2],
          [label + "是什么", value(3), 3],
          [fields[5][1] + "是多少", value(5), 5],
          [fields[6][1] + "是多少", value(6), 6],
          [
            fields[5][1] + "减去" + fields[6][1] + "是多少",
            String(+value(5) - amount),
            5,
          ],
          [
            fields[5][1] + "是否超过" + value(8) + value(7),
            +value(5) > 500 ? "是" : "否",
            5,
          ],
          ["计量单位是什么", value(7), 7],
          ["上一次的" + label + "是什么", value(4), 4],
        ] as const)
  )[pos];
  return {
    seq,
    pos,
    record_id: key,
    id: "R" + v.id + "/" + seq + "/" + angle,
    prompt: value(0) + " 的" + prompt + "？",
    answer,
    requires: [
      fields[0][0],
      fields[field][0],
      ...(angle === "diff"
        ? ["part"]
        : angle === "limit" && !invoice(v)
          ? ["limit"]
          : []),
    ],
  };
}
function task(
  kind: Task["kind"],
  v: Version,
  params: Partial<Task["params"]>,
  minutes: number,
  total = v.n,
  status: Task["state"] = "ready",
) {
  const id = state.tasks.length + 1;
  const t: Task = {
    id,
    kind,
    version: v.id,
    params: params as Task["params"],
    created: ago(minutes + 6),
    updated: ago(minutes),
    state: status,
    total,
    done:
      status === "ready"
        ? total
        : status === "queued"
          ? 0
          : Math.floor(total * 0.63),
    result: null,
    error: status === "failed" ? "目标库响应超时，重试前请检查连接。" : null,
  };
  state.tasks.push(t);
  return t;
}
for (const c of sample.catalog) {
  for (const category of new Set(c.specs.map((s) => s[1]))) {
    const id = state.versions.length + 1;
    const v = {
      id,
      domain: c.domain,
      category,
      name: c.domain + " · " + category + "样本集",
      created: ago(24000 + id),
      n: 2400 + (id % 5) * 600,
      seed: id * 13,
      frozen: true,
    };
    state.versions.push(v);
    state.suites.push({ id, version: id, n: v.n * 8, angles: angles(v) });
    const snapshot = task(
      "render",
      v,
      { mode: "mixed", formats: formats(v) },
      21000 + id,
    );
    state.bindings.push({
      id,
      version: id,
      suite: id,
      snapshot: snapshot.id,
      eligible: v.n * 8,
    });
  }
}
function publish(domain: string, category: string, ...indexes: number[]) {
  const v = state.versions.find(
    (v) => v.domain === domain && v.category === category,
  )!;
  const deliver = (idx: number, snapshot: number, binding: number) =>
    task(
      "publish",
      v,
      {
        binding,
        snapshot,
        target: targets[idx].name,
        memory: targets[idx].kind.startsWith("memory"),
      },
      19000 + v.id,
    );
  const paired = (invoice(v) ? ["pdf", "xlsx", "md"] : ["docx", "md"]).map(
    (ext) => {
      const t = task(
        "render",
        v,
        { formats: [ext], mode: "paired" },
        20500 + v.id,
      );
      const binding = state.bindings.length + 1;
      state.bindings.push({
        id: binding,
        version: v.id,
        suite: v.id,
        snapshot: t.id,
        eligible: v.n * 8,
      });
      return deliver(indexes[indexes.length - 1], t.id, binding);
    },
  );
  const mixed = state.bindings.find((b) => b.version === v.id)!;
  return {
    paired,
    mixed: indexes.map((idx) => deliver(idx, mixed.snapshot, mixed.id)),
  };
}
const { mixed: dev } = publish("开发", "API 文档", 3);
const { mixed: shop } = publish("电商", "售后规则", 2, 6);
const { mixed: addr } = publish("客服", "地址", 4, 5);
const { paired: billFormats, mixed: bill } = publish("财务", "发票", 1, 0);
function recordText(v: Version, seq: number) {
  return record(v, seq)
    .body.fields.map(([, k, val]) => k + "：" + val)
    .join("\n");
}
const reports = new Map<number, Pair[]>();
function trace(
  v: Version,
  i: number,
  arm: number,
  plan: Plan,
  goal: number,
  slow: boolean,
): Trace {
  const q = question(v, i * 8 + ((i + 4) % 8)),
    gold = q.answer;
  const base = { qid: q.id, prompt: q.prompt, gold };
  if (arm && (i === 84 || (slow && i % 23 === 7)))
    return { ...base, error: "请求超时，未收到目标库响应" };
  const agent = !!plan.agent,
    off = agent && !arm && !plan.baseline_agent;
  const noise = (i * 43 + v.id * 7 + (plan.name?.length || 0)) % 100;
  const ok = i === 0 ? !!arm : i === 1 ? !arm : (noise + arm * 8) % 100 < goal;
  const found = !off && (ok || (agent && noise % 2 === 0)),
    rank = found ? (!plan.memory && i % 5 === 4 ? 2 : 1) : 0;
  const k = plan.arms[arm].k;
  const hits = off
    ? []
    : Array.from({ length: plan.memory ? +found : k }, (_, j) => ({
        seq: rank === j + 1 ? q.seq : q.seq + 1 + j,
        score: +(0.96 - j * 0.14 - noise / 1700).toFixed(3),
        content: "",
        chunk_id: "片段 " + (j + 1),
      }));
  const search_ms = off
    ? 0
    : Math.round(
        (42 + noise + Math.sin(i) * 23) * (arm ? (slow ? 1.68 : 0.71) : 1),
      );
  const turns = agent && plan.policy?.advanced?.dialogue ? 2 : 1;
  const model_ms = agent
    ? Math.round(
        (840 + noise * 12 + Math.sin(i) * 235) *
          (!arm ? 1.48 : slow ? 2.15 : 0.85),
      )
    : 0;
  const result: Trace = {
    ...base,
    hits,
    ms: search_ms + model_ms + 12,
    search_ms,
  };
  if (!off)
    Object.assign(result, {
      rank: rank || undefined,
      recall: +found,
      precision: +found / k,
      mrr: rank ? 1 / rank : 0,
      ndcg: rank ? 1 / Math.log2(rank + 1) : 0,
    });
  if (plan.memory && !agent) result.memory_pass = +ok;
  if (agent) {
    const answer = ok ? gold : off ? "资料不足，无法核实" : "未知";
    const input_tokens = (arm ? 620 : 1140) + noise * 3,
      output_tokens = (arm ? 48 : 105) + (i % 31);
    const trajectory = [
      { step: "选择检索工具", action: off ? "skip" : "search" },
      { step: "生成回答", answer },
      ...(turns === 2 ? [{ step: "第二轮核对", answer }] : []),
      { step: "独立裁判", correct: ok },
    ];
    Object.assign(result, {
      answer,
      trajectory,
      turns,
      model_ms,
      input_tokens,
      output_tokens,
      tokens: input_tokens + output_tokens,
      judged: +ok,
      judge_ms: 310 + noise,
      judge_tokens: 413 + noise,
      tool_ok: +(!off || !ok),
      correct: +ok,
    });
    if (hits.length)
      Object.assign(result, { citation: +found, faithfulness: +(ok && found) });
  }
  return result;
}
function summarize(pairs: Pair[], arm: number): Scores {
  const rows = pairs
    .filter((p) => p.arms.every((x) => !x.error))
    .map((p) => p.arms[arm]);
  const scores = {
    attempts: pairs.length,
    matched: rows.length,
    successes: pairs.filter((p) => !p.arms[arm].error).length,
  } as Scores;
  for (const key of Object.keys(labels)) {
    const nums = rows
      .map((row) => row[key])
      .filter((n): n is number => typeof n === "number")
      .sort((a, b) => a - b);
    const count = nums.length;
    if (!count) continue;
    const sum = nums.reduce((a, b) => a + b, 0),
      p = (x: number) => nums[Math.ceil(count * x) - 1];
    scores[key] = {
      sum,
      count,
      mean: sum / count,
      p50: p(0.5),
      p95: p(0.95),
      p99: p(0.99),
    };
  }
  return scores;
}
function run(
  name: string,
  pubs: Task[],
  minutes: number,
  goal: number,
  agentId = 0,
  baseline = 0,
  batch?: string,
) {
  const v = state.versions[pubs[0].version - 1],
    agent = state.agents[agentId - 1]?.config || null;
  const memory = !!pubs[0].params.memory,
    kind = agent ? "agent" : memory ? "memory" : "knowledge";
  const advanced = {
    ...initial(),
    concurrency: agent ? 3 : 6,
    unit_cost: agent ? 0.012 : 0.002,
    tools: !!agent,
    citations: !!agent,
    dialogue: !!agent,
    judge: agent ? 5 : null,
  };
  if (memory && !agent && pubs.length === 1) {
    advanced.scenario = "update";
    advanced.strategies[1].latest = true;
  }
  const policy = {
    ...defaults(!!agent),
    advanced,
    minimum: 80,
    min_pairs: 96,
    max_p95: agent ? 3800 : 200,
    timeout: 15,
  };
  const arms = [0, 1].map((i) => {
    const t = pubs[i] || pubs[0];
    return {
      version: v.id,
      suite: v.id,
      target: t.params.target,
      publication: t.id,
      snapshot: t.params.snapshot,
      memory,
      k:
        i ||
        agent ||
        pubs.some((p) => p.params.snapshot !== pubs[0].params.snapshot)
          ? 5
          : 3,
    };
  });
  const models = agent ? 800 : 0,
    retrievals = agent && !baseline ? 100 : 200,
    calls = models + retrievals;
  const plan: Plan = {
    kind,
    agent,
    agent_id: agentId || undefined,
    baseline_agent: state.agents[baseline - 1]?.config,
    baseline_agent_id: baseline || undefined,
    policy,
    arms,
    name,
    suite: v.id,
    all: v.n * 8,
    eligible: v.n * 8,
    limit: 100,
    count: 100,
    repeat: 1,
    calls: 200,
    memory,
    estimate: { calls, models, retrievals, cost: calls * advanced.unit_cost },
  };
  const t = task("run", v, { ...plan, batch }, minutes, 200);
  const pairs = Array.from({ length: 100 }, (_, i) => ({
    seq: i + 1,
    pos: (i + 4) % 8,
    rep: 1,
    arms: [0, 1].map((a) =>
      trace(v, i, a, plan, a ? goal : agent ? 69 : 73, goal < 70),
    ),
  }));
  reports.set(t.id, pairs);
  const scores = [0, 1].map((a) => summarize(pairs, a)),
    metric = quality(t);
  const score = scores[1][metric].mean * 100,
    p95 = scores[1].ms.p95,
    paired = scores[1].matched;
  const seconds =
    scores.reduce((n, s) => n + s.ms.sum + (s.judge_ms?.sum || 0), 0) /
      1000 /
      advanced.concurrency +
    2;
  // One question per source in these fixtures. Resample complete pairs only.
  const differences = pairs
    .filter((p) => p.arms.every((a) => !a.error))
    .map((p) => Number(p.arms[1][metric]) - Number(p.arms[0][metric]));
  let seed = t.id;
  const samples = Array.from({ length: 1000 }, () => {
    let total = 0;
    for (let i = 0; i < paired; i++) {
      seed = (seed * 16807) % 2147483647;
      total += differences[seed % paired];
    }
    return total / paired;
  }).sort((a, b) => a - b);
  const lower = samples[24],
    upper = samples[974];
  t.result = {
    arms: scores,
    acceptance: {
      score,
      p95,
      paired,
      passed: score >= 80 && p95 <= policy.max_p95 && paired >= 96,
    },
    interval: {
      records: paired,
      lower,
      upper,
      excludes_zero: lower > 0 || upper < 0,
    },
    throughput: {
      seconds,
      attempts: 200,
      concurrency: advanced.concurrency,
      per_second: 200 / seconds,
    },
  };
  state.plans.unshift({
    hash: (t.id * 123457).toString(16).padEnd(64, "0"),
    params: plan,
    version: v.id,
    created: t.created,
  });
}
for (let i = 4; i >= 1; i--) {
  run("发票核对 · 第 " + (5 - i) + " 轮", [bill[1]], 2200 * i, 91 - i * 4, 1);
  run("票据检索 · 第 " + (5 - i) + " 轮", bill, 2200 * i - 30, 95 - i * 5);
  run(
    "收件地址更新 · 第 " + (5 - i) + " 轮",
    [addr[0]],
    2200 * i - 60,
    94 - i * 4,
  );
}
run("同源发票 · PDF 与 XLSX", billFormats.slice(0, 2), 1630, 89);
run("售后条款 · 订单记忆", [shop[1]], 1480, 85);
run("分页参数 · 接口文档", dev, 1290, 86);
run("售后政策 · 资料接入", [shop[0]], 960, 88, 2);
run("接口迁移 · 延迟回归", dev, 760, 58, 4);
run("商品退换 · 召回回归", [shop[0]], 550, 61);
run("客服地址 · 会话对照", addr, 425, 64);
run("收件城市 · 个性化回答", [addr[1]], 310, 90, 3);
run("订单查询 · 历史偏好", [shop[1]], 245, 84, 2);
run("财税复核 · 版本对照", [bill[1]], 195, 86, 1, 9);
run("收件地址 · 更新后问答", [addr[0]], 130, 89, 3);
run("客服记忆 · 新旧地址", [addr[0]], 91, 93);
run("发票检索 · Top 3 与 Top 5", [bill[1]], 38, 92, 0, 0, "2026122201");
run("差旅报销 · 票据核对", [bill[1]], 12, 94, 1, 0, "2026122201");
const first = state.versions[0];
task("publish", first, bill[0].params, 8, first.n, "failed");
task(
  "render",
  first,
  { formats: ["pdf"], mode: "paired" },
  3,
  first.n,
  "running",
);
const scheduled = task("run", first, state.plans[0].params, 1, 200, "queued");
scheduled.scheduled_at = ago(-60);
state.tasks.reverse();
function search(input: {
  publication: number;
  query: string;
  subject: string;
  top_k: number;
}) {
  const pub = state.tasks.find(
    (t) => t.kind === "publish" && t.id === input.publication,
  );
  if (!pub) throw Error("请选择已发布的版本");
  const v = state.versions[pub.version - 1],
    hits = [];
  const start = pub.params.memory
    ? Number(input.subject.match(/^user-(\d+)$/)?.[1])
    : 1;
  for (
    let seq = start;
    seq > 0 && seq <= v.n && hits.length < input.top_k;
    seq++
  ) {
    const content = recordText(v, seq);
    if (content.toLowerCase().includes(input.query.trim().toLowerCase()))
      hits.push({ content, seq, score: 1 - hits.length * 0.08 });
    if (pub.params.memory) break;
  }
  return { hits, ms: 32 + hits.length * 9 };
}
export function readDemo(path: string, body?: unknown): unknown {
  if (path === "searches" && body)
    return search(body as Parameters<typeof search>[0]);
  if (body !== undefined) throw Error("原型仅供预览，请在正式工作区提交操作。");
  const [resource, query] = path.split("?"),
    q = new URLSearchParams(query);
  if (resource === "workspace") return state;
  if (resource === "runtimes") return { items: runtimes };
  if (resource === "templates") {
    const domain = q.get("domain"),
      category = q.get("category"),
      ticket = domain === "财务" && category === "发票";
    return {
      version: ticket ? "invoice-v1" : domain + "/" + category + "/export-v1",
      layout: ticket ? "数电发票 · 票面与字段导出" : "行业字段导出",
      formats: ticket ? [...general, "pdf", "jpg", "png"] : general,
    };
  }
  const [, id, type] = resource.split("/"),
    v = state.versions[+id - 1],
    task = state.tasks.find((t) => t.id === +id);
  const start = Number(q.get("offset") || 0),
    limit = Number(q.get("limit") || 30);
  const paginate = (count: number, row: (i: number) => unknown) => ({
    items: Array.from(
      { length: Math.max(0, Math.min(limit, count - start)) },
      (_, i) => row(start + i),
    ),
    next: start + limit < count ? start + limit : null,
  });
  if (type === "records") return paginate(v.n, (i) => record(v, i + 1));
  if (type === "questions") return paginate(v.n * 8, (i) => question(v, i));
  if (type === "members" && task) {
    const version = state.versions[task.version - 1],
      fs = task.params.formats,
      filter = q.get("formats")?.split(",").filter(Boolean);
    const seqs = Array.from({ length: task.done }, (_, i) => i + 1).filter(
      (n) => !filter?.length || filter.includes(fs[(n - 1) % fs.length]),
    );
    return paginate(seqs.length, (i) => {
      const seq = seqs[i],
        ext = fs[(seq - 1) % fs.length],
        fields = Object.fromEntries(
          record(version, seq).body.fields.map(([key], j) => [
            key,
            ext === "json"
              ? "/" + key
              : ext === "xlsx"
                ? "明细!B" + (2 + j)
                : "第 " + (j + 1) + " 项",
          ]),
        );
      return {
        seq,
        ext,
        fields,
        version: version.id,
        snapshot: task.id,
        checked: true,
        bytes: 1200 + ((seq * 317) % 62000),
      };
    });
  }
  if (type === "events" && task) {
    const steps = [
      "queued",
      ...(task.state === "queued" ? [] : ["running"]),
      ...(["running", "queued"].includes(task.state) ? [] : [task.state]),
    ];
    return paginate(steps.length, (i) => ({
      state: steps[i],
      done: i === steps.length - 1 ? task.done : 0,
      created: i === 0 ? task.created : task.updated,
    }));
  }
  if (type === "diff" && task) {
    const key = quality(task);
    const rows = (reports.get(+id) || []).filter(
      ({ arms: [a, b] }) =>
        !q.get("change") ||
        q.get("change") ===
          (a.error || b.error
            ? "缺失"
            : a[key] === b[key]
              ? "持平"
              : Number(a[key]) < Number(b[key])
                ? "改善"
                : "退化"),
    );
    return paginate(rows.length, (i) => {
      const pair = rows[i];
      return {
        ...pair,
        arms: pair.arms.map((a) => ({
          ...a,
          hits: a.hits?.map((h) => ({
            ...h,
            content: recordText(state.versions[task.version - 1], h.seq),
          })),
        })),
      };
    });
  }
  throw Error("此项没有演示数据");
}
