import { useRef } from "react";
import { slideAccepted } from "../gesture";
import { useDrag } from "./drag";

export function SlideToConfirm({ label, onConfirm, onLater, disabled }: {
  label: string; onConfirm(): void; onLater?(): void; disabled?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const travel = () => Math.max(1, (track.current?.clientWidth ?? 0) - 42);
  const drag = useDrag(({ axis, x }) => {
    if (axis !== "horizontal") return;
    if (x < -42) onLater?.();
    if (!disabled && slideAccepted(x, travel())) onConfirm();
  });
  return <div ref={track} className="m-slide" role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100}
    aria-valuenow={Math.min(100, Math.round(Math.max(0, drag.offset) / travel() * 100))} aria-disabled={disabled}
    tabIndex={0} {...drag.bind} onKeyDown={event => {
      if (event.key === "ArrowRight" && !disabled) { event.preventDefault(); onConfirm(); }
      if (event.key === "ArrowLeft" && onLater) { event.preventDefault(); onLater(); }
    }}>
    <span>{label}</span><i style={{ transform: `translateX(${Math.min(travel(), Math.max(0, drag.offset))}px)` }}>›</i>
  </div>;
}
