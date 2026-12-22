import { useEffect, useRef, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import MarkdownIt from "markdown-it";
import {
  ExternalLink,
  BookOpen,
  Workflow,
  Monitor,
  Download,
} from "lucide-react";
import { documents } from "./catalog";
import "./library.css";

const tabs = [
  ["prototype", "交互原型", Monitor],
  ["atlas", "技术图册", Workflow],
  ["docs", "项目文档", BookOpen],
] as const;
const link = (path: string, section = "") =>
  "#library?view=docs&file=" +
  path +
  (section ? "&section=" + encodeURIComponent(section) : "");
const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");

function render(source: string, file: string) {
  const md = new MarkdownIt({ html: false });
  const body = new DOMParser().parseFromString(
    md.render(source),
    "text/html",
  ).body;
  for (const a of body.querySelectorAll<HTMLAnchorElement>("a[href]")) {
    const href = a.getAttribute("href")!;
    const url = new URL(href, new URL(file, location.origin));
    const path = url.pathname.slice(1);
    if (
      url.origin !== location.origin &&
      url.origin !== "http://127.0.0.1:30004"
    ) {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      continue;
    }
    if (documents.some(([key]) => key === path))
      a.href = link(path, decodeURIComponent(url.hash.slice(1)));
    else if (path === "prototype.html")
      a.href =
        "#library?view=prototype&route=" +
        encodeURIComponent(url.hash.slice(1));
    else if (path === "docs/architecture.html") a.href = "#library?view=atlas";
    else if (
      !path ||
      ["docs/architecture.pdf", "docs/architecture.svg"].includes(path)
    )
      a.href = url.pathname + url.hash;
    else {
      a.removeAttribute("href");
      a.title = "仓库文件 · " + href;
    }
  }
  for (const h of body.querySelectorAll("h2,h3,h4"))
    h.id = "doc-" + slug(h.textContent || "");
  for (const table of body.querySelectorAll("table")) {
    const wrap = document.createElement("div");
    wrap.className = "doc-table";
    table.replaceWith(wrap);
    wrap.append(table);
  }
  return { __html: body.innerHTML };
}
let serial = 0;
function Reader({ file, section }: { file: string; section: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { data, error, refetch } = useQuery({
    queryKey: ["library", file],
    queryFn: async () => {
      const response = await fetch("/library/" + file);
      if (!response.ok) throw Error("文档读取失败");
      return response.text();
    },
  });
  const markup = useMemo(() => render(data || "", file), [file, data]);
  useEffect(() => {
    const element = ref.current;
    if (!element || !data) return;
    const diagrams = Array.from(
      element.querySelectorAll("pre > code.language-mermaid"),
    );
    if (!diagrams.length) return;
    let stopped = false;
    async function draw() {
      const { default: mermaid } = await import("mermaid");
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "neutral",
        suppressErrorRendering: true,
      });
      for (const code of diagrams) {
        if (stopped) return;
        try {
          const { svg } = await mermaid.render(
            "labChart" + ++serial,
            code.textContent || "",
          );
          if (stopped) return;
          const box = document.createElement("div");
          box.className = "doc-chart";
          box.innerHTML = svg;
          code.parentElement?.replaceWith(box);
        } catch {
          /* Keep the original diagram text readable. */
        }
      }
    }
    void draw().catch(() => {});
    return () => {
      stopped = true;
    };
  }, [data]);
  useEffect(() => {
    if (data && section)
      document.getElementById("doc-" + slug(section))?.scrollIntoView();
  }, [section, data]);
  if (error)
    return (
      <div role="alert">
        读取失败 <button onClick={() => refetch()}>重试</button>
      </div>
    );
  return data ? (
    <div ref={ref} className="doc-body" dangerouslySetInnerHTML={markup} />
  ) : (
    <p role="status">正在读取文档…</p>
  );
}

export default function Library() {
  const q = new URLSearchParams(location.hash.split("?")[1]);
  const view = tabs.find(([key]) => key === q.get("view"))?.[0] || "prototype";
  const [file, title] =
    documents.find(([key]) => key === q.get("file")) || documents[0];
  const atlas = view === "atlas",
    docs = view === "docs";
  const source = atlas
    ? "/docs/architecture.html"
    : "/?preview=1#" + (q.get("route") || "home");
  return (
    <div className="library">
      <div className="row spread">
        <h1>原型与文档</h1>
        <div className="row">
          {docs ? (
            <a href={"/library/" + file} download>
              <Download size={16} />
              下载 Markdown
            </a>
          ) : (
            <>
              {atlas ? (
                <a href="/docs/architecture.pdf" download>
                  <Download size={16} />
                  下载 PDF
                </a>
              ) : (
                <small>模拟数据 · 可检索样例，不能提交真实任务</small>
              )}
              <a href={source} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={16} />
                独立打开
              </a>
            </>
          )}
        </div>
      </div>
      <div className="library-tabs">
        {tabs.map(([key, label, Icon]) => (
          <a
            key={key}
            href={"#library?view=" + key}
            aria-current={key === view ? "page" : undefined}
          >
            <Icon size={17} />
            {label}
          </a>
        ))}
      </div>
      {docs ? (
        <div className="doc-grid">
          <div className="doc-list">
            <b>文档目录</b>
            {documents.map(([key, label]) => (
              <a
                key={key}
                aria-current={file === key ? "page" : undefined}
                href={link(key)}
              >
                {label}
              </a>
            ))}
          </div>
          <label className="doc-select">
            文档目录
            <select
              value={file}
              onChange={(e) => (location.hash = link(e.target.value))}
            >
              {documents.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="doc-paper" aria-label={title}>
            <Reader key={file} file={file} section={q.get("section") || ""} />
          </div>
        </div>
      ) : (
        <iframe
          key={source}
          title={atlas ? "技术图册" : "交互原型"}
          src={source}
          sandbox={
            atlas ? "allow-scripts allow-downloads allow-modals" : undefined
          }
        />
      )}
    </div>
  );
}
