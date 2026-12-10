import { useEffect, useMemo, useState, type ReactNode } from "react";
import { todayYMD } from "../../core/dates";
import { buildIndex } from "../../core/v9/derive";
import { newProject } from "../../core/v9/model9";
import { upsertProject } from "../../core/v9/ops";
import { activeProjects } from "../select";
import { useApp9, useSession9, type Panel9 } from "../app/context9";
import { useV2 } from "../store9";
import { AddTaskSheet } from "./AddTaskSheet";
import { NextUpCard } from "./cards/NextUpCard";
import { ScheduleSheet } from "./cards/ScheduleSheet";
import { MobileContext, useMobile, type Overlay } from "./context";
import { DetailSheet } from "./detail/DetailSheet";
import { Calendar } from "./pages/Calendar";
import { Capture } from "./pages/Capture";
import { Plan } from "./pages/Plan";
import { Projects } from "./pages/Projects";
import { ProjectList } from "./pages/ProjectList";
import { Today } from "./pages/Today";
import { ChoiceList } from "./ui/FieldSheet";
import { Sheet } from "./ui/Sheet";
import "./m.css";

type Tab = "今天" | "日历" | "规划" | "项目";
const icons: Record<Tab, ReactNode> = {
  今天: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  日历: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M3 10h18M8 3v4m8-4v4" /></>,
  规划: <><path d="M9 6h12M9 12h12M9 18h12M4 6h.1M4 12h.1M4 18h.1" /></>,
  项目: <path d="M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
};

export function MobileShell() {
  const data = useV2(s => s.data);
  const nowAt = useV2(s => s.now);
  const open = useV2(s => s.openTask);
  const openId = useV2(s => s.openTaskId);
  const nextUp = useV2(s => s.nextUp);
  const closeNext = useV2(s => s.closeNext);
  const toast = useV2(s => s.toast);
  const clearToast = useV2(s => s.clearToast);
  const undo = useV2(s => s.undo);
  const redo = useV2(s => s.redo);
  const [tab, selectTab] = useState<Tab>("今天");
  const [projectId, setProject] = useState<string>();
  const [capture, setCapture] = useState(false);
  const [overlay, show] = useState<Overlay>();
  const [clock, setClock] = useState(nowAt);
  const index = useMemo(() => buildIndex(data), [data]);
  const today = todayYMD(clock);
  const project = data.projects.find(item => item.id === projectId);
  const task = openId && index.byId.get(openId);
  const done = nextUp && index.byId.get(nextUp.doneId);
  const nextTasks = nextUp?.ids.flatMap(id => { const item = index.byId.get(id); return item ? [item] : []; }) ?? [];
  const close = () => show(undefined);
  useEffect(() => {
    const interval = setInterval(() => setClock(nowAt()), 30_000);
    return () => clearInterval(interval);
  }, [nowAt]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(clearToast, 3000);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || (event.target as Element)?.closest?.("input,textarea")) return;
      if (event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
    };
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [undo, redo]);
  const navigation = (target: Tab) => <button key={target} type="button" aria-current={tab === target ? "page" : undefined}
    onClick={() => { selectTab(target); setProject(undefined); setCapture(false); }}>
    <svg viewBox="0 0 24 24" aria-hidden="true">{icons[target]}</svg><span>{target}</span>
  </button>;
  return <MobileContext.Provider value={{ index, today, now: clock, show, account: () => show({ kind: "account" }) }}>
    <div className="m-shell">
      {tab === "今天" && <Today />}
      {tab === "日历" && <Calendar />}
      {tab === "规划" && (capture ? <Capture back={() => setCapture(false)} /> : <Plan openCapture={() => setCapture(true)} />)}
      {tab === "项目" && (project ? <ProjectList key={project.id} project={project} back={() => setProject(undefined)} /> :
        <Projects open={setProject} />)}
      <nav className="m-nav">
        {navigation("今天")}{navigation("日历")}
        <button type="button" aria-label="添加任务" className="m-nav-plus" onClick={() => show({ kind: "add", initial: {
          ...(tab === "今天" ? { scheduledOn: today } : {}), ...(tab === "项目" && project ? { projectId: project.id } : {}),
        } })}>＋</button>{navigation("规划")}{navigation("项目")}
      </nav>
      {task && index.isAlive(task) && <DetailSheet key={task.id} task={task} close={() => open()} />}
      {done && nextTasks.length > 0 && <NextUpCard key={done.id} done={done} tasks={nextTasks} close={() => closeNext()} />}
      {overlay && <OverlayPanel key={overlay.kind} overlay={overlay} close={close} />}
      {toast && <div role="status" className="m-toast">{toast.text}{toast.undo && <button onClick={undo}>撤销</button>}</div>}
    </div>
  </MobileContext.Provider>;
}

