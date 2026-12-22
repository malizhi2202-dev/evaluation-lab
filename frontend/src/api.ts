import { useQuery, QueryClient } from "@tanstack/react-query";
import { createContext, useContext, useState } from "react";
export type Version = {
  id: number;
  name: string;
  domain: string;
  category: string;
  n: number;
  seed: number;
  frozen: boolean;
  created: string;
};
export type Suite = {
  id: number;
  version: number;
  angles: string[];
  n: number;
};
export type Binding = {
  id: number;
  version: number;
  suite: number;
  snapshot: number;
  eligible: number;
};
export type Agent = {
  name: string;
  instructions: string;
  publication?: number;
  fingerprint?: string;
  avatar?: string;
  description?: string;
  starters?: string;
  effort?: string;
  resources?: string[];
  skills?: number[];
  model: string;
  runtime: string;
};
export type Target = {
  name: string;
  kind: string;

  remote: boolean;
  pending?: boolean;
};
export type Metric = {
  count: number;
  mean: number;
  sum: number;
  p50: number;
  p95: number;
  p99?: number;
};
export type Scores = Record<string, Metric> & {
  attempts: number;
  successes: number;
  matched: number;
};
export type Arm = {
  k: number;
  target: string;
  publication: number;
  snapshot: number;
  version: number;
  suite: number;
};
export type Plan = {
  estimate?: {
    calls: number;
    models: number;
    retrievals: number;
    cost: number;
  };
  batch?: string;

  policy?: import("./Policy").Policy;
  limit?: number;
  kind?: "knowledge" | "memory" | "agent";
  memory?: boolean;
  agent_id?: number;
  baseline_agent_id?: number;
  baseline_agent?: Agent;
  additional?: { publication: number; target: string }[];
  arms: Arm[];
  name?: string;
  agent: Agent | null;
  suite: number;
  count: number;
  all: number;
  eligible: number;
  repeat: number;
  calls: number;
};
export type Task = {
  scheduled_at?: string | null;
  id: number;
  kind: "render" | "publish" | "run";
  version: number;
  state: "ready" | "queued" | "running" | "cancelled" | "failed";
  params: Plan & {
    formats: string[];
    target: string;
    binding: number;
    snapshot: number;
    mode: string;
  };
  done: number;
  total: number;
  result: {
    interval?: {
      records: number;
      lower?: number;
      upper?: number;
      excludes_zero?: boolean;
    };
    throughput?: {
      attempts: number;
      seconds: number;
      concurrency: number;
      per_second: number;
    };
    acceptance?: {
      passed: boolean;
      score: number | null;
      p95: number | null;
      paired: number;
    };
    arms: Scores[];
    checked?: number;
  } | null;
  created: string;
  updated: string;
  error: string | null;
};
export type State = {
  probes: {
    target: string;
    elapsed_ms: number;
    ok: boolean;
    checked: string;
  }[];
  catalog: { domain: string; specs: string[][]; memory: boolean }[];
  versions: Version[];
  suites: Suite[];
  bindings: Binding[];
  agents: { id: number; config: Agent }[];
  targets: Target[];

  plans: { hash: string; version: number; params: Plan; created: string }[];
  extensions: {
    id: number;
    name: string;
    kind: "skill" | "mcp";
    content: string;
  }[];
  tasks: Task[];
};
export type Pair = { seq: number; pos: number; rep: number; arms: Trace[] };
export type Trace = {
  qid: string;
  prompt: string;
  gold: string;
  answer?: string;
  hits?: Hit[];
  error?: string;
  rank?: number;
  [key: string]: unknown;
};
export type Hit = {
  seq: number;
  score: number;
  content: string;
  chunk_id?: string;
};
export type Fact = {
  seq: number;
  body: { key: string; subject: string; fields: string[][]; data: unknown };
};
export type Question = {
  id: string;
  prompt: string;
  answer: string;
  requires: string[];
  seq: number;
};
export type Member = {
  seq: number;
  ext: string;
  bytes: number;
  checked: boolean;
  snapshot: number;
  version: number;
  fields: Record<string, unknown>;
};
export type Page<T> = { items: T[]; next: number | null };
export const preview =
  new URLSearchParams(location.search).get("preview") === "1";
