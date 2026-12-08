export function Check({ title, state, progress, onClick }: {
  title: string; state: string; progress?: number; onClick(): void;
}) {
  return <button type="button" className={`v2-chk v2-${state}`} aria-label={`完成 ${title}`}
    disabled={state === "done"} style={progress === undefined ? undefined : {
      background: `conic-gradient(var(--claude) ${progress * 100}%, transparent 0)`,
    }} onClick={e => { e.stopPropagation(); onClick(); }} />;
}