function OverlayPanel({ overlay, close }: { overlay: Overlay; close(): void }) {
  const data = useV2(s => s.data);
  const change = useV2(s => s.change);
  const notify = useV2(s => s.notify);
  const update = useV2(s => s.updateTask);
  const drop = useV2(s => s.drop);
  const remove = useV2(s => s.softDelete);
  const { show, index } = useMobile();
  const [name, setName] = useState("");
  const [color, setColor] = useState("var(--p0)");
  if (overlay.kind === "schedule") return <ScheduleSheet task={overlay.task} save={overlay.save} close={close} />;
  if (overlay.kind === "add") return <AddTaskSheet initial={overlay.initial} close={close} />;
  if (overlay.kind === "account") return <AccountSheet close={close} />;
  if (overlay.kind === "project") return <Sheet title="添加项目" close={close} footer={
    <button className="m-primary" disabled={!name.trim() || data.projects.some(item => item.name.toLowerCase() === name.trim().toLowerCase())}
      onClick={() => {
        if (change((current, ctx) => upsertProject(current, { ...newProject(name.trim(), color, ctx.now), order: current.projects.length }, ctx))) close();
      }}>添加项目</button>}>
    <input className="m-input" aria-label="项目" placeholder="项目" autoFocus value={name} onChange={event => setName(event.target.value)} />
    <div className="m-colors">{[0, 1, 2, 3, 4].map(i => {
      const option = `var(--p${i})`;
      return <button key={option} type="button" aria-label={String(i + 1)} aria-pressed={color === option}
        onClick={() => setColor(option)} style={{ background: option }}>{color === option ? "✓" : ""}</button>;
    })}</div>
  </Sheet>;
  if (!("task" in overlay)) return null;
  const { task } = overlay;
  if (overlay.kind === "move") return <Sheet title="移到项目…" close={close}><ChoiceList options={activeProjects(data)
    .map(project => ({ id: project.id, title: project.name, color: project.color }))}
    select={id => { update(task.id, { projectId: id }); close(); }} /></Sheet>;
  const actions = [
    { title: "安排…", run: () => show({ kind: "schedule", task }) },
    { title: "放回规划", run: () => { update(task.id, { scheduledOn: null, scheduledTime: null }); close(); } },
    ...(!index.parents.has(task.id) ? [{ title: "移到项目…", run: () => show({ kind: "move", task }) }] : []),
    { title: "放弃", run: () => { drop(task.id); close(); } },
    { title: "删除", run: () => { remove(task.id); close(); } },
  ];
  return <Sheet title={task.title} close={close}>
    <ChoiceList options={actions.map(item => ({ id: item.title, title: item.title }))}
      select={id => actions.find(item => item.title === id)?.run()} />
  </Sheet>;
}

/** 右上头像 → 设置 · 回收站 · 反馈 · 退出登录（未登录时是「登录」），与电脑头像菜单相同 */
function AccountSheet({ close }: { close(): void }) {
  const app = useApp9();
  const session = useSession9(app);
  const notify = useV2(s => s.notify);
  const items = [{ id: "settings", title: "设置" }, { id: "trash", title: "回收站" }, { id: "feedback", title: "反馈" },
    session ? { id: "signout", title: "退出登录" } : { id: "login", title: "登录" }];
  return <Sheet label="设置" close={close}>
    <ChoiceList options={items} select={id => {
      close();
      if (!app) { notify("开发中"); return; }
      if (id === "signout") void app.account.signOut();
      else app.open(id as Panel9);
    }} />
  </Sheet>;
}
