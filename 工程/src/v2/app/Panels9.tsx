// 2.0 的设置 / 登录 / 回收站 / 反馈 / 更新（C5 spec §2.6）。
// 电脑：头像菜单 → 弹层（设置带左侧分组）；手机：右上头像 → 整页列表。两端内容同一套。
// 设置项只有名字 + 控件，不写说明小字。
import { exportCsv9 } from "../../core/v9/exportCsv9";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useStore } from "zustand";
import * as cloud from "../../core/cloud";
import { canSendFeedback, feedbackCountText, feedbackErr, feedbackPayload } from "../../core/feedback";
import { dateShortcutLabel, defaultDateShortcuts, type DateShortcutRule } from "../../core/dateShortcuts";
import { CHANGELOG } from "../../core/changelog";
import * as persist from "../../core/persist";
import { isDesktopShell, isMobile } from "../../core/platform";
import { pack, unpack } from "../../core/transfer";
import { APP_VERSION } from "../../core/version";
import { migrate8to9 } from "../../core/v9/migrate8to9";
import * as ops from "../../core/v9/ops";
import { useV2 } from "../store9";
import { aiLog9 } from "./aiBridge9";
import { useApp9, useSession9, type Panel9 } from "./context9";
import { syncText } from "./sync9";
import { applyTheme9, readTheme, saveTheme, THEMES, themeById, type Mode9 } from "./theme9";
import { cancelUpdate9, checkUpdate9, runUpdate9, update9 } from "./update9";
import "./panels9.css";

const SECTIONS = ["账号", "同步", ...(isDesktopShell ? ["AI 读写"] : []), "外观", "日期", "数据", "关于"] as const;
type Section = typeof SECTIONS[number];

