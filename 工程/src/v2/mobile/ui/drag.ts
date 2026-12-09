import { useRef, useState, type PointerEvent } from "react";
import { direction, type Direction } from "../gesture";

type Motion = { x: number; y: number; axis?: Direction; elapsed: number };
export function useDrag(end: (motion: Motion, event: PointerEvent<HTMLElement>) => void,
  hold?: (event: PointerEvent<HTMLElement>) => void) {
  const active = useRef<{ id: number; x: number; y: number; at: number; axis?: Direction; timer?: ReturnType<typeof setTimeout> }>();
  const skip = useRef(false);
  const [offset, setOffset] = useState(0);
  function stop() {
    clearTimeout(active.current?.timer);
    active.current = undefined;
    setOffset(0);
  }
  return {
    offset, skip,
    bind: {
      onPointerDown(e: PointerEvent<HTMLElement>) {
        if (active.current || e.button !== 0 || (e.target as Element).closest("button,input,textarea,select,label")) return;
        skip.current = false;
        const session = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(),
          timer: hold ? setTimeout(() => { skip.current = true; hold(e); }, 400) : undefined };
        active.current = session;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      },
      onPointerMove(e: PointerEvent<HTMLElement>) {
        const session = active.current;
        if (!session || session.id !== e.pointerId) return;
        const x = e.clientX - session.x;
        session.axis ??= direction(x, e.clientY - session.y);
        if (!session.axis) return;
        clearTimeout(session.timer);
        skip.current = true;
        if (session.axis === "horizontal") setOffset(x);
      },
      onPointerUp(e: PointerEvent<HTMLElement>) {
        const session = active.current;
        if (!session || session.id !== e.pointerId) return;
        const x = e.clientX - session.x;
        const y = e.clientY - session.y;
        const axis = session.axis ?? direction(x, y);
        if (axis) skip.current = true;
        stop();
        end({ x, y, axis, elapsed: performance.now() - session.at }, e);
      },
      onPointerCancel: stop,
      onLostPointerCapture: stop,
    },
  };
}
