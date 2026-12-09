import { useEffect, useRef, useState } from "react";
import { useV2 } from "../store9";
import { DatePicker, Picker } from "../ui/Picker";
import { ProjectPicker } from "../ui/ProjectPicker";
import { clampPosition } from "../ui/Row";
import type { BatchAction } from "./Selection";

const priorities = [[3, "高"], [2, "中"], [1, "低"], [0, "无"]] as const;
type Popup = "schedule" | "project" | "priority";
const actions = [
  ["schedule", "安排…"], ["plan", "放回规划"], ["project", "移到项目…"],
  ["priority", "优先级"], ["complete", "完成"], ["delete", "删除"],
] as const;

export function BatchBar({ today, menu, closeMenu }: {
  today: string; menu?: { x: number; y: number }; closeMenu(): void;
}) {
  const count = useV2(s => s.selection.ids.length);
  const clear = useV2(s => s.selectTasks);
  const batch = useV2(s => s.batch);
  const [popup, setPopup] = useState<Popup>();
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => { dialog.current?.querySelector("button")?.focus(); }, [popup]);

  function run(action: BatchAction) {
    setPopup(undefined);
    closeMenu();
    batch(action);
  }
  const buttons = actions.map(([type, label]) => <button key={type} type="button" onClick={() => {
    closeMenu();
    if (type === "schedule" || type === "project" || type === "priority") setPopup(type);
    else run({ type });
  }}>{label}</button>);

  return <>
    <div className="v2-batch-bar">
      <strong>已选择 {count} 项</strong>
      <div>{buttons}</div>
      <button type="button" onClick={() => clear([])}>✕</button>
    </div>
    {menu && <div className="v2-menu-layer" onMouseDown={closeMenu} onContextMenu={e => {
      e.preventDefault(); closeMenu();
    }}>
      <div className="v2-menu" style={clampPosition(menu.x, menu.y)} onMouseDown={e => e.stopPropagation()}>
        <div className="v2-picker v2-choice">{buttons}</div>
      </div>
    </div>}
    {popup && <div className="v2-layer v2-schedule-layer" data-batch-popup onMouseDown={e => {
      if (e.target === e.currentTarget) setPopup(undefined);
    }} onKeyDown={e => {
      if (e.key === "Escape") { e.preventDefault(); setPopup(undefined); }
    }}>
      <div role="dialog" aria-modal="true" ref={dialog}>
        {popup === "schedule" && <DatePicker today={today} withTime close={() => setPopup(undefined)}
          onPick={(day, time) => run({ type: "schedule", day, time })} />}
        {popup === "project" && <ProjectPicker close={() => setPopup(undefined)}
          onPick={id => run({ type: "project", id })} />}
        {popup === "priority" && <Picker label="优先级" close={() => setPopup(undefined)} className="v2-choice">
          {priorities.map(([priority, label]) => <button key={priority} type="button"
            onClick={() => run({ type: "priority", priority })}>{label}</button>)}
        </Picker>}
      </div>
    </div>}
  </>;
}