function Item({ label, children, danger }: { label: string; children?: ReactNode; danger?: boolean }) {
  return <div className={"p9-item" + (danger ? " p9-danger" : "")}><span className="p9-label">{label}</span><span className="p9-control">{children}</span></div>;
}
function Btn({ children, onClick, primary, danger, disabled }: { children: ReactNode; onClick(): void; primary?: boolean; danger?: boolean; disabled?: boolean }) {
  return <button type="button" disabled={disabled} className={"p9-btn" + (primary ? " p9-primary" : "") + (danger ? " p9-danger-btn" : "")} onClick={onClick}>{children}</button>;
}
function useConfirm() {
  const [ask, setAsk] = useState<{ text: string; ok: string; run(): Promise<void> | void; danger?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const node = ask && <div className="p9-confirm" role="alertdialog" aria-label={ask.text}>
    <p>{ask.text}</p>
    {error && <p className="p9-error">{error}</p>}
    <div className="p9-row"><Btn onClick={() => { setAsk(null); setError(""); }}>取消</Btn>
      <Btn primary={!ask.danger} danger={ask.danger} disabled={busy} onClick={async () => {
        setBusy(true); setError("");
        try { await ask.run(); setAsk(null); } catch (e) { setError((e as Error)?.message ?? String(e)); } finally { setBusy(false); }
      }}>{ask.ok}</Btn></div>
  </div>;
  return { confirm: setAsk, node };
}

// ---------- 设置各组 ----------

function AccountSection() {
  const app = useApp9()!;
  const session = useSession9(app);
  const { confirm, node } = useConfirm();
  if (!session) return <><Item label="账号"><Btn primary onClick={() => app.open("login")}>登录</Btn></Item></>;
  return <>
    <Item label="邮箱">{session.email}</Item>
    <Item label="修改密码"><Btn onClick={() => app.open("login", "reset")}>修改</Btn></Item>
    <Item label="退出登录">
      <Btn onClick={() => confirm({ text: "只退出登录，这台设备上的数据保留。", ok: "退出登录", run: () => app.account.signOut() })}>只退出登录，保留本机</Btn>
      <Btn danger onClick={() => confirm({ text: "先同步到云端，成功后清空这台设备上的橡果数据并退出登录。", ok: "清空并退出", danger: true,
        run: async () => { await app.account.signOutAndWipe(); location.reload(); } })}>退出登录并清空本机</Btn>
    </Item>
    <Item label="注销账号" danger><Btn danger onClick={() => confirm({ text: "注销后云端数据会删除，无法恢复。", ok: "注销账号", danger: true,
      run: async () => { await app.account.deleteAccount(); } })}>注销账号</Btn></Item>
    {node}
  </>;
}

function SyncSection() {
  const app = useApp9()!;
  const session = useSession9(app);
  const state = useStore(app.sync.state);
  const { confirm, node } = useConfirm();
  if (!session) return <Item label="状态">未登录<Btn onClick={() => app.open("login")}>登录</Btn></Item>;
  return <>
    <Item label="状态">{syncText(state)}{state.phase === "expired" && <Btn onClick={() => app.open("login")}>重新登录</Btn>}</Item>
    <Item label="立即同步"><Btn disabled={state.phase === "syncing"} onClick={() => void app.sync.syncNow()}>立即同步</Btn></Item>
    <Item label="从云端覆盖到这台设备"><Btn onClick={() => confirm({ text: "用云端那份替换这台设备上的账本，替换前会先留一份备份。", ok: "覆盖",
      run: async () => { await app.account.restoreFromCloud(); } })}>覆盖</Btn></Item>
    {node}
  </>;
}

type AiStatus = { enabled: boolean; port: number; clients?: string[] };
async function inv<T>(cmd: string, args?: Record<string, unknown>) {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}
function AiSection() {
  const [st, setSt] = useState<AiStatus | null>(null);
  const [msg, setMsg] = useState("");
  const log = useStore(aiLog9, s => s.log);
  const last = useStore(aiLog9, s => s.lastClient);
  useEffect(() => { void inv<AiStatus>("ai_access_get").then(setSt).catch(() => setSt(null)); }, []);
  const connect = async (target: "claude" | "codex") => {
    try {
      const r = await inv<{ done: boolean; snippet: string }>("ai_connect", { target, renew: false });
      setMsg(r.done ? "已连接，重新打开 " + (target === "claude" ? "Claude" : "Codex") + " 后生效" : "没能自动连接");
    } catch (e) { setMsg(String((e as Error)?.message ?? e)); }
  };
  return <>
    <Item label="允许 AI 读写"><input type="checkbox" role="switch" checked={!!st?.enabled} disabled={!st}
      onChange={async () => { if (st) setSt(await inv<AiStatus>("ai_access_set", { enabled: !st.enabled })); }} /></Item>
    <Item label="连接 Claude"><Btn disabled={!st?.enabled} onClick={() => void connect("claude")}>连接</Btn></Item>
    <Item label="连接 Codex"><Btn disabled={!st?.enabled} onClick={() => void connect("codex")}>连接</Btn></Item>
    <Item label="状态">{last ? `已连接 · ${last}` : st?.enabled ? "等待连接" : "未开启"}</Item>
    {msg && <p className="p9-note">{msg}</p>}
    <h3 className="p9-sub">最近改动</h3>
    {log.length ? log.slice(0, 20).map((row, i) => <div key={i} className="p9-log"><span>{row.client}</span>{row.text}<time>{row.at.slice(11, 16)}</time></div>)
      : <p className="p9-note">还没有记录</p>}
  </>;
}

function LookSection() {
  const [{ theme, mode }, set] = useState(readTheme);
  const pick = (next: { theme: string; mode: Mode9 }) => { saveTheme(next.theme, next.mode); set(next); applyTheme9(); };
  return <>
    <Item label="主题"><span className="p9-swatches">{THEMES.map(t => {
      const p = t.light ?? t.dark;
      return <button key={t.id} type="button" className="p9-swatch" aria-pressed={theme === t.id} title={t.name} aria-label={t.name}
        style={{ background: p.side, borderColor: theme === t.id ? p.acc : undefined }} onClick={() => pick({ theme: t.id, mode })}>
        <i style={{ background: p.acc }} /><span>{t.name}</span></button>;
    })}</span></Item>
    <Item label="深色模式"><select value={mode} disabled={!themeById(theme).light} onChange={e => pick({ theme, mode: e.target.value as Mode9 })}>
      <option value="system">跟随系统</option><option value="light">浅色</option><option value="dark">深色</option></select></Item>
  </>;
}

function DateSection() {
  const settings = useV2(s => s.data.settings);
  const change = useV2(s => s.change);
  const rules = settings.dateShortcuts ?? defaultDateShortcuts();
  const setSettings = (patch: Partial<typeof settings>) => change(d => ({ ...d, settings: { ...d.settings, ...patch } }));
  const [kind, setKind] = useState<"days" | "end">("days");
  const [days, setDays] = useState(3);
  const [period, setPeriod] = useState<"month" | "quarter" | "halfYear" | "year">("quarter");
  const add = () => {
    const rule: DateShortcutRule = kind === "days" ? { id: "d" + Date.now(), kind: "days", days } : { id: "e" + Date.now(), kind: "end", period };
    setSettings({ dateShortcuts: [...rules, rule] });
  };
  return <>
    <Item label="周末是哪天"><select value={settings.weekendDay} onChange={e => setSettings({ weekendDay: e.target.value as "sat" | "sun" })}>
      <option value="sat">周六</option><option value="sun">周日</option></select></Item>
    <Item label="快捷日期"><span className="p9-chips">{rules.map(rule => <span key={rule.id} className="p9-chip">{dateShortcutLabel(rule)}
      <button type="button" aria-label={"去掉" + dateShortcutLabel(rule)} onClick={() => setSettings({ dateShortcuts: rules.filter(r => r.id !== rule.id) })}>×</button></span>)}</span></Item>
    <Item label="添加快捷日期"><select value={kind} onChange={e => setKind(e.target.value as "days" | "end")}><option value="days">几天后</option><option value="end">期末</option></select>
      {kind === "days" ? <input type="number" min={1} max={365} value={days} onChange={e => setDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))} />
        : <select value={period} onChange={e => setPeriod(e.target.value as typeof period)}><option value="month">月末</option><option value="quarter">季度末</option><option value="halfYear">半年末</option><option value="year">年末</option></select>}
      <Btn onClick={add}>添加</Btn>{settings.dateShortcuts && <Btn onClick={() => setSettings({ dateShortcuts: undefined })}>恢复默认</Btn>}</Item>
  </>;
}

