// 2.0 的 App 内更新（C5 spec §2.6）：只查正式清单（测试版通道已删），下载 → 先把账本写盘 → 安装。
// 下载、校验、安装复用 core/updater.ts（同 1.x）；界面换新样式（Update9.tsx）。
import { createStore } from "zustand/vanilla";
import {
  downloadPackage, fetchUpdate, installPackage, shouldOffer, updaterSupported, type UpdateInfo,
} from "../../core/updater";

export type UpdatePhase9 = "idle" | "checking" | "latest" | "found" | "downloading" | "installing" | "failed" | "unsupported";
export interface UpdateState9 { phase: UpdatePhase9; info?: UpdateInfo; percent?: number; error?: string; open?: boolean }
export const update9 = createStore<UpdateState9>(() => ({ phase: updaterSupported ? "idle" : "unsupported" }));

export async function checkUpdate9(opts: { quiet?: boolean } = {}) {
  if (!updaterSupported) { update9.setState({ phase: "unsupported" }); return; }
  update9.setState({ phase: "checking", error: undefined });
  const res = await fetchUpdate();
  if (!res.ok) { update9.setState({ phase: opts.quiet ? "idle" : "failed", error: "检查更新失败，请检查网络连接" }); return; }
  if (!res.info || !shouldOffer(res.info)) { update9.setState({ phase: "latest", info: undefined }); return; }
  update9.setState({ phase: "found", info: res.info, open: true });
}

let controller: AbortController | null = null;
export async function runUpdate9(flush: () => Promise<void>) {
  const info = update9.getState().info;
  if (!info) return;
  controller = new AbortController();
  update9.setState({ phase: "downloading", percent: 0, error: undefined });
  try {
    const path = await downloadPackage(info, p => {
      const percent = p.total ? Math.round((p.received / p.total) * 100) : undefined;
      update9.setState({ percent });
    }, controller.signal);
    update9.setState({ phase: "installing" });
    await flush();
    const outcome = await installPackage(path);
    if (outcome === "needs-permission") update9.setState({ phase: "failed", error: "需要先允许橡果安装应用，再点一次更新" });
    else if (outcome === "cancelled") update9.setState({ phase: "found" });
    else if (outcome !== "handed-off") update9.setState({ phase: "failed", error: "安装没有完成，可以稍后再试" });
  } catch (e) {
    update9.setState({ phase: controller?.signal.aborted ? "found" : "failed", error: controller?.signal.aborted ? undefined : "下载失败，请检查网络连接" });
  } finally {
    controller = null;
  }
}
export function cancelUpdate9() { controller?.abort(); }
