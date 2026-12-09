import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Task9 } from "../../../core/v9/model9";
import { weeklyProgress } from "../../../core/v9/repeat9";
import { useV2 } from "../../store9";
import { Check } from "../../ui/Check";
import { useMobile } from "../context";
import { rowSwipe } from "../gesture";
import { useDrag } from "./drag";

export function SwipeRow({ task, meta, prefix, mode = "plan", indent = 0, extra, reorder }: {
  task: Task9; meta?: ReactNode; prefix?: ReactNode; mode?: "today" | "plan"; indent?: number; extra?: ReactNode;
  reorder?: boolean;
}) {
  const { index, show, today } = useMobile();
  const complete = useV2(s => s.complete);
  const open = useV2(s => s.openTask);
  const update = useV2(s => s.updateTask);
  const remove = useV2(s => s.softDelete);
  const movePlan = useV2(s => s.movePlan);
  const [revealed, setRevealed] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!revealed) return;
    const close = (event: PointerEvent) => { if (!row.current?.contains(event.target as Node)) setRevealed(false); };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [revealed]);
  const [lifted, setLifted] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const finishTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(finishTimer.current), []);
  const held = useRef(false);
  const start = useRef<{ x: number; y: number }>();
  const clearHold = () => { held.current = false; setLifted(false); window.removeEventListener("touchmove", blockScroll); };
  function blockScroll(event: TouchEvent) { if (held.current && event.cancelable) event.preventDefault(); }
  const state = index.state(task);
  const checked = (task.kind === "habit" || task.repeat?.kind === "weeklyTimes") && task.checkIns?.includes(today);
  const finish = () => {
    if (finishTimer.current || state === "done" || state === "dropped") return;
    if (state === "waiting") { complete(task.id); return; }
    navigator.vibrate?.(10);
    if (task.kind === "habit" || task.repeat?.kind === "weeklyTimes") { complete(task.id); return; }
    setFinishing(true);
    finishTimer.current = setTimeout(() => {
      finishTimer.current = undefined;
      setFinishing(false);
      complete(task.id);
    }, 125);
  };
  const drag = useDrag(({ axis, x, elapsed }, event) => {
    if (held.current) {
      clearHold();
      if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) < 10) {
        show({ kind: "actions", task });
        return;
      }
      const list = event.currentTarget.closest(".m-reorder-list");
      const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-reorder]");
      if (target?.dataset.reorder && list?.contains(target)) {
        const bounds = target.getBoundingClientRect();
        movePlan(task.id, target.dataset.reorder, event.clientY > bounds.top + bounds.height / 2);
      }
      return;
    }
    if (axis !== "horizontal") return;
    const result = rowSwipe(x, elapsed, event.currentTarget.clientWidth);
    if (result === "left") setRevealed(true);
    if (result === "right") { if (revealed) setRevealed(false); else finish(); }
  }, event => {
    if (!reorder) { show({ kind: "actions", task }); return; }
    start.current = { x: event.clientX, y: event.clientY };
    held.current = true;
    window.addEventListener("touchmove", blockScroll, { passive: false });
    setLifted(true);
  });
  return <div ref={row} className={`m-row-wrap ${revealed ? "m-revealed" : ""} ${lifted ? "m-lifted" : ""} ${finishing ? "m-finishing" : ""}`}
    data-task={task.id} data-swiping={drag.offset > 0 || undefined} data-reorder={reorder ? task.id : undefined} onBlur={e => {
      if (!e.currentTarget.contains(e.relatedTarget)) setRevealed(false);
    }}>
    {revealed && <div className="m-row-actions">
      <button onClick={() => { setRevealed(false); show({ kind: "schedule", task }); }}>{mode === "today" ? "改期…" : "安排…"}</button>
      <button onClick={() => { setRevealed(false); if (mode === "today") update(task.id, { scheduledOn: null, scheduledTime: null });
        else show({ kind: "move", task }); }}>{mode === "today" ? "放回规划" : "移到项目…"}</button>
      <button onClick={() => { setRevealed(false); remove(task.id); }}>删除</button>
    </div>}
    <div className="m-row" tabIndex={0} role="group" style={{ paddingLeft: indent + 2, transform: `translateX(${(revealed ? -204 : 0) + Math.min(170, Math.max(-204, drag.offset))}px)` }}
      {...drag.bind} onLostPointerCapture={() => { drag.bind.onLostPointerCapture(); if (held.current) clearHold(); }}
      onPointerCancel={() => { clearHold(); drag.bind.onPointerCancel(); }}
      onClick={e => { if (!drag.skip.current && !(e.target as Element).closest("button")) { if (revealed) setRevealed(false); else open(task.id); } }}
      onKeyDown={e => { if (e.target === e.currentTarget && e.key === "Enter") open(task.id); }}>
      {prefix && <small className="m-prefix">{prefix}</small>}
      <span className={checked || finishing ? "m-checked" : undefined}><Check title={task.title} state={state} onClick={finish} /></span>
      <span className="m-row-title">{task.title}</span>
      {(weeklyProgress(task, today)?.text ?? meta) && <small className="m-row-meta">{weeklyProgress(task, today)?.text ?? meta}</small>}
      {extra}
    </div>
  </div>;
}
