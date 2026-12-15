import { useState } from "react";
import { useRouter, useLocation } from "@tanstack/react-router";
import {
  ArrowUpRight,
  ChevronRight,
  LayoutDashboard,
  List,
  ListFilter,
  CircleDashed,
  CircleCheck,
  CircleAlert,
  MessageSquare,
  Pin,
  ChevronDown,
  Plus,
  Search,
  Trees,
  X,
} from "lucide-react";
import { scopeThreadRef, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { isShownUnderParent } from "@t3tools/client-runtime/state/threads";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { useEnvironmentIdentities } from "../state/environments";
import { useDelegatedUnderParent, useProjects, useQuietThreadShells } from "../state/entities";
import { buildThreadRouteParams } from "../threadRoutes";
import { useNowMinute } from "../hooks/useNowMinute";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { SidebarInset, useSidebar } from "./ui/sidebar";
import styles from "./dispatch.module.css";
import { PullRequestGlyph } from "./pullRequest/pullRequestIcons";
import { useGT } from "gt-react";

const groups = ["Needs you", "In flight", "Pull requests", "Recent", "Settled"] as const;
function classify(t: EnvironmentThreadShell, now: number) {
  const status = resolveThreadListStatus(t);
  const open = t.pullRequests.filter(
    (p) => p.snapshot?.state === "open" || (!p.snapshot && p.watch),
  );
  const broken = open.some(
    (p) =>
      p.watch?.failedChecks.length ||
      p.snapshot?.checksState === "failing" ||
      p.watch?.conflicting ||
      p.watch?.awaitingApproval?.length,
  );
  const settled = t.settledOverride === "settled";
  const quiet = settled || (t.snoozedUntil && Date.parse(t.snoozedUntil) > now);
  if (["approval", "input", "action", "request"].includes(status)) return { lane: 0, status };
  if (quiet) return { lane: 4, status: settled ? "settled" : "snoozed" };
  if (broken || status === "failed" || status === "limited" || t.hasActionableProposedPlan)
    return { lane: 0, status: broken ? "Check PR" : t.hasActionableProposedPlan ? "Plan" : status };
  if (
    ["preparing", "working", "waiting"].includes(status) ||
    t.runningSubagentCount ||
    t.pendingBackgroundTasks.length
  )
    return { lane: 1, status: status === "ready" ? "background" : status };
  if (open.length) return { lane: 2, status: open[0]?.snapshot?.checksState ?? "open" };
  return { lane: 3, status };
}
function useDesk() {
  const now = Date.parse(useNowMinute() + "Z");
  const projects = useProjects();
  const envs = useEnvironmentIdentities();
  const threads = useQuietThreadShells();
  const underParent = useDelegatedUnderParent();
  const names = new Map(projects.map((p) => [p.environmentId + ":" + p.id, p.title]));
  const machines = new Map(envs.map((e) => [e.environmentId, e.label]));
  const rows = threads
    .filter(
      (t) =>
        !t.archivedAt &&
        !isShownUnderParent(
          { environmentId: t.environmentId, threadId: t.id },
          t.lineage,
          underParent,
        ),
    )
    .map((t) => {
      const project = names.get(t.environmentId + ":" + t.projectId) ?? "Unlisted";
      const machine = machines.get(t.environmentId) ?? t.environmentId.slice(0, 8);
      const age = Math.max(0, Math.floor((now - Date.parse(t.updatedAt)) / 60000));
      const time =
        age < 1
          ? "now"
          : age < 60
            ? age + "m"
            : age < 1440
              ? Math.floor(age / 60) + "h"
              : Math.floor(age / 1440) + "d";
      const key = t.environmentId + ":" + t.id;
      return {
        t,
        key,
        project,
        machine,
        time,
        ...classify(t, now),
        index: [
          t.title,
          project,
          machine,
          t.branch,
          t.providerInstanceId,
          ...t.pullRequests.map((p) => p.repository + " #" + p.number),
        ]
          .join(" ")
          .toLowerCase(),
      };
    })
    .sort(
      (a, b) =>
        Number(!!b.t.pinnedAt) - Number(!!a.t.pinnedAt) ||
        b.t.updatedAt.localeCompare(a.t.updatedAt),
    );
  return { rows, envs, projects };
}
type Row = ReturnType<typeof useDesk>["rows"][number];
function useOpen() {
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  return (row: Row) => {
    if (isMobile) setOpenMobile(false);
    void router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(scopeThreadRef(row.t.environmentId, row.t.id)),
    });
  };
}
function SearchBox({
  value,
  set,
  enter,
}: {
  value: string;
  set: (s: string) => void;
  enter: () => void;
}) {
  const gt = useGT();
  return (
    <div className={styles["ds-search"]}>
      <Search size={15} />
      <input
        aria-label={gt`Find threads`}
        placeholder={gt`Find threads`}
        aria-description={gt`Thread, project, branch or PR`}
        value={value}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") enter();
          if (e.key === "Escape") set("");
        }}
      />
      {value && (
        <button aria-label={gt`Clear search`} onClick={() => set("")}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
const laneIcons = [
  CircleAlert,
  CircleDashed,
  PullRequestGlyph.pullRequest,
  MessageSquare,
  CircleCheck,
];

function Entry({ row, active, onClick }: { row: Row; active: boolean; onClick: () => void }) {
  const gt = useGT();
  const { t, lane, project, machine, status, time } = row;
  const Icon = laneIcons[lane] ?? MessageSquare;
  const pr = t.pullRequests.find((p) => p.snapshot?.state === "open") ?? t.pullRequests[0];
  const context = [project === "No project" || project === "Unlisted" ? "" : project, machine]
    .filter(Boolean)
    .join(" · ");
  return (
    <button className={styles["ds-entry"]} data-lane={lane} aria-pressed={active} onClick={onClick}>
      <span className={styles["ds-title"]}>
        {t.pinnedAt && <Pin size={13} />}
        <strong>{t.title}</strong>
        <time dateTime={t.updatedAt}>{time}</time>
      </span>
      <small>
        <span className={styles["ds-state"]}>
          <Icon size={13} />
          {status}
        </span>
        <span className={styles["ds-context"]}>{context}</span>
        {!!t.runningSubagentCount && (
          <b>
            {t.runningSubagentCount} {gt`running`}
          </b>
        )}
        {pr && (
          <b>
            <PullRequestGlyph.pullRequest size={12} />#{pr.number}
          </b>
        )}
      </small>
    </button>
  );
}
export function DispatchTabs({ library, toggle }: { library: boolean; toggle: () => void }) {
  const gt = useGT();
  const router = useRouter();
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <div className={styles["ds-tabs"]}>
      <button
        onClick={() => {
          if (isMobile) setOpenMobile(false);
          void router.navigate({ to: "/dispatch" });
        }}
      >
        <LayoutDashboard size={15} />
        {gt`Dispatch`}
      </button>
      <button onClick={toggle}>
        <List size={15} />
        {library ? gt`Live queue` : gt`Library`}
      </button>
    </div>
  );
}
export function DispatchQueue() {
  const gt = useGT();
  const { rows } = useDesk();
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(12);
  const path = useLocation({ select: (l) => l.pathname });
  const open = useOpen();
  const filtered = rows.filter(
    (r) => r.index.includes(q.trim().toLowerCase()) && (q.trim() || r.lane !== 4),
  );
  const visible = groups.flatMap((_, i) => filtered.filter((r) => r.lane === i).slice(0, limit));
  return (
    <div className={styles["ds-queue"]}>
      <SearchBox
        value={q}
        set={setQ}
        enter={() => {
          if (visible[0]) open(visible[0]);
        }}
      />
      {groups.map((g, i) => {
        const list = filtered.filter((r) => r.lane === i);
        if (!list.length) return null;
        return (
          <section key={g}>
            <h3>
              {g === "Needs you" ? gt`Needs you` : g}
              <span>{list.length}</span>
            </h3>
            {list.slice(0, limit).map((r) => (
              <Entry
                key={r.key}
                row={r}
                active={path.endsWith("/" + r.t.id) && path.includes(r.t.environmentId)}
                onClick={() => open(r)}
              />
            ))}
            {list.length > limit && (
              <button className={styles["ds-more"]} onClick={() => setLimit(limit + 30)}>
                {gt`Show more`}
              </button>
            )}
          </section>
        );
      })}
      {!visible.length && (
        <p>{q ? gt`No matches` : gt`Queue clear. Open Dispatch to start a thread.`}</p>
      )}
    </div>
  );
}
export function Dispatch() {
  const gt = useGT();
  const { rows, projects, envs } = useDesk();
  const open = useOpen();
  const start = useNewThreadHandler();
  const [env, chooseEnv] = useState("");
  const [q, setQ] = useState("");
  const [lane, setLane] = useState(-1);
  const [key, select] = useState("");
  const [project, chooseProject] = useState("");
  const [limit, more] = useState(60);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const filters = ["Active", gt`Needs you`, ...groups.slice(1)];
  const scoped = rows.filter(
    (r) => (!env || r.t.environmentId === env) && r.index.includes(q.trim().toLowerCase()),
  );
  const filtered = scoped
    .filter((r) => (lane === -1 ? r.lane !== 4 : r.lane === lane))
    .sort((a, b) => a.lane - b.lane);
  const current = filtered.find((r) => r.key === key) ?? filtered[0];
  const choices = projects.filter((p) => !p.archivedAt && (!env || p.environmentId === env));
  const selected = choices.find((p) => p.environmentId + ":" + p.id === project);
  async function create() {
    if (!selected || starting) return;
    setStarting(true);
    setError("");
    try {
      if ((await start(scopeProjectRef(selected.environmentId, selected.id))) === null)
        setError(gt`Project unavailable. Check the connection.`);
    } catch {
      setError(gt`Could not open a draft. Try another project.`);
    }
    setStarting(false);
  }
  return (
    <SidebarInset className="min-w-0 h-dvh">
      <div className={styles["ds-main"]}>
        <header>
          <Trees size={25} />
          <h1>{gt`Dispatch`}</h1>
          <select
            aria-label={gt`Machine`}
            value={env}
            onChange={(e) => {
              chooseEnv(e.target.value);
              chooseProject("");
            }}
          >
            <option value="">{gt`All machines`}</option>
            {envs.map((e) => (
              <option key={e.environmentId} value={e.environmentId}>
                {e.label}
              </option>
            ))}
          </select>
        </header>
        <div className={styles["ds-launch"]}>
          <select
            aria-label={gt`Project for new thread`}
            value={project}
            onChange={(e) => chooseProject(e.target.value)}
          >
            <option value="">{gt`Choose a project…`}</option>
            {choices.map((p) => (
              <option key={p.environmentId + ":" + p.id} value={p.environmentId + ":" + p.id}>
                {p.title} · {envs.find((e) => e.environmentId === p.environmentId)?.label}
              </option>
            ))}
          </select>
          <button
            className={styles["ds-primary"]}
            disabled={!selected || starting}
            onClick={() => void create()}
          >
            <Plus size={16} />
            {gt`New thread`}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className={styles["ds-grid"]}>
          <div className={styles["ds-list"]}>
            <div className={styles["ds-tools"]}>
              <SearchBox
                value={q}
                set={(v) => {
                  setQ(v);
                  select("");
                }}
                enter={() => {
                  if (current) open(current);
                }}
              />
              <label className={styles["ds-filter"]}>
                <ListFilter size={14} />
                {filters[lane + 1]}
                <ChevronDown size={12} />
                <select
                  aria-label={gt`Filter by state`}
                  value={lane}
                  onChange={(e) => {
                    setLane(Number(e.target.value));
                    more(60);
                    select("");
                  }}
                >
                  {filters.map((g, i) => (
                    <option key={g} value={i - 1}>
                      {g} (
                      {scoped.filter((r) => (i === 0 ? r.lane !== 4 : r.lane === i - 1)).length})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {filtered.slice(0, limit).map((r) => (
              <Entry key={r.key} row={r} active={current === r} onClick={() => select(r.key)} />
            ))}
            {filtered.length > limit && (
              <button className={styles["ds-more"]} onClick={() => more(limit + 60)}>
                {gt`Show more`}
              </button>
            )}
            {!filtered.length && (
              <p>{q ? gt`No matches in this view.` : gt`Nothing here right now.`}</p>
            )}
          </div>
          {current && (
            <article key={current.key} data-lane={current.lane}>
              <small>
                <i />
                {current.status} · {current.machine}
              </small>
              <h2>{current.t.title}</h2>
              <button className={styles["ds-primary"]} onClick={() => open(current)}>
                {gt`Open conversation`} <ArrowUpRight size={16} />
              </button>
              <dl>
                {[
                  ["Project", current.project],
                  ["Branch", current.t.branch ?? "No branch"],
                  ["Provider", current.t.providerInstanceId],
                  ["Background tasks", current.t.pendingBackgroundTasks.length],
                  ["Running agents", current.t.runningSubagentCount ?? 0],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {current.t.pendingBackgroundTasks.map((task) => (
                <p key={task.taskId}>{task.description || task.kind}</p>
              ))}
              {current.t.pullRequests.map((p) => (
                <section key={p.url}>
                  <strong>
                    <PullRequestGlyph.pullRequest size={15} />
                    {p.repository} #{p.number}
                  </strong>
                  <p>{p.snapshot?.title}</p>
                  <small>
                    {[
                      p.snapshot?.state,
                      p.snapshot?.checksState,
                      p.snapshot?.reviewDecision,
                      p.watch ? "Watching" : "",
                    ]
                      .filter(Boolean)
                      .join(" · ") || gt`No check data`}
                  </small>
                  {p.watch?.failedChecks.map((check) => (
                    <p className={styles["ds-fail"]} key={check}>
                      {check}
                    </p>
                  ))}
                </section>
              ))}
              {filtered.length > 1 && (
                <button
                  className={styles["ds-more"]}
                  onClick={() =>
                    select(filtered[(filtered.indexOf(current) + 1) % filtered.length]?.key ?? "")
                  }
                >
                  {gt`Next thread`} <ChevronRight size={15} />
                </button>
              )}
            </article>
          )}
        </div>
      </div>
    </SidebarInset>
  );
}
