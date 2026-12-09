import type { ReactNode } from "react";
import { useV2 } from "../../store9";
import { useMobile } from "../context";

export function Header({ title, sub, back, actions, avatar = true }: {
  title: string; sub?: string; back?(): void; actions?: ReactNode; avatar?: boolean;
}) {
  const { account } = useMobile();
  const initial = useV2(s => Array.from(s.data.people.find(person => person.id === "me")?.name ?? "我")[0]);
  return <header className="m-header">
    {back && <button className="m-back" onClick={back}>‹</button>}
    <div className="m-heading"><h1>{title}</h1>{sub && <small>{sub}</small>}</div>
    {actions}{avatar && <button type="button" className="m-avatar" onClick={account} aria-label="设置">{initial}</button>}
  </header>;
}