export function fileUrl(snapshot: number, seq: number) {
  return preview ? undefined : "/api/v1/files/" + snapshot + "/" + seq;
}
export const client = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 1200 },
  },
});
export async function api<T>(
  path: string,
  body?: unknown,
  method: "POST" | "PATCH" | "PUT" = "POST",
): Promise<T> {
  if (preview) {
    return (await import("./demo")).readDemo(path, body) as T;
  }
  const r = await fetch(
    "/api/v1/" + path,
    body === undefined
      ? {}
      : {
          method,
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": crypto.randomUUID(),
          },
          body: JSON.stringify(body),
        },
  );
  const txt = await r.text();
  if (!r.ok) {
    let error = "";
    try {
      error = JSON.parse(txt).error;
    } catch {
      error =
        r.status >= 500 ? "服务暂时不可用，请稍后重试" : txt.slice(0, 150);
    }
    throw Error(error || "请求失败 " + r.status);
  }
  return JSON.parse(txt);
}
export function useData<T>(path: string, enabled = true) {
  return useQuery({
    queryKey: ["read", path],
    queryFn: () => api<T>(path),
    enabled,
  });
}
export const Context = createContext<{
  db: State;
  page: string;
  q: URLSearchParams;
  notify: (v: string) => void;
}>(null!);
export function useLab() {
  const ctx = useContext(Context),
    db = ctx.db;
  const task = (id: number) => db.tasks.find((x) => x.id === id);
  const version = (id: number) => db.versions.find((x) => x.id === id);
  const fmt = (id: number) =>
    task(id)?.params.formats?.join(" / ").toUpperCase() || "—";
  const pubName = (p: Task) =>
    `P${p.id} · ${p.params.target} / ${fmt(p.params.snapshot)} · Q${db.bindings.find((b) => b.id === p.params.binding)?.suite}`;
  const publications = db.tasks.filter(
    (t) => t.kind === "publish" && t.state === "ready",
  );
  const runs = db.tasks.filter(
    (t) => t.kind === "run" && t.state === "ready" && t.result?.arms,
  );
  const isMemory = (p: Task) =>
    p.params.memory ??
    db.targets
      .find((t) => t.name === p.params.target)
      ?.kind.startsWith("memory") ??
    false;
  const runKind = (t: Task) =>
    t.params.kind ||
    (t.params.agent
      ? "agent"
      : db.targets
            .find((x) => x.name === t.params.arms[1].target)
            ?.kind.startsWith("memory")
        ? "memory"
        : "knowledge");
  const resources = (a: Agent) =>
    a.resources ??
    db.tasks.filter((t) => t.id === a.publication).map((t) => t.params.target);
  const title = (t: Task) =>
    `#${t.id} · ${t.params.name || version(t.version)?.name || "实验"}`;
  return {
    ...ctx,
    task,
    version,
    isMemory,
    runKind,
    resources,
    pubName,
    publications,
    runs,
    fmt,
    title,
  };
}
export function useAction() {
  const { notify } = useLab();
  const [busy, set] = useState(false);
  const run = async (fn: () => Promise<unknown>, success = "") => {
    if (busy) return;
    set(true);
    try {
      await fn();
      if (success) notify(success);
      await client.invalidateQueries();
    } catch (e) {
      notify(e instanceof Error ? e.message : "操作失败");
      await client.invalidateQueries({ queryKey: ["state"] });
    } finally {
      set(false);
    }
  };
  return { run, busy };
}
export async function afterWrite(route: string) {
  await client.invalidateQueries({ queryKey: ["state"] });
  go(route);
}
export const go = (route: string) => {
  location.hash = route;
};
export const num = (n: number) => n.toLocaleString("zh-CN");
export const date = (s: string) =>
  new Date(s).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const download = (name: string, object: unknown) => {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(object, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};
export async function fetchPages<T>(path: string) {
  let offset: number | null = 0;
  const rows: T[] = [];
  while (offset != null) {
    const response: Page<T> = await api<Page<T>>(
      path + "?offset=" + offset + "&limit=500",
    );
    rows.push(...response.items);
    offset = response.next;
  }
  return rows;
}
