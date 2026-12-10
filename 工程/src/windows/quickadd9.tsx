// 2.0「随手记」浮窗（C5 spec §2.7）：全局快捷键唤起，只写标题，回车存进随手记。
// 这扇窗不碰数据文件：标题发给主窗，由主窗落库（「只有主窗能写」），主窗回执后才清空。
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { applyTheme9 } from "../v2/app/theme9";
import "../v2/v2.css";
import "./quickadd9.css";

function QuickAdd9() {
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const pending = useRef<string | null>(null);

  const hide = async () => {
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    await getCurrentWindow().hide();
  };

  useEffect(() => {
    applyTheme9();
    let off: (() => void)[] = [];
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      off.push(await listen("quickadd:show", () => { applyTheme9(); setNote(""); input.current?.focus(); }));
      off.push(await listen<{ requestId?: string; saved: boolean }>("quickadd:result", e => {
        if (e.payload.requestId !== pending.current) return;
        pending.current = null;
        if (e.payload.saved) setText("");
        else setNote("没有保存，请再试一次");
      }));
    })();
    input.current?.focus();
    const onBlur = () => { if (!pending.current) void hide(); };
    window.addEventListener("blur", onBlur);
    return () => { off.forEach(fn => fn()); off = []; window.removeEventListener("blur", onBlur); };
  }, []);

  const submit = async () => {
    const title = text.trim();
    if (!title || pending.current) return;
    const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    pending.current = requestId;
    const { emitTo } = await import("@tauri-apps/api/event");
    try {
      await emitTo("main", "quickadd:submit", { requestId, title });
      await hide();
    } catch {
      pending.current = null;
      setNote("没有保存，请再试一次");
    }
  };

  return <div className="qa9" data-tauri-drag-region>
    <input ref={input} className="qa9-input" placeholder="随手记" aria-label="随手记" value={text}
      onChange={e => setText(e.target.value)}
      onKeyDown={e => {
        if (e.key === "Escape") { e.preventDefault(); void hide(); }
        if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
      }} />
    {note && <p className="qa9-note">{note}</p>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<QuickAdd9 />);
