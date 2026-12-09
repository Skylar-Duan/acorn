import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDrag } from "./drag";

export function Sheet({ title, children, footer, close, expandable = false, full: initialFull = false, label, variant }: {
  title?: string; label?: string; variant?: "decision"; children: ReactNode; footer?: ReactNode; close(): void; expandable?: boolean; full?: boolean;
}) {
  const [full, setFull] = useState(initialFull);
  const [closing, setClosing] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const dismiss = () => {
    if (timer.current) return;
    setClosing(true);
    timer.current = setTimeout(close, 200);
  };
  const drag = useDrag(({ axis, y }) => {
    if (axis === "vertical" && y > 48) dismiss();
    else if (axis === "vertical" && y < -36 && expandable) setFull(true);
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dialogs = document.querySelectorAll(".m-sheet");
      if (event.key === "Escape" && dialogs[dialogs.length - 1] === panel.current) dismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const panel = useRef<HTMLElement>(null);
  return <div className={"m-overlay" + (variant ? " m-overlay-" + variant : "") + (closing ? " m-closing" : "")}>
    <button type="button" className="m-backdrop" aria-label="✕" onClick={dismiss} tabIndex={-1} />
    <section ref={panel} role="dialog" aria-modal="true" aria-label={title || label} className={`m-sheet ${full ? "m-full" : expandable ? "m-tall" : ""}`}>
      <div className="m-grab" {...drag.bind} onClick={() => { if (expandable && !drag.skip.current) setFull(value => !value); }}><i /></div>
      {title && <h2>{title}</h2>}
      <div className="m-sheet-body">{children}</div>
      {footer && <div className="m-sheet-foot">{footer}</div>}
    </section>
  </div>;
}
