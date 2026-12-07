// 「待你确认」：AI 提出的完成 / 放弃 / 删除 / 改标题 / 新建清单，用户逐条勾选同意才生效。
// 同时只弹一张，后来的排队。点 × 是「稍后处理」——这张先收起，状态仍是待确认，下次有新提议或重启前不再打扰
import { useEffect, useMemo, useState } from "react";
import { applyProposal, opLabel, rejectProposal, useAi, type ProposalChange } from "../core/aiBridge";
import { useApp } from "../core/store";
import Icon from "./Icon";
import "../styles/ai.css";

function Spark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2.5l2 6.2 6.5 1.3-6.5 1.3-2 6.2-2-6.2L3.5 10l6.5-1.3z" />
    </svg>
  );
}

export default function AiProposalDialog() {
  const proposals = useAi((s) => s.proposals);
  const data = useApp((s) => s.data);
  const [hidden, setHidden] = useState<string[]>([]);
  const cur = proposals.find((p) => p.status === "待确认" && !hidden.includes(p.id));
  const [picked, setPicked] = useState<number[]>([]);

  // 换了一张卡片：默认全选
  useEffect(() => {
    if (cur) setPicked(cur.changes.map((_, i) => i));
  }, [cur?.id]);

  useEffect(() => {
    if (!cur) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setHidden((h) => [...h, cur!.id]);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [cur?.id]);

  const describe = useMemo(() => (c: ProposalChange) => {
    const t = c.id ? data.tasks.find((x) => x.id === c.id) : undefined;
    const title = t?.title || "（任务已不在）";
    if (c.op === "retitle") return `「${title}」→「${c.value}」`;
    if (c.op === "create_list") {
      const n = c.ids?.length ?? 0;
      return `「${c.value}」${n ? `，并把 ${n} 件任务移进去` : ""}`;
    }
    if (c.op.endsWith("_sub")) {
      const s = t?.subtasks.find((y) => y.id === c.subId);
      return `${title} › ${s?.title ?? "（子任务已不在）"}`;
    }
    return title;
  }, [data]);

  if (!cur) return null;
  const all = picked.length === cur.changes.length;
  const toggle = (i: number) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));

  return (
    <div className="overlay aip-back">
      <div className="modal aip" role="dialog" aria-modal="true" aria-labelledby="aip-title">
        <header className="aip-head">
          <span className="aip-mark"><Spark /></span>
          <div>
            <h2 id="aip-title">{cur.client} 想做 {cur.changes.length} 处修改</h2>
            <p>{cur.summary}。勾选你同意的，其余不会改动。</p>
          </div>
          <button type="button" className="aip-x" aria-label="稍后处理" title="稍后处理" onClick={() => setHidden((h) => [...h, cur.id])}>
            <Icon name="close" size={16} />
          </button>
        </header>
        <div className="aip-body">
          {cur.changes.map((c, i) => (
            <label key={i} className="aip-item">
              <input type="checkbox" checked={picked.includes(i)} onChange={() => toggle(i)} />
              <span className={`aip-op${c.op.startsWith("drop") || c.op.startsWith("delete") ? " warn" : ""}`}>{opLabel(c.op)}</span>
              <div>
                <div className="aip-tx">{describe(c)}</div>
                {c.reason && <div className="aip-rs">{c.reason}</div>}
              </div>
            </label>
          ))}
        </div>
        <footer className="aip-foot">
          <span className="aip-note">
            <button type="button" className="aip-all" onClick={() => setPicked(all ? [] : cur.changes.map((_, j) => j))}>{all ? "全不选" : "全选"}</button>
            同意后可以撤销
          </span>
          <button type="button" className="btn" onClick={() => rejectProposal(cur.id)}>全部拒绝</button>
          <button type="button" className="btn primary" disabled={picked.length === 0} onClick={() => applyProposal(cur.id, picked)}>
            同意所选{picked.length && !all ? ` ${picked.length} 处` : ""}
          </button>
        </footer>
      </div>
    </div>
  );
}
