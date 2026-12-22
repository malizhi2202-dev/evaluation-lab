import { preview } from "./api";
import { Switcher, resumeLink } from "./Policy";
import { Dialog } from "./ui";
import { createPortal } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  Settings2,
  BookOpen,
  PanelsTopLeft,
  Network,
  ScrollText,
  ClipboardList,
  ChartNoAxesCombined as Trend,
  House,
  Server,
  Layers,
  Plug,
  Cable,
  Database,
  Bookmark,
  ChartColumn,
  Route,
  ChartNoAxesCombined,
  DatabaseZap,
  Boxes,
  PlayCircle,
  FlaskConical,
  Activity,
  Plus,
  ChevronDown,
  RefreshCw,
  type LucideIcon,
} from "lucide-react";
import { api, client, Context, type State } from "./api";
import { Corpus } from "./Corpus";
import {
  Runtime,
  Extensions,
  Adapters,
  Agents,
  AgentForm,
  Gateway,
  Registry,
  Health,
} from "./Connections";
import {
  Home,
  Probe,
  Experiment,
  Automation,
  Jobs,
  Tasks,
  Plans,
} from "./Experiments";
import { Overview, TracePage, Regression } from "./Analytics";
import "./main.css";
type NavItem = [string, string, LucideIcon];
const groups: [string, NavItem[]][] = [
  [
    "",
    [
      ["home", "评测首页", House],
      ["library", "原型与文档", PanelsTopLeft],
    ],
  ],
  [
    "运行环境",
    [
      ["runtimes", "运行时发现", Server],

      ["agents", "我的 Agent", Layers],
    ],
  ],
  [
    "组件管理",
    [
      ["registry", "知识库与记忆库", Plug],
      ["mcp", "MCP 工具", Network],
      ["skills", "Skills", BookOpen],
      ["adapters", "适配器管理", Settings2],
    ],
  ],
  [
    "数据准备",
    [
      ["corpus", "数据集中心", DatabaseZap],
      ["gateway", "数据分发", Cable],
    ],
  ],
  [
    "评测中心",
    [
      ["knowledge", "知识库评测", Database],
      ["memory", "记忆库评测", Bookmark],
      ["experiment", "Agent 评测", Boxes],
      ["plans", "实验方案", ClipboardList],
      ["automation", "自动评测", PlayCircle],
      ["jobs", "实验管理", FlaskConical],
    ],
  ],
  [
    "分析中心",
    [
      ["overview", "收益分析", ChartColumn],
      ["datasets", "数据集对比", Trend],
      ["results", "链路追踪", Route],
    ],
  ],
  [
    "监控中心",
    [
      ["health", "实例监控", Activity],
      ["regression", "回归与告警", ChartNoAxesCombined],
    ],
  ],
  ["", [["tasks", "任务中心", ScrollText]]],
];
const Library = lazy(() => import("./LibraryPage"));
const pages: Record<string, () => React.JSX.Element> = {
  home: Home,
  library: () => <Library />,
  corpus: Corpus,
  runtimes: Runtime,

  agents: Agents,
  "create-agent": AgentForm,
  registry: Registry,
  adapters: Adapters,
  mcp: Extensions,
  skills: Extensions,
  gateway: Gateway,
  health: Health,
  knowledge: Probe,
  memory: Probe,
  experiment: Experiment,
  bindings: Experiment,
  plans: Plans,
  automation: Automation,
  jobs: Jobs,
  tasks: Tasks,
  overview: Overview,
  datasets: TracePage,
  results: TracePage,
  regression: Regression,
  compare: Probe,
  agent: Overview,
};
const subscribe = (callback: () => void) => {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
};
function App() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  const [route, query] = hash.slice(1).split("?"),
    q = new URLSearchParams(query);
  const redirect =
    route === "models" ||
    (route === "registry" && q.get("kind") === "runtime") ||
    (route === "runtimes" && q.has("register"))
      ? "runtimes"
      : route === "jobs" && q.get("view") === "tasks"
        ? "tasks"
        : route === "automation" && (q.has("copy") || q.has("agent"))
          ? "plans"
          : route === "gateway" && q.get("view") === "catalog"
            ? "adapters"
            : route === "results" &&
                ["groups", "datasets"].includes(q.get("view") || "")
              ? "datasets"
              : "";
  useEffect(() => {
    if (redirect) {
      const params = new URLSearchParams(query);
      if (redirect === "runtimes") {
        params.delete("kind");
        params.delete("register");
      }
      location.replace("#" + redirect + (params.size ? "?" + params : ""));
    }
  }, [redirect, query]);
  const page =
      preview && route === "library"
        ? "home"
        : redirect || (Object.hasOwn(pages, route) ? route : "home"),
    Page = pages[page];
  const active =
    (
      {
        "create-agent": "agents",
        bindings: "experiment",
        compare: "knowledge",
        agent: "overview",
      } as Record<string, string>
    )[page] || page;
  const name = groups.flatMap((x) => x[1]).find((x) => x[0] === active)![1];
  const [newRun, choose] = useState(false);
  const [msg, notify] = useState(""),
    [menu, show] = useState(false);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => notify(""), 5000);
    return () => clearTimeout(t);
  }, [msg]);
  useEffect(() => {
    if (new URLSearchParams(hash.split("?")[1]).has("run"))
      void client.invalidateQueries({ queryKey: ["state"] });
    document.title = name + " · 衡量实验室";
    window.scrollTo(0, 0);
    show(false);
    choose(false);
    document
      .querySelector("aside [aria-current]")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [hash, name]);
  const {
    data: db,
    isError,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ["state"],
    queryFn: () => api<State>("workspace"),
    enabled: page !== "library",
    refetchInterval: preview
      ? false
      : (q) =>
          q.state.data?.tasks.some((t) =>
            ["queued", "running"].includes(t.state),
          )
            ? 1400
            : 30000,
  });
  return (
    <>
      <aside>
        <a href="#home" className="brand">
          <img src="/logo.svg" width="35" height="38" alt="" />
          <div>
            衡量实验室<small>AI 方案对比</small>
          </div>
        </a>
        {groups.map(([label, items], i) => (
          <div className="navgroup" key={i}>
            {label && <small>{label}</small>}
            {items
              .filter(([key]) => !preview || key !== "library")
              .map(([key, title, Icon]) => (
                <a
                  key={key}
                  href={"#" + key}
                  onClick={(e) => {
                    if (
                      !e.ctrlKey &&
                      !e.metaKey &&
                      !e.shiftKey &&
                      !e.altKey &&
                      resumeLink(key) !== "#" + key
                    ) {
                      e.preventDefault();
                      location.hash = resumeLink(key);
                    }
                  }}
                  aria-current={active === key ? "page" : undefined}
                >
                  <Icon size={18} />
                  {title}
                </a>
              ))}
          </div>
        ))}
      </aside>
      <main>
        <header>
          <div>
            <span className="crumb">评测空间　 /　</span>
            <b>{name}</b>
          </div>
          <div className="row">
            <button
              className="source"
              onClick={() => show(!menu)}
              aria-expanded={menu}
            >
              <Database size={16} />
              {preview ? "只读原型" : "本地工作区"}
              <ChevronDown size={14} />
            </button>
            <button className="primary" onClick={() => choose(true)}>
              <Plus size={17} />
              新建实验
            </button>
            {newRun && (
              <Dialog title="选择评测目标" close={() => choose(false)}>
                <div className="steps">
                  {[
                    ["knowledge", "知识库", "比较资料版本和检索排名"],
                    ["memory", "记忆库", "按用户验证记忆召回"],
                    ["experiment", "Agent", "对比回答质量、用时和 Token"],
                  ].map(([key, label, desc]) => (
                    <a key={key} href={"#" + key + "?new=" + Date.now()}>
                      <b>{label}</b>
                      <p>{desc} →</p>
                    </a>
                  ))}
                </div>
                <a href="#plans" onClick={() => choose(false)}>
                  从已保存的实验方案开始 →
                </a>
              </Dialog>
            )}
          </div>
          {menu && (
            <div className="menu">
              <b>{preview ? "演示数据 · 不连接正式工作区" : "本地工作区"}</b>
              <p>
                {preview ? "样例节选" : "PostgreSQL 持久化"} ·{" "}
                {db?.versions.length ?? 0} 个记录版本
              </p>
              <button
                onClick={() => {
                  void refetch();
                  show(false);
                }}
              >
                <RefreshCw size={15} />
                {preview ? "刷新样例" : "刷新工作区"}
              </button>
            </div>
          )}
        </header>
        <article>
          {isError && page !== "library" && (
            <div role="alert" className="warning">
              服务连接失败，当前数据可能已过期。{" "}
              <button onClick={() => refetch()}>重新连接</button>
            </div>
          )}
          {page === "library" ? (
            <Suspense fallback={<p>正在打开项目资料…</p>}>
              <Page />
            </Suspense>
          ) : db ? (
            <Context.Provider value={{ db, page, q, notify }}>
              <Switcher />
              <Page
                key={
                  hash +
                  String(
                    db.versions.find((v) => v.id === Number(q.get("version")))
                      ?.id,
                  )
                }
              />
            </Context.Provider>
          ) : isFetching ? (
            <section className="panel" role="status">
              正在连接工作区…
            </section>
          ) : null}
        </article>
      </main>
      {msg &&
        createPortal(
          <div role="status" className="toast">
            {msg}
          </div>,
          document.querySelector("dialog[open]") || document.body,
        )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <App />
  </QueryClientProvider>,
);
