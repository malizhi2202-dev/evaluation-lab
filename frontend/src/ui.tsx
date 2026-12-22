import { useEffect, useRef, type ReactNode } from "react";
import { X, ChevronRight } from "lucide-react";
import {
  api,
  useLab,
  useAction,
  useData,
  date,
  type Task,
  type Page,
} from "./api";
import { useState } from "react";
export type Option = string | number | [string | number, string];
export function Select({
  label,
  options,
  value,
  onChange,
  disabled = false,
}: {
  label: string;
  options: Option[];
  value: string | number;
  onChange: (s: string) => void;
  disabled?: boolean;
}) {
  return (
    <label>
      {label}
      <select
        disabled={disabled || !options.length}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.length ? (
          options.map((o) => {
            const [k, n] = Array.isArray(o) ? o : [o, o];
            return (
              <option value={k} key={k}>
                {n}
              </option>
            );
          })
        ) : (
          <option value="">暂无可选项</option>
        )}
      </select>
    </label>
  );
}
export function Title({
  title,
  desc,
  children,
}: {
  title: string;
  desc?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="heading">
      <div className="row between">
        <h1>{title}</h1>
        <div className="row">{children}</div>
      </div>
      {desc && <p>{desc}</p>}
    </div>
  );
}
export function Panel({
  title,
  action,
  children,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      {(title || action) && (
        <div className="row between panelTitle">
          <h2>{title}</h2>
          <div className="row">{action}</div>
        </div>
      )}
      {children}
    </section>
  );
}
export function Tabs({
  items,
  value,
  change,
  pills = false,
}: {
  items: Record<string, string>;
  value: string;
  change: (s: string) => void;
  pills?: boolean;
}) {
  return (
    <div className={pills ? "row pills" : "tabs"}>
      {Object.entries(items).map(([k, v]) => (
        <button key={k} aria-pressed={value === k} onClick={() => change(k)}>
          {v}
        </button>
      ))}
    </div>
  );
}
export function Table({
  headers,
  rows,
  empty = "暂无记录",
}: {
  headers: string[];
  rows: ReactNode[][];
  empty?: ReactNode;
}) {
  return rows.length ? (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell ?? "—"}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <div className="empty">{empty}</div>
  );
}
export function Cards({
  items,
  strip = false,
}: {
  items: [string, ReactNode, ReactNode?][];
  strip?: boolean;
}) {
  return (
    <div className={strip ? "strip" : "cards"}>
      {items.map(([k, n, sub]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{n}</strong>
          {sub != null && <small>{sub}</small>}
        </div>
      ))}
    </div>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <div className="row between">
        <h2>{title}</h2>
        <button className="link" aria-label="关闭" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Pager({
  offset,
  next,
  set,
  size = 30,
}: {
  offset: number;
  next?: number | null;
  set: (n: number) => void;
  size?: number;
}) {
  return (
    <div className="row pager">
      <button
        disabled={!offset}
        onClick={() => set(Math.max(0, offset - size))}
      >
        上一页
      </button>
      <small>第 {1 + Math.floor(offset / size)} 页</small>
      <button disabled={!next} onClick={() => next && set(next)}>
        下一页
      </button>
    </div>
  );
}
export const stateLabels = {
  ready: "已完成",
  queued: "排队中",
  running: "运行中",
  failed: "失败",
  cancelled: "已取消",
};
export const taskLabels = { run: "评测", publish: "发布", render: "渲染" };
export function TaskTable({ rows }: { rows: Task[] }) {
  const { fmt, version } = useLab(),
    { busy, run } = useAction();
  const [id, set] = useState(0);
  const current = rows.find((t) => t.id === id);
  const events = useData<
    Page<{ state: Task["state"]; done: number; created: string }>
  >("tasks/" + id + "/events", !!id);
  return (
    <>
      <Table
        headers={["任务", "记录版本", "配置", "进度", "状态", "操作"]}
        rows={rows.map((t) => [
          `#${t.id}　${taskLabels[t.kind]}`,
          <a href={"#corpus?view=records&version=" + t.version}>
            {version(t.version)?.name}
          </a>,
          t.kind === "render"
            ? fmt(t.id)
            : t.kind === "publish"
              ? t.params.target
              : "Q" + t.params.suite + " · " + t.params.count + " 题",
          <>
            <progress value={t.done} max={t.total} /> {t.done} / {t.total}
          </>,
          <span
            className={
              t.state === "failed" ? "bad" : t.state === "ready" ? "good" : ""
            }
          >
            {stateLabels[t.state]}
            {t.scheduled_at && t.state === "queued" && (
              <small>预约 {date(t.scheduled_at)}</small>
            )}
          </span>,
          <div className="row">
            <button className="link" onClick={() => set(t.id)}>
              详情
            </button>
            {t.state === "ready" ? (
              <a
                href={
                  t.kind === "run"
                    ? "#overview?run=" + t.id
                    : t.kind === "render"
                      ? "#corpus?view=files&version=" +
                        t.version +
                        "&snapshot=" +
                        t.id
                      : "#gateway?view=read&publication=" + t.id
                }
              >
                {t.kind === "run"
                  ? "查看报告"
                  : t.kind === "render"
                    ? "查看文件"
                    : "检索调试"}
              </a>
            ) : (
              <button
                className="link"
                disabled={busy}
                onClick={() => {
                  const retry = ["failed", "cancelled"].includes(t.state);
                  if (
                    confirm(
                      retry ? "继续处理尚未完成的条目？" : "停止继续派发任务？",
                    )
                  )
                    run(() =>
                      api(
                        "tasks/" + t.id,
                        { state: retry ? "queued" : "cancelled" },
                        "PATCH",
                      ),
                    );
                }}
              >
                {["failed", "cancelled"].includes(t.state) ? "重试" : "取消"}
              </button>
            )}
          </div>,
        ])}
      />
      {current && (
        <Dialog title={"任务 #" + id} close={() => set(0)}>
          <p className="bad">{current.error}</p>
          <pre>{JSON.stringify(current.params, null, 2)}</pre>
          <Table
            headers={["时间", "状态", "已完成"]}
            rows={(events.data?.items || []).map((e) => [
              date(e.created),
              stateLabels[e.state],
              e.done,
            ])}
          />
        </Dialog>
      )}
    </>
  );
}
export function Next({
  href,
  children,
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <a className="next" href={"#" + href}>
      {children}
      <ChevronRight size={15} />
    </a>
  );
}
