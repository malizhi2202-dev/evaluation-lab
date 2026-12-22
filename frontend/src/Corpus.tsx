import { preview, fileUrl } from "./api";
import { useState, useEffect } from "react";
import { Layers, Plus } from "lucide-react";
import {
  afterWrite,
  api,
  go,
  num,
  useLab,
  useAction,
  useData,
  type Version,
  type Task,
  type Member,
  type Fact,
  type Page,
  type Question,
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
  TaskTable,
} from "./ui";
const views = {
  records: "标准业务数据",
  generate: "数据集生成 Agent",
  files: "多格式文档库",
  scan: "问答生成 Agent",
  formats: "同源格式对比",
  all: "问答测试集",
  versions: "全部数据集",
};
const path = (view: string, id?: number, extra = "") =>
  "corpus?view=" + view + (id ? "&version=" + id : "") + extra;
function Detail({
  title,
  data,
  close,
}: {
  title: string;
  data: unknown;
  close: () => void;
}) {
  return (
    <Dialog title={title} close={close}>
      <pre>{JSON.stringify(data, null, 2)}</pre>
    </Dialog>
  );
}
export function Corpus() {
  const { db, q } = useLab();
  useEffect(() => {
    if (q.has("open") || q.has("snapshot"))
      document.getElementById("documents")?.scrollIntoView();
  }, [q.toString()]);
  const view = q.get("view") || "files",
    requested = Number(q.get("version"));
  const current = db.versions.find((v) => v.id === requested) || db.versions[0];
  const [domain, setDomain] = useState(
    db.catalog.find((t) => t.domain === q.get("domain"))?.domain ||
      current?.domain ||
      "财务",
  );
  const [category, setCategory] = useState("");
  const [id, setId] = useState(current?.id || 0);
  const scoped = db.versions.filter(
    (v) => v.domain === domain && (!category || category === v.category),
  );
  const v = scoped.find((v) => v.id === id) || scoped[0];
  const cats = Array.from(
    new Set(
      db.catalog.find((t) => t.domain === domain)?.specs.map((s) => s[1]),
    ),
  );
  const counts = (c: string) => scoped.filter((v) => v.category === c);
  const [format, setFormat] = useState(""),
    [shape, setShape] = useState("");
  const snapshots = (versions: Version[]) =>
    db.tasks.filter(
      (t) =>
        t.kind === "render" &&
        t.state === "ready" &&
        versions.some((r) => t.version === r.id),
    );
  const kind = (f: string) =>
    ["jpg", "png"].includes(f)
      ? "图片"
      : f === "pdf"
        ? "票面"
        : f === "xlsx" || f === "csv"
          ? "表格"
          : "文字";
  const available = [
    ...new Set(snapshots(scoped).flatMap((t) => t.params.formats)),
  ];
  const matches = (f: string) =>
    (!format || format === f) && (!shape || shape === kind(f));
  const countsFor = (tasks: Task[]) =>
    tasks.reduce(
      (n, t) =>
        n +
        t.params.formats.reduce(
          (a, f, i, fs) =>
            a +
            (matches(f)
              ? Math.floor((t.done + fs.length - 1 - i) / fs.length)
              : 0),
          0,
        ),
      0,
    );
  function reset(d: string) {
    setDomain(d);
    setCategory("");
    setId(0);
    setFormat("");
    setShape("");
  }
  const list = cats.filter(
    (c) => !(format || shape) || countsFor(snapshots(counts(c))),
  );
  return (
    <>
      <Title title="数据集中心" />
      <Tabs
        pills
        items={views}
        value={view}
        change={(k) =>
          go(path(k, v?.id, "&domain=" + encodeURIComponent(domain)))
        }
      />
      {view === "generate" ? (
        <Build />
      ) : view === "all" ? (
        <Suites />
      ) : view === "versions" ? (
        <All />
      ) : (
        <>
          <Panel
            title={view === "files" ? "1　多格式文档库" : "选择标准记录版本"}
            action={
              <>
                <a href={"#" + path("versions")}>
                  全部数据集 · {db.versions.length} 套
                </a>
                <a
                  className="btn blue"
                  href={
                    "#corpus?view=generate&domain=" +
                    encodeURIComponent(domain) +
                    "&category=" +
                    encodeURIComponent(category)
                  }
                >
                  <Plus size={16} />
                  新建原始数据集
                </a>
              </>
            }
          >
            <h3>业务大类 · {db.catalog.length} 类</h3>
            <div className="row pills">
              {db.catalog.map((t) => (
                <button
                  key={t.domain}
                  aria-pressed={t.domain === domain}
                  onClick={() => reset(t.domain)}
                >
                  {t.domain}
                </button>
              ))}
            </div>
            <div className="grid">
              <Select
                label="原始数据集版本"
                options={scoped.map((s) => [s.id, "R" + s.id + " · " + s.name])}
                value={v?.id || 0}
                onChange={(s) => {
                  setId(+s);
                  if (view === "files") go(path("files", +s));
                }}
              />
              {view === "files" ? (
                <>
                  <Select
                    label="文件格式"
                    value={format}
                    onChange={setFormat}
                    options={[
                      ["", "全部格式"],
                      ...available.map(
                        (f) => [f, f.toUpperCase()] as [string, string],
                      ),
                    ]}
                  />
                  <Select
                    label="内容形态"
                    value={shape}
                    onChange={setShape}
                    options={[
                      ["", "全部形态"],
                      ...new Set(available.map(kind)),
                    ]}
                  />
                </>
              ) : (
                <Select
                  label="资料小类"
                  value={category}
                  options={[["", "全部小类"], ...cats]}
                  onChange={(s) => {
                    setCategory(s);
                    setId(0);
                  }}
                />
              )}
            </div>
            {view === "files" && (
              <>
                <div className="row between">
                  <h3>
                    {domain} / 全部小类　{list.length} 个小类 ·{" "}
                    {num(countsFor(snapshots(scoped)))} 份文档
                  </h3>
                  <button className="link" onClick={() => reset(domain)}>
                    重置筛选
                  </button>
                </div>
                <Table
                  headers={[
                    "资料小类",
                    "文档数",
                    "文件格式",
                    "内容形态",
                    "关联题数",
                    "操作",
                  ]}
                  rows={list.map((c) => {
                    const vs = counts(c),
                      ss = snapshots(vs),
                      fs = [
                        ...new Set(
                          ss.flatMap((t) => t.params.formats.filter(matches)),
                        ),
                      ];
                    const url = vs.length
                      ? path("files", vs[0].id, "&open=1")
                      : "corpus?view=generate&domain=" +
                        encodeURIComponent(domain) +
                        "&category=" +
                        encodeURIComponent(c);
                    return [
                      <a className="next" href={"#" + url}>
                        <Layers size={15} />
                        {c}
                      </a>,
                      num(countsFor(ss)),
                      fs.map((f) => f.toUpperCase()).join(" · ") || "待生成",
                      [...new Set(fs.map(kind))].join("、") || "—",
                      num(
                        db.suites
                          .filter((s) => vs.some((v) => v.id === s.version))
                          .reduce((n, q) => n + q.n, 0),
                      ),
                      <Next href={url}>
                        {vs.length ? "查看文档" : "创建记录"}
                      </Next>,
                    ];
                  })}
                />
              </>
            )}
          </Panel>
          {v ? (
            <div key={v.id}>
              {view === "records" ? (
                <Records v={v} />
              ) : view === "scan" ? (
                <Suite v={v} />
              ) : view === "formats" ? (
                <BindingPanel v={v} />
              ) : (
                <Files
                  v={v}
                  filter={available.filter(matches)}
                  constrained={!!(format || shape)}
                />
              )}
            </div>
          ) : (
            <Panel title="该范围暂时没有标准记录">
              <a
                href={
                  "#corpus?view=generate&domain=" + encodeURIComponent(domain)
                }
              >
                创建{domain}数据集 →
              </a>
            </Panel>
          )}
        </>
      )}
    </>
  );
}
function Build() {
  const { db, q, version } = useLab(),
    { run, busy } = useAction();
  const initial = version(Number(q.get("version")));
  const [d, setD] = useState(
    db.catalog.find((t) => t.domain === q.get("domain"))?.domain ||
      initial?.domain ||
      "财务",
  );
  const cats = Array.from(
    new Set(db.catalog.find((t) => t.domain === d)?.specs.map((s) => s[1])),
  );
  const [c, setC] = useState(
    cats.find((x) => x === q.get("category")) ||
      cats.find((x) => x === initial?.category) ||
      cats[0],
  );
  const [n, setN] = useState(1000),
    [seed, setSeed] = useState(0);
  const template = useTemplate(d, c);
  return (
    <Panel title="数据集生成 Agent">
      <p>用业务规则合成结构化记录。核对后冻结，再分别生成文档和题目。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const name = new FormData(e.currentTarget).get("name");
          run(async () => {
            const r = await api<{ version: number }>("record-versions", {
              name,
              domain: d,
              category: c,
              count: n,
              seed,
            });
            await afterWrite(path("records", r.version));
          });
        }}
      >
        <div className="grid">
          <Select
            label="业务大类"
            options={db.catalog.map((t) => t.domain)}
            value={d}
            onChange={(v) => {
              setD(v);
              setC(db.catalog.find((t) => t.domain === v)!.specs[0][1]);
            }}
          />
          <Select label="资料小类" options={cats} value={c} onChange={setC} />
          <label>
            数据集名称
            <input
              name="name"
              key={d + c}
              defaultValue={d + " · " + c}
              maxLength={80}
              required
            />
          </label>
        </div>
        <div className="grid">
          <label>
            标准记录数
            <input
              type="number"
              min={1}
              max={10000}
              value={n || ""}
              required
              onChange={(e) => setN(+e.target.value)}
            />
          </label>
          <label>
            随机种子
            <input
              type="number"
              min={0}
              max={99999}
              required
              value={seed}
              onChange={(e) => setSeed(+e.target.value)}
            />
          </label>
        </div>
        {template.error && <p role="alert">{template.error.message}</p>}
        <div className="note">
          模板　{template.data?.layout}　·　
          {template.data?.formats.join(" / ").toUpperCase()}
          <br />
          预计 {num(n)} 条记录，全部出题角度适用时生成 {num(n * 8)} 道独立问题。
        </div>
        <button className="primary" disabled={busy || !template.data}>
          {busy ? "正在创建…" : "生成标准记录"}
        </button>
      </form>
    </Panel>
  );
}
function useTemplate(d: string, c: string) {
  return useData<{ version: string; formats: string[]; layout: string }>(
    "templates?" + new URLSearchParams({ domain: d, category: c }),
    !!c,
  );
}
function Records({ v }: { v: Version }) {
  const [offset, set] = useState(0),
    { run, busy } = useAction();
  const { data, error } = useData<Page<Fact>>(
    "record-versions/" + v.id + "/records?offset=" + offset,
  );
  const [fact, show] = useState<Fact>();
  return (
    <Panel
      title={v.name + " · R" + v.id + "　" + num(v.n) + " 条"}
      action={
        v.frozen ? (
          <>
            <span className="good">已冻结</span>
            <Next href={path("scan", v.id)}>生成问答</Next>
            <Next href={path("files", v.id)}>生成文档</Next>
          </>
        ) : (
          <button
            disabled={busy}
            className="primary"
            onClick={() =>
              confirm("请确认业务字段和记录数量。冻结后不能修改该版本。") &&
              run(
                () =>
                  api(
                    "record-versions/" + v.id,
                    { frozen: true, revision: 1 },
                    "PATCH",
                  ),
                "已冻结记录版本",
              )
            }
          >
            审核并冻结
          </button>
        )
      }
    >
      <Table
        headers={["序号", "业务记录", "关键字段", "详情"]}
        rows={(data?.items || []).map((f) => [
          f.seq,
          f.body.key,
          <div className="long">
            {f.body.fields
              .slice(0, 4)
              .map((x) => x[1] + " " + x[2])
              .join("　")}
          </div>,
          <button className="link" onClick={() => show(f)}>
            查看字段
          </button>,
        ])}
        empty={error?.message || "正在读取…"}
      />
      <Pager offset={offset} next={data?.next} set={set} />
      {fact && (
        <Dialog title={fact.body.key} close={() => show(undefined)}>
          <Table headers={["字段", "业务含义", "值"]} rows={fact.body.fields} />
        </Dialog>
      )}
    </Panel>
  );
}
function Suite({ v }: { v: Version }) {
  const { db, q } = useLab(),
    { busy, run } = useAction();
  const suites = db.suites.filter((s) => s.version === v.id);
  const [id, setId] = useState(Number(q.get("suite"))),
    [offset, set] = useState(0);
  const suite = suites.find((s) => s.id === id) || suites[0];
  const qs = useData<Page<Question>>(
    "suites/" + suite?.id + "/questions?offset=" + offset,
    !!suite,
  );
  const angles: Record<string, string> =
    v.category === "发票" && v.domain === "财务"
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
  return (
    <>
      <Panel title="问答生成 Agent">
        <p>
          只扫描冻结的标准结构化记录。多个文档格式共用一个题集，依据位置按快照分别核验。
        </p>
        {v.frozen ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget),
                angles = f.getAll("angle");
              run(async () => {
                if (!angles.length) throw Error("请至少选择一个角度");
                const r = await api<{ suite: number }>(
                  `record-versions/${v.id}/suites`,
                  { angles, max_questions: Number(f.get("max")) },
                );
                setId(r.suite);
                set(0);
              }, "题集已保存");
            }}
          >
            <div className="row">
              {Object.entries(angles).map(([k, l]) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    name="angle"
                    defaultChecked
                    value={k}
                  />
                  {l}
                </label>
              ))}
            </div>
            <div className="controls">
              <label className="small">
                题数上限
                <input
                  name="max"
                  type="number"
                  min={1}
                  max={80000}
                  defaultValue={v.n * 8}
                  required
                />
              </label>
              <button disabled={busy} className="primary">
                生成问答集
              </button>
            </div>
          </form>
        ) : (
          <Next href={path("records", v.id)}>先审核并冻结记录</Next>
        )}
      </Panel>
      {suite && (
        <Panel
          title="题目与标准答案"
          action={
            <Next href={path("formats", v.id, "&suite=" + suite.id)}>
              绑定文档证据
            </Next>
          }
        >
          <Select
            label="题集版本"
            value={suite.id}
            options={suites.map((s) => [
              s.id,
              "Q" + s.id + " · " + num(s.n) + " 题",
            ])}
            onChange={(s) => {
              setId(+s);
              set(0);
            }}
          />
          <Table
            headers={["题号", "问题", "标准答案", "必要字段"]}
            rows={(qs.data?.items || []).map((r) => [
              r.id,
              <div className="long">{r.prompt}</div>,
              r.answer,
              r.requires.join("、"),
            ])}
            empty={qs.error?.message || "正在加载…"}
          />
          <Pager offset={offset} next={qs.data?.next} set={set} />
        </Panel>
      )}
    </>
  );
}
function Files({
  v,
  filter,
  constrained,
}: {
  v: Version;
  filter: string[];
  constrained: boolean;
}) {
  const { db, q, fmt } = useLab(),
    { run, busy } = useAction();
  const t = useTemplate(v.domain, v.category);
  const [mode, setMode] = useState("paired"),
    [formats, setF] = useState(["md", "xlsx"]);
  const files = db.tasks.filter(
    (x) => x.kind === "render" && x.version === v.id,
  );
  const ready = files.filter(
    (t) =>
      t.state === "ready" &&
      (!constrained || t.params.formats.some((f) => filter.includes(f))),
  );
  const [id, setId] = useState(Number(q.get("snapshot")));
  const snap = ready.find((t) => t.id === id) || ready[0];
  return (
    <div id="documents">
      <Panel
        title={"2　" + v.name + " · R" + v.id}
        action={
          <>
            <Next href={path("records", v.id)}>标准记录</Next>
            <Next href={path("scan", v.id)}>关联问答</Next>
          </>
        }
      >
        {v.frozen ? (
          <>
            <div className="row">
              <b>{t.data?.layout}</b>
              <button
                className={mode === "paired" ? "chosen" : ""}
                onClick={() => setMode("paired")}
              >
                同源多格式
              </button>
              <button
                className={mode === "mixed" ? "chosen" : ""}
                onClick={() => setMode("mixed")}
              >
                混合格式
              </button>
            </div>
            <div className="row pills">
              {t.data?.formats.map((f) => (
                <button
                  key={f}
                  aria-pressed={formats.includes(f)}
                  onClick={() =>
                    setF(
                      formats.includes(f)
                        ? formats.filter((x) => x !== f)
                        : [...formats, f],
                    )
                  }
                >
                  {formats.includes(f) ? "✓ " : ""}
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="row">
              <button
                className="primary"
                disabled={busy || !formats.length || !t.data}
                onClick={() =>
                  run(async () => {
                    await api(`record-versions/${v.id}/renders`, {
                      formats,
                      mode,
                      template_version: t.data?.version,
                    });
                    await afterWrite("tasks?kind=render");
                  })
                }
              >
                生成 {num(v.n * (mode === "paired" ? formats.length : 1))}{" "}
                份文档
              </button>
              <small>图片需逐件核验。本地文档索引只检索文字。</small>
            </div>
          </>
        ) : (
          <Next href={path("records", v.id)}>请先审核并冻结记录</Next>
        )}
      </Panel>
      {snap && (
        <Panel
          title="3　文档明细"
          action={<Next href={path("formats", v.id)}>同源格式对比</Next>}
        >
          <Select
            label="文档快照"
            options={ready.map((t) => [
              t.id,
              "S" + t.id + " · " + fmt(t.id) + " · " + t.done + " 份",
            ])}
            value={snap.id}
            onChange={(s) => setId(+s)}
          />
          <Inventory
            key={snap.id + "-" + filter.join()}
            snap={snap}
            filter={filter}
          />
        </Panel>
      )}
      {files.some((t) => t.state !== "ready") && (
        <Panel title="其他任务">
          <TaskTable rows={files.filter((t) => t.state !== "ready")} />
        </Panel>
      )}
    </div>
  );
}
function Inventory({ snap, filter }: { snap: Task; filter: string[] }) {
  const [offset, set] = useState(0),
    [item, show] = useState<Member>();
  const { busy, run } = useAction();
  const data = useData<Page<Member>>(
    `snapshots/${snap.id}/members?offset=${offset}&formats=${filter.join(",")}`,
  );
  const source = useData<Page<Fact>>(
    `record-versions/${snap.version}/records?offset=${(item?.seq || 1) - 1}&limit=1`,
    !!item,
  );
  const url = (m: Member) => fileUrl(snap.id, m.seq);
  return (
    <>
      <Table
        headers={["记录", "格式", "体积", "核验状态", "证据", "原件"]}
        rows={(data.data?.items || []).map((m) => [
          m.seq,
          m.ext.toUpperCase(),
          num(m.bytes) + " B",
          m.checked ? <span className="good">已核验</span> : "待复核",
          <button className="link" onClick={() => show(m)}>
            {m.checked ? "字段位置" : "人工复核"}
          </button>,
          preview ? (
            <button className="link" onClick={() => show(m)}>
              查看样例
            </button>
          ) : (
            <a href={url(m)} target="_blank" rel="noreferrer">
              查看原件 ↗
            </a>
          ),
        ])}
        empty={data.error?.message || "当前范围暂无文档"}
      />
      <Pager offset={offset} set={set} next={data.data?.next} />
      {item && (
        <Dialog
          title={"记录 " + item.seq + " · 字段依据"}
          close={() => show(undefined)}
        >
          {!preview && ["jpg", "png"].includes(item.ext) && (
            <img src={url(item)} alt="待检查原件" />
          )}
          <Table
            headers={["字段", "标准值", "文档位置"]}
            rows={(source.data?.items[0]?.body.fields || []).map(
              ([k, l, val]) => [l, val, JSON.stringify(item.fields[k])],
            )}
          />
          {!item.checked && (
            <button
              disabled={!source.data || busy}
              className="primary"
              onClick={() =>
                run(async () => {
                  await api(
                    "snapshots/" + snap.id + "/members/" + item.seq,
                    { checked: true },
                    "PATCH",
                  );
                  show(undefined);
                }, "已保存核验结果")
              }
            >
              全部字段可见且一致，确认核验
            </button>
          )}
        </Dialog>
      )}
    </>
  );
}
function BindingPanel({ v }: { v: Version }) {
  const { db, fmt, q } = useLab(),
    { run, busy } = useAction();
  const suites = db.suites.filter((s) => s.version === v.id);
  const snaps = db.tasks.filter(
    (t) => t.kind === "render" && t.version === v.id && t.state === "ready",
  );
  return (
    <Panel title="同源格式对比">
      <p>
        以标准记录 ID
        和必要字段核验证据。更换格式复用同一题集，未核验的文件不参与评测。
      </p>
      {suites.length && snaps.length ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            run(async () => {
              const snapshot_ids = f.getAll("snap").map(Number);
              if (!snapshot_ids.length) throw Error("请选择文档快照");
              await api("suites/" + f.get("suite") + "/bindings", {
                snapshot_ids,
              });
            }, "核验完成");
          }}
        >
          <label>
            关联题集
            <select name="suite" defaultValue={q.get("suite") || undefined}>
              {suites.map((s) => (
                <option key={s.id} value={s.id}>
                  Q{s.id} · {s.n} 题
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            {snaps.map((t) => (
              <label key={t.id}>
                <input type="checkbox" name="snap" value={t.id} />S{t.id} ·{" "}
                {fmt(t.id)}
              </label>
            ))}
            <button disabled={busy} className="primary">
              核验并绑定
            </button>
          </div>
        </form>
      ) : (
        <div className="row">
          <Next href={path("scan", v.id)}>先生成题集</Next>
          <Next href={path("files", v.id)}>生成文档</Next>
        </div>
      )}
      <Table
        headers={["绑定", "题集", "快照", "可答题目 / 总数", "操作"]}
        rows={db.bindings
          .filter((b) => b.version === v.id)
          .map((b) => [
            "B" + b.id,
            "Q" + b.suite,
            "S" + b.snapshot + " · " + fmt(b.snapshot),
            b.eligible + " / " + suites.find((s) => s.id === b.suite)?.n,
            <Next href={"gateway?binding=" + b.id}>发布到库</Next>,
          ])}
      />
    </Panel>
  );
}
function All() {
  const { db } = useLab();
  return (
    <Panel title="全部数据集">
      <Table
        headers={[
          "版本",
          "领域 / 小类",
          "标准记录",
          "题集",
          "文档快照",
          "操作",
        ]}
        rows={db.versions.map((v) => [
          "R" + v.id + " · " + v.name,
          v.domain + " / " + v.category,
          v.n,
          db.suites
            .filter((q) => q.version === v.id)
            .map((q) => "Q" + q.id + " · " + q.n + " 题")
            .join("、") || "待生成",
          db.tasks.filter(
            (t) =>
              t.version === v.id && t.kind === "render" && t.state === "ready",
          ).length,
          <div className="row">
            <Next href={path("records", v.id)}>标准记录</Next>
            <Next href={path("files", v.id)}>文档</Next>
            <Next href={path("scan", v.id)}>问答</Next>
          </div>,
        ])}
      />
    </Panel>
  );
}

function Suites() {
  const { db, version } = useLab();
  const [scope, set] = useState(0);
  return (
    <Panel
      title="问答测试集"
      action={<Next href={path("scan")}>生成新题集</Next>}
    >
      <Select
        label="来源数据集"
        value={scope}
        options={[
          [0, "所有数据集"],
          ...db.versions.map((v) => [v.id, v.name] as [number, string]),
        ]}
        onChange={(v) => set(+v)}
      />
      <Table
        headers={["题集版本", "标准记录版本", "题量", "绑定快照数", "操作"]}
        rows={db.suites
          .filter((t) => !scope || scope === t.version)
          .map((t) => [
            "Q" + t.id,
            "R" + t.version + " · " + version(t.version)?.name,
            num(t.n),
            db.bindings.filter((b) => b.suite === t.id).length,
            <div className="row">
              <Next href={path("scan", t.version, "&suite=" + t.id)}>
                查看问答
              </Next>
              <Next href={path("formats", t.version, "&suite=" + t.id)}>
                绑定证据
              </Next>
            </div>,
          ])}
      />
    </Panel>
  );
}
