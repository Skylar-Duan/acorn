import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { CalendarPage } from "./calendar/CalendarPage";
import { BatchBar } from "./select/BatchBar";
import { visibleTaskIds } from "./select/Selection";
import { SearchLayer } from "./search/SearchLayer";
import icon from "../assets/app-icon.svg";
import { pad2, todayYMD } from "../core/dates";
import { buildIndex } from "../core/v9/derive";
import type { Task9 } from "../core/v9/model9";
import { restore } from "../core/v9/ops";
import { Detail } from "./detail/Detail";
import { Capture } from "./pages/Capture";
import { Plan } from "./pages/Plan";
import { Today } from "./pages/Today";
import { needsAction } from "./needs";
import { ProjectPage } from "./project/ProjectPage";
import { activeProjects, capture, plan, todayLists } from "./select";
import { projectRoots, unfinished } from "./selectProject";
import { useV2 } from "./store9";
import { useApp9 } from "./app/context9";
import { AvatarMenu } from "./app/Panels9";
import { AddTask } from "./ui/AddTask";
import { NextUp } from "./ui/NextUp";
import { DatePicker } from "./ui/Picker";
import { ProjectPicker } from "./ui/ProjectPicker";
import { clampPosition, ProjectDot, V2Actions } from "./ui/Row";

const NAV = [
  { id: "today", label: "今天", path: "M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" },
  { id: "calendar", label: "日历", path: "M3.5 10h17M8 3v4M16 3v4" },
  { id: "plan", label: "规划", path: "M9 6h11M9 12h11M9 18h11" },
  { id: "capture", label: "随手记", path: "M3.5 13.5 6 5.5h12l2.5 8v5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5zM3.5 13.5H8l1.5 2.5h5l1.5-2.5h4.5" },
] as const;