function DataSection() {
  const app = useApp9()!;
  const data = useV2(s => s.data);
  const replace = useV2(s => s.replaceData);
  const notify = useV2(s => s.notify);
  const [dir, setDir] = useState("");
  const { confirm, node } = useConfirm();
  useEffect(() => { if (isDesktopShell) void persist.getDataDir().then(setDir).catch(() => {}); }, []);
  const images = useMemo(() => {
    let count = 0; let bytes = 0;
    for (const t of data.tasks) for (const img of t.images ?? []) { count++; bytes += Math.round(((img as { dataUrl?: string }).dataUrl?.length ?? 0) * 0.75); }
    return { count, mb: (bytes / 1048576).toFixed(1) };
  }, [data]);
  const exportFile = async () => {
    const name = `acorn-${new Date().toISOString().slice(0, 10)}.json`;
    const json = JSON.stringify(pack(data, APP_VERSION), null, 2);
    try {
      if (persist.inTauri) {
        const { save } = await import("@tauri-apps/plugin-dialog");
        const path = await save({ defaultPath: name, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await persist.writeTextFile(path, json);
      } else persist.downloadTextFile(name, json);
      notify("已导出");
    } catch { notify("导出失败"); }
  };
  const exportTable = async () => {
    const name = `橡果任务表-${new Date().toISOString().slice(0, 10)}.csv`;
    const csv = exportCsv9(data);
    try {
      if (persist.inTauri) {
        const { save } = await import("@tauri-apps/plugin-dialog");
        const path = await save({ defaultPath: name, filters: [{ name: "CSV（Excel 可打开）", extensions: ["csv"] }] });
        if (!path) return;
        await persist.writeTextFile(path, csv);
      } else persist.downloadTextFile(name, csv);
      notify(`已导出 ${data.tasks.length} 条`);
    } catch { notify("导出失败"); }
  };
  const importFile = async () => {
    const text = await persist.pickTextFile();
    if (!text) return;
    const res = unpack(JSON.parse(text));
    if (!res.ok) { notify(res.error); return; }
    const next = res.readOnlyBook?.data ?? migrate8to9(res.data, { now: new Date().toISOString(), projectize: "numbered" }).data;
    confirm({ text: `用这份文件（${next.tasks.length} 条）替换现在的账本，替换前会先留一份备份。`, ok: "导入", run: async () => {
      if (persist.inTauri) await persist.snapshotBackup("pre-import"); else await persist.snapshotWebBackup();
      replace(next);
      await app.saver.flush();
      notify("已导入");
    } });
  };
  const pickDir = async () => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const picked = await open({ directory: true });
    if (typeof picked !== "string") return;
    await app.saver.flush();
    await persist.setDataDir(picked);
    location.reload();
  };
  return <>
    {isDesktopShell && <Item label="数据文件夹"><span className="p9-path" title={dir}>{dir}</span><Btn onClick={() => void pickDir()}>更换</Btn></Item>}
    <Item label="导入"><Btn onClick={() => void importFile()}>导入</Btn></Item>
    <Item label="导出"><Btn onClick={() => void exportFile()}>导出</Btn></Item>
    <Item label="导出表格"><Btn onClick={() => void exportTable()}>导出</Btn></Item>
    <Item label="存储">图片 {images.count} 张 · {images.mb} MB</Item>
    {node}
  </>;
}

function AboutSection() {
  const st = useStore(update9);
  const [log, setLog] = useState(false);
  const platform = isMobile ? "android" : persist.inTauri ? "desktop" : "web";
  return <>
    <Item label="版本">v{APP_VERSION}</Item>
    {st.phase !== "unsupported" && <Item label="检查更新">
      {st.phase === "latest" ? "已是最新版本" : st.phase === "failed" ? st.error : st.phase === "found" ? `有新版本 v${st.info?.version}` : ""}
      <Btn disabled={st.phase === "checking" || st.phase === "downloading"} onClick={() => st.phase === "found" ? update9.setState({ open: true }) : void checkUpdate9()}>
        {st.phase === "checking" ? "检查中" : st.phase === "found" ? "更新" : "检查更新"}</Btn></Item>}
    <Item label="更新日志"><Btn onClick={() => setLog(!log)}>{log ? "收起" : "查看"}</Btn></Item>
    {log && <div className="p9-changelog">{CHANGELOG[platform]?.slice(0, 8).map(e =>
      <section key={e.version}><h4>v{e.version} · {e.headline}</h4>{e.highlights.map(h => <p key={h.title}><b>{h.title}</b> {h.body}</p>)}</section>)}</div>}
  </>;
}

const SECTION_VIEW: Record<Section, () => JSX.Element> = {
  账号: AccountSection, 同步: SyncSection, "AI 读写": AiSection, 外观: LookSection, 日期: DateSection, 数据: DataSection, 关于: AboutSection,
} as Record<Section, () => JSX.Element>;

export function Settings9({ initial, close }: { initial?: string; close(): void }) {
  const [section, setSection] = useState<Section>((SECTIONS as readonly string[]).includes(initial ?? "") ? initial as Section : "账号");
  if (isMobile) {
    return <Page title="设置" close={close}>{SECTIONS.map(name => { const View = SECTION_VIEW[name]; return <section key={name} className="p9-group"><h2>{name}</h2><View /></section>; })}</Page>;
  }
  const View = SECTION_VIEW[section];
  return <Layer close={close} wide label="设置">
    <nav className="p9-nav">{SECTIONS.map(name => <button key={name} type="button" aria-current={name === section} onClick={() => setSection(name)}>{name}</button>)}</nav>
    <div className="p9-body"><h2>{section}</h2><View /></div>
  </Layer>;
}

// ---------- 外框：电脑弹层 / 手机整页 ----------

function Layer({ children, close, wide, label }: { children: ReactNode; close(): void; wide?: boolean; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector(".p9-confirm")) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  return <div className="v2-dialog-layer" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
    <div className={"p9-layer" + (wide ? " p9-wide" : "")} role="dialog" aria-label={label}>
      <button type="button" className="p9-close" aria-label="关闭" onClick={close}>×</button>{children}</div>
  </div>;
}
function Page({ title, children, close }: { title: string; children: ReactNode; close(): void }) {
  return <div className="p9-page" role="dialog" aria-label={title}>
    <header><button type="button" className="p9-back" aria-label="返回" onClick={close}>‹</button><h1>{title}</h1></header>
    <div className="p9-page-body">{children}</div>
  </div>;
}
function Frame({ title, close, children }: { title: string; close(): void; children: ReactNode }) {
  return isMobile ? <Page title={title} close={close}>{children}</Page>
    : <Layer close={close} label={title}><div className="p9-body"><h2>{title}</h2>{children}</div></Layer>;
}

// ---------- 回收站 ----------

export function Trash9({ close }: { close(): void }) {
  const data = useV2(s => s.data);
  const change = useV2(s => s.change);
  const rows = data.tasks.filter(t => t.deletedAt && !(t.parentId && data.tasks.find(p => p.id === t.parentId)?.deletedAt))
    .sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""));
  return <Frame title="回收站" close={close}>
    {rows.length ? rows.map(t => <div key={t.id} className="p9-item">
      <span className="p9-label">{t.title}<small>{t.deletedAt?.slice(0, 10)}</small></span>
      <span className="p9-control"><Btn onClick={() => change((d, ctx) => ops.restoreDeleted(d, t.id, ctx), "已恢复")}>恢复</Btn>
        <Btn danger onClick={() => change((d, ctx) => ops.purge(d, t.id, ctx))}>彻底删除</Btn></span>
    </div>) : <p className="p9-note">回收站是空的</p>}
  </Frame>;
}

