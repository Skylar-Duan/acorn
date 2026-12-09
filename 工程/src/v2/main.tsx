import { createRoot } from "react-dom/client";
import { loadDevData } from "./devData";
import { Shell } from "./Shell";
import { MobileShell } from "./mobile/MobileShell";
import { createStore9, devStorage, V2Store } from "./store9";
import "./v2.css";
import "./c3.css";

async function mount() {
  const query = new URLSearchParams(window.location.search);
  const source = query.get("data") === "synthetic" ? "synthetic" : "demo";
  const storage = devStorage(localStorage, source, query.get("reset") === "1");
  const data = storage.load() ?? await loadDevData(source, new Date(), true);
  const store = createStore9(data, storage);
  const root = createRoot(document.getElementById("root")!);
  const View = query.get("m") === "1" || window.innerWidth < 600 ? MobileShell : Shell;
  root.render(<V2Store.Provider value={store}><View /></V2Store.Provider>);
  // 重载同一地址时保留已经保存的操作，重置仅在首次访问该参数时生效。
  if (query.get("reset") === "1") {
    query.delete("reset");
    const rest = query.toString();
    history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash);
  }
}

void mount();