export function Shell() {
  const data = useV2(s => s.data);
  const page = useV2(s => s.view.page);
  const navigate = useV2(s => s.navigate);
  const openTaskId = useV2(s => s.openTaskId);
  const openTask = useV2(s => s.openTask);
  const addTask = useV2(s => s.addTask);
  const openAdd = useV2(s => s.openAdd);
  const changeDraft = useV2(s => s.changeDraft);
  const toast = useV2(s => s.toast);
  const clearToast = useV2(s => s.clearToast);
  const undo = useV2(s => s.undo);
  const redo = useV2(s => s.redo);
  const update = useV2(s => s.updateTask);
  const drop = useV2(s => s.drop);
  const remove = useV2(s => s.softDelete);
  const change = useV2(s => s.change);
  const notify = useV2(s => s.notify);
  const selection = useV2(s => s.selection);
  const selectTasks = useV2(s => s.selectTasks);
  const [search, setSearch] = useState(false);
  const app = useApp9();
  const [avatarMenu, setAvatarMenu] = useState(false);
  const [batchMenu, setBatchMenu] = useState<{ x: number; y: number }>();
  const dismissed = useV2(s => s.prefs.dismissed);
  const [, tick] = useState(0);
  const readClock = useV2(s => s.now);
  const now = readClock();
  const main = useRef<HTMLElement>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number; projects?: boolean }>();
  const [picker, setPicker] = useState<{ id: string; saved?: () => void }>();
  const today = todayYMD(now);
  const index = useMemo(() => buildIndex(data), [data]);
  const projects = useMemo(() => activeProjects(data), [data]);
  const planning = useMemo(() => plan(data, index), [data, index]);
  const notes = useMemo(() => capture(data, index), [data, index]);
  const lists = todayLists(data, today, index);
  const needs = needsAction(data, today, now, dismissed, index);
  // 今天的数字只算日程 + 待办；需要处理是建议，不该让「做完一件、数字反而变大」
  const count = new Set([...lists.todo, ...lists.schedule].map(t => t.id)).size;
  const counts = { today: count, calendar: undefined, plan: planning.length, capture: notes.length };
  const activeTask = openTaskId && index.byId.get(openTaskId);
  const projectCounts = useMemo(() => new Map(projects.map(p =>
    [p.id, projectRoots(p.id, index).filter(unfinished).length])), [projects, index]);
  const project = typeof page === "object" ? projects.find(p => p.id === page.project) : undefined;
  const picked = picker && index.byId.get(picker.id);
  const menuTask = menu && index.byId.get(menu.id);
  const me = data.people.find(p => p.id === "me")?.name ?? "我";

  useEffect(() => {
    const interval = window.setInterval(() => tick(value => value + 1), 15_000);
    return () => clearInterval(interval);
  }, []);
  useEffect(() => {
    if (!selection.ids.length || !main.current) return;
    const container = main.current;
    const reconcile = () => {
      const visible = new Set(visibleTaskIds(container));
      const ids = selection.ids.filter(id => {
        const task = index.byId.get(id);
        return visible.has(id) && task && index.isAlive(task);
      });
      if (ids.length !== selection.ids.length) selectTasks(ids, ids.includes(selection.anchor ?? "") ? selection.anchor : undefined);
    };
    const observer = new MutationObserver(reconcile);
    observer.observe(container, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-task"] });
    reconcile();
    return () => observer.disconnect();
  }, [index, selection, selectTasks]);
  useEffect(() => { setBatchMenu(undefined); }, [page]);
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const command = e.ctrlKey || e.metaKey;
      if (command && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!addTask && !picker && !document.querySelector("[data-batch-popup]")) {
          setMenu(undefined);
          setBatchMenu(undefined);
          setSearch(true);
        }
        return;
      }
      if (search) return;
      if (e.key === "Escape") {
        if (picker) setPicker(undefined);
        else if (menu) setMenu(undefined);
        else if (addTask) changeDraft();
        else if (batchMenu) setBatchMenu(undefined);
        else if (selection.ids.length) selectTasks([]);
        else if (openTaskId) openTask();
      }
      if (e.ctrlKey && e.key.toLowerCase() === "n") {
        e.preventDefault();
        if (!picker) { setMenu(undefined); openAdd(today); }
      }
      const target = e.target;
      const editing = target instanceof HTMLElement &&
        (target.matches("input, textarea, select") || target.isContentEditable);
      if (openTaskId && !picker && !menu && !addTask && !editing && !e.ctrlKey &&
        (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        const rows = Array.from(main.current?.querySelectorAll<HTMLElement>("[data-task]") ?? []);
        const ids = [...new Set(rows.map(row => row.dataset.task!))];
        const anchor = [openTaskId, ...index.ancestors(openTaskId).map(t => t.id)].find(id => ids.includes(id));
        const next = anchor ? ids[ids.indexOf(anchor) + (e.key === "ArrowUp" ? -1 : 1)]
          : e.key === "ArrowUp" ? ids[ids.length - 1] : ids[0];
        if (next) { e.preventDefault(); openTask(next); }
      }
      if (!command || addTask || picker || editing || document.querySelector("[data-batch-popup]")) return;
      if (e.key.toLowerCase() === "a" && main.current) {
        const ids = visibleTaskIds(main.current);
        if (ids.length) { e.preventDefault(); selectTasks(ids, ids[0]); }
      }
      if (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y") {
        e.preventDefault();
        if (e.shiftKey || e.key.toLowerCase() === "y") redo();
        else undo();
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [addTask, changeDraft, index, menu, openAdd, openTask, openTaskId, picker, redo, today, undo, search, batchMenu, selection, selectTasks]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(clearToast, 5500);
    return () => clearTimeout(timer);
  }, [toast, clearToast]);

  function taskClick(id: string, event: MouseEvent) {
    const container = main.current;
    if (!container?.contains(event.currentTarget) || !(event.ctrlKey || event.metaKey || event.shiftKey)) {
      setBatchMenu(undefined);
      openTask(id);
      return;
    }
    const visible = visibleTaskIds(container);
    const anchor = selection.anchor ?? id;
    const start = visible.indexOf(anchor);
    const end = visible.indexOf(id);
    if (event.shiftKey && start >= 0 && end >= 0) {
      selectTasks(visible.slice(Math.min(start, end), Math.max(start, end) + 1), anchor);
    } else {
      selectTasks(selection.ids.includes(id) ? selection.ids.filter(value => value !== id) : [...selection.ids, id], id);
    }
  }

  function schedule(task: Task9, saved?: () => void) {
    setMenu(undefined);
    setPicker({ id: task.id, saved });
  }
  return <V2Actions.Provider value={{
    schedule, taskClick, contextMenu: (task, x, y) => {
      if (selection.ids.includes(task.id)) { setMenu(undefined); setBatchMenu({ x, y }); }
      else { setBatchMenu(undefined); setMenu({ id: task.id, x, y }); }
    },
  }}>
    <div className="v2-win">
      <aside className="v2-side">
        <div className="v2-brand"><img src={icon} alt="" />橡果</div>
        <button type="button" className="v2-add" onClick={() => openAdd(today)}>＋ 添加任务</button>
        <button type="button" className="v2-search-trigger" onClick={() => setSearch(true)}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="5.5" /><path d="m15 15 5 5" />
          </svg>
          搜索 <kbd>Ctrl K</kbd>
        </button>
        <nav className="v2-nav" aria-label="导航">
          {NAV.map(({ id, label, path }) => <button type="button" key={id} aria-current={page === id ? "page" : undefined}
            onClick={() => navigate(id)}>
            <svg className="v2-ic" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {id === "today" && <circle cx="12" cy="12" r="4" />}
              {id === "calendar" && <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />}
              {id === "plan" && [6, 12, 18].map(y => <circle key={y} cx="4.5" cy={y} r="1.3" />)}
              <path d={path} />
            </svg>
            {label}{counts[id] !== undefined && <span className="v2-nav-count">{counts[id]}</span>}
          </button>)}
        </nav>
        <h2>项目</h2>
        <nav className="v2-nav v2-project-nav" aria-label="项目">
          {projects.map(p => <button type="button" key={p.id} aria-current={p.id === project?.id ? "page" : undefined}
            onClick={() => navigate({ project: p.id })}>
            <ProjectDot project={p} /><span className="v2-side-name">{p.name}</span>
            <span className="v2-nav-count">{projectCounts.get(p.id)}</span>
          </button>)}
        </nav>
        <button type="button" className="v2-foot" aria-haspopup="menu" aria-expanded={avatarMenu}
          onClick={() => app ? setAvatarMenu(!avatarMenu) : notify("开发中")}><span className="v2-av">{Array.from(me)[0]}</span>{me}</button>
        {avatarMenu && <AvatarMenu onClose={() => setAvatarMenu(false)} />}
      </aside>
      <main className="v2-main" ref={main}>
        {page === "today" && <Today {...{ index, today, lists, needs, count }} clock={pad2(now.getHours()) + ":" + pad2(now.getMinutes())} />}
        {page === "plan" && <Plan {...{ today, index, projects }} rows={planning} />}
        {page === "capture" && <Capture {...{ today, index, projects }} rows={notes} />}
        {project && <ProjectPage key={project.id} {...{ project, index, today }} />}
        {page === "calendar" && <CalendarPage {...{ index, today, now, planning }}
          modal={!!(addTask || picker || menu || search || batchMenu)} />}
        {selection.ids.length > 0 && <BatchBar today={today} menu={batchMenu} closeMenu={() => setBatchMenu(undefined)} />}
        {search && <SearchLayer index={index} close={() => setSearch(false)} />}
        <NextUp {...{ today, index }} picking={!!picker} />
        {addTask && <AddTask {...{ index, today }} />}
        {picked && <div className="v2-layer v2-schedule-layer"
          onMouseDown={e => { if (e.target === e.currentTarget) setPicker(undefined); }}>
          <div role="dialog" aria-modal="true" aria-label="安排">
            <DatePicker key={picked.id} today={today} date={picked.scheduledOn} time={picked.scheduledTime} withTime
              close={() => setPicker(undefined)} onPick={(scheduledOn, scheduledTime) => {
                const patch = { scheduledOn, scheduledTime: scheduledTime ?? null };
                if (update(picked.id, patch) || (picked.scheduledOn === scheduledOn && picked.scheduledTime === scheduledTime)) {
                  picker?.saved?.();
                }
                setPicker(undefined);
              }} />
          </div>
        </div>}
      </main>
      {activeTask && index.isAlive(activeTask) && <Detail task={activeTask} {...{ index, today }} />}
      {menu && menuTask && <div className="v2-menu-layer" onMouseDown={() => setMenu(undefined)} onContextMenu={e => {
        e.preventDefault(); setMenu(undefined);
      }}>
        <div className="v2-menu" style={clampPosition(menu.x, menu.y)}
          onMouseDown={e => e.stopPropagation()}>
          {menu.projects ? <ProjectPicker task={menuTask} close={() => setMenu(undefined)} /> :
          <div className="v2-picker v2-choice">
          <button type="button" onClick={() => schedule(menuTask)}>安排…</button>
          <button type="button" onClick={() => { update(menuTask.id, { scheduledOn: null, scheduledTime: null }); setMenu(undefined); }}>放回规划</button>
          <button type="button" onClick={() => {
            if (index.parents.has(menuTask.id)) {
              notify("子任务跟随母任务的项目");
              setMenu(undefined);
            } else setMenu({ ...menu, projects: true });
          }}>移到项目…</button>
          {menuTask.status === "done" && <button type="button" onClick={() => {
            change((current, ctx) => restore(current, menuTask.id, ctx)); setMenu(undefined);
          }}>恢复为待办</button>}
          <button type="button" onClick={() => { drop(menuTask.id); setMenu(undefined); }}>放弃</button>
          <button type="button" onClick={() => { remove(menuTask.id); setMenu(undefined); }}>删除</button>
          </div>}
        </div>
      </div>}
      {toast && <div className="v2-toast" role="status">{toast.text}
        {toast.undo && <button type="button" onClick={undo}>撤销</button>}</div>}
    </div>
  </V2Actions.Provider>;
}