// ---------- 反馈 ----------

export function Feedback9({ close }: { close(): void }) {
  const app = useApp9();
  const session = useSession9(app);
  const [text, setText] = useState("");
  const [state, setState] = useState<{ busy?: boolean; done?: boolean; error?: string }>({});
  const count = feedbackCountText(text);
  return <Frame title="反馈" close={close}>
    {!session ? <Item label="反馈需要先登录"><Btn primary onClick={() => app?.open("login")}>登录</Btn></Item> : state.done ? <p className="p9-note">已收到，谢谢</p> : <>
      <textarea className="p9-text" rows={6} value={text} autoFocus onChange={e => setText(e.target.value)} aria-label="反馈" />
      {count && <p className="p9-note">{count}</p>}
      {state.error && <p className="p9-error">{state.error}</p>}
      <div className="p9-row"><Btn primary disabled={!canSendFeedback(text) || state.busy} onClick={async () => {
        setState({ busy: true });
        try { await cloud.submitFeedback(session.token, feedbackPayload(text)); setState({ done: true }); }
        catch (e) { const err = feedbackErr(e); setState({ error: err.text }); if (err.login) void app?.account.expire(); }
      }}>发送</Btn></div>
    </>}
  </Frame>;
}

// ---------- 登录 ----------

type LoginMode = "login" | "register" | "verify" | "forgot" | "reset";
export function Login9({ close, initial }: { close(): void; initial?: string }) {
  const app = useApp9()!;
  const session = useSession9(app);
  const [mode, setMode] = useState<LoginMode>(initial === "reset" ? "forgot" : "login");
  const [email, setEmail] = useState(session?.email ?? "");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (fn: () => Promise<cloud.Session | void>, next?: LoginMode) => {
    setBusy(true); setError("");
    try {
      const s = await fn();
      if (s) { await app.account.signIn(s); close(); return; }
      if (next) setMode(next);
    } catch (e) { setError((e as Error)?.message ?? String(e)); } finally { setBusy(false); }
  };
  const title = { login: "登录", register: "注册", verify: "输入验证码", forgot: "找回密码", reset: "设置新密码" }[mode];
  const field = (label: string, value: string, set: (v: string) => void, type = "text") =>
    <label className="p9-field"><span>{label}</span><input type={type} value={value} onChange={e => set(e.target.value)} autoComplete={type === "password" ? "current-password" : type === "email" ? "email" : "one-time-code"} /></label>;
  return <Frame title={title} close={close}>
    {(mode === "login" || mode === "register" || mode === "forgot") && field("邮箱", email, setEmail, "email")}
    {(mode === "login" || mode === "register") && field("密码", password, setPassword, "password")}
    {(mode === "verify" || mode === "reset") && field("验证码", code, setCode)}
    {mode === "reset" && field("新密码", password, setPassword, "password")}
    {error && <p className="p9-error">{error}</p>}
    <div className="p9-row p9-stack">
      {mode === "login" && <><Btn primary disabled={busy || !email || !password} onClick={() => run(() => cloud.login(email.trim(), password))}>登录</Btn>
        <Btn onClick={() => setMode("register")}>注册</Btn><Btn onClick={() => setMode("forgot")}>忘记密码</Btn></>}
      {mode === "register" && <><Btn primary disabled={busy || !email || !password} onClick={() => run(() => cloud.register(email.trim(), password), "verify")}>注册</Btn>
        <Btn onClick={() => setMode("login")}>已有账号</Btn></>}
      {mode === "verify" && <><Btn primary disabled={busy || !code} onClick={() => run(() => cloud.verify(email.trim(), code.trim()))}>确定</Btn>
        <Btn disabled={busy} onClick={() => run(() => cloud.resendCode(email.trim()))}>重发验证码</Btn></>}
      {mode === "forgot" && <Btn primary disabled={busy || !email} onClick={() => run(() => cloud.forgot(email.trim()), "reset")}>发送验证码</Btn>}
      {mode === "reset" && <Btn primary disabled={busy || !code || !password} onClick={() => run(() => cloud.resetPassword(email.trim(), code.trim(), password))}>确定</Btn>}
    </div>
  </Frame>;
}

