import { useState } from "react";
import { APP_VERSION } from "../core/model";
import { todayYMD } from "../core/dates";
import { downloadTextFile, inTauri, writeTextFile } from "../core/persist";
import { readOnlyJsonFile, type ReadOnlyBook } from "../core/transfer";
import { updaterSupported } from "../core/updater";
import { reloadForUpdate } from "../core/webUpdate";
import UpdateDialog, { UpdateNudge } from "./UpdateDialog";
import "../styles/readonly-ledger.css";

export const READ_ONLY_NOTICE = "这份账本来自新版橡果，当前只能查看。请升级到最新版。";

function projectGroups(book: ReadOnlyBook) {
  const groups = new Map<string, { name: string; tasks: ReadOnlyBook["data"]["tasks"] }>();
  const projects = Array.isArray(book.data.projects) ? book.data.projects : [];
  for (const project of projects) {
    if (typeof project?.id === "string" && typeof project.name === "string") {
      groups.set(project.id, { name: project.name, tasks: [] });
    }
  }
  const unassigned = { name: "待办", tasks: [] as ReadOnlyBook["data"]["tasks"] };
  for (const task of book.data.tasks) {
    if (!task || task.deletedAt || typeof task.title !== "string") continue;
    (groups.get(task.projectId ?? "") ?? unassigned).tasks.push(task);
  }
  return [...groups.values(), unassigned].filter((group) => group.tasks.length > 0);
}

export function ReadOnlyLedger({ book, toast }: { book: ReadOnlyBook; toast?: string }) {
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState("");

  async function exportJson() {
    setExporting(true);
    setExportMessage("");
    try {
      const name = `acorn-${todayYMD()}.json`;
      const json = readOnlyJsonFile(book, APP_VERSION);
      if (inTauri) {
        const { save } = await import("@tauri-apps/plugin-dialog");
        const path = await save({ defaultPath: name, filters: [{ name: "JSON", extensions: ["json"] }] });
        if (!path) return;
        await writeTextFile(path, json);
      } else {
        downloadTextFile(name, json);
      }
      setExportMessage("已导出");
    } catch {
      setExportMessage("导出失败");
    } finally {
      setExporting(false);
    }
  }

  return (
    <main className="readonly-ledger">
      <header className="readonly-ledger-notice">
        <p role="status">{READ_ONLY_NOTICE}</p>
        <div className="readonly-ledger-actions">
          {updaterSupported ? <UpdateNudge /> : <button className="btn" onClick={reloadForUpdate}>检查更新</button>}
          <button className="btn ghost" disabled={exporting} onClick={() => void exportJson()}>导出</button>
        </div>
        {(exportMessage || toast) && <p role="status">{exportMessage || toast}</p>}
      </header>
      <div className="readonly-ledger-groups">
        {projectGroups(book).map(({ name, tasks }, groupIndex) => (
          <section key={groupIndex}>
            <h2>{name}</h2>
            <ul>
              {tasks.map((task, index) => {
                const date = task.scheduledOn || task.due;
                return (
                  <li key={task.id ?? index}>
                    <span>{task.title}</span>
                    {typeof date === "string" && <time dateTime={date}>{date}</time>}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      <UpdateDialog />
    </main>
  );
}