// ---------- 更新弹窗 ----------

export function Update9() {
  const st = useStore(update9);
  const app = useApp9();
  if (!st.open || !st.info) return null;
  const close = () => update9.setState({ open: false });
  const working = st.phase === "downloading" || st.phase === "installing";
  return <Frame title={`新版本 v${st.info.version}`} close={working ? () => {} : close}>
    {st.info.notes && <div className="p9-notes">{st.info.notes}</div>}
    {st.phase === "downloading" && <p className="p9-note">下载中{st.percent !== undefined ? ` ${st.percent}%` : ""}</p>}
    {st.phase === "installing" && <p className="p9-note">正在安装</p>}
    {st.error && <p className="p9-error">{st.error}</p>}
    <div className="p9-row">
      {working ? st.phase === "downloading" && <Btn onClick={cancelUpdate9}>取消</Btn> : <Btn onClick={close}>稍后</Btn>}
      <Btn primary disabled={working} onClick={() => void runUpdate9(() => app?.saver.flush() ?? Promise.resolve())}>更新</Btn>
    </div>
  </Frame>;
}

// ---------- 头像菜单 + 面板总开关 ----------

export function AvatarMenu({ onClose, anchor }: { onClose(): void; anchor?: "bottom" | "top" }) {
  const app = useApp9();
  const session = useSession9(app);
  const go = (panel: Panel9) => { onClose(); app?.open(panel); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <>
    <div className="p9-menu-shade" onMouseDown={onClose} />
    <div className={"p9-menu" + (anchor === "top" ? " p9-menu-top" : "")} role="menu">
      <button role="menuitem" type="button" onClick={() => go("settings")}>设置</button>
      <button role="menuitem" type="button" onClick={() => go("trash")}>回收站</button>
      <button role="menuitem" type="button" onClick={() => go("feedback")}>反馈</button>
      {session ? <button role="menuitem" type="button" onClick={() => { onClose(); void app?.account.signOut(); }}>退出登录</button>
        : <button role="menuitem" type="button" onClick={() => go("login")}>登录</button>}
    </div>
  </>;
}

/** 挂在界面最外层：按 app.open() 打开对应面板 */
export function Panels9({ panel, section, close }: { panel: Panel9; section?: string; close(): void }) {
  return <>
    {panel === "settings" && <Settings9 initial={section} close={close} />}
    {panel === "trash" && <Trash9 close={close} />}
    {panel === "feedback" && <Feedback9 close={close} />}
    {panel === "login" && <Login9 initial={section} close={close} />}
    <Update9 />
  </>;
}

export function usePanelState() {
  const [state, set] = useState<{ panel: Panel9; section?: string }>({ panel: null });
  return { ...state, open: (panel: Panel9, section?: string) => set({ panel, section }), close: () => set({ panel: null }) };
}
export { useSyncExternalStore };
