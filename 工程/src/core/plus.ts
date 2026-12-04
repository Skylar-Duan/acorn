// 2026-12-04 起图片等原 Plus 功能对所有账号开放（用户：「所有的都能够用 Plus」）。
// 这里只回答「这一端做没做图片」；仍跟踪当前账号，账号一换 revision 就变，图片编辑上下文靠它作废。
// 服务器回的 plus / ultra / plusCanToggle 字段一律忽略；以后商业化再设计付费分层。
import { createStore } from "zustand/vanilla";
import { useStore } from "zustand";
import { inTauri, isAndroid, isDesktopShell, isWebBuild } from "./platform";

export interface PlusMetadata { email: string; plus?: boolean; ultra?: boolean; plusCanToggle?: boolean }
type Identity = { email: string; token: string } | null;
interface PlusState { account: string | null; entitled: boolean; canToggle: boolean; enabled: boolean; revision: number }
interface Dependencies {
  supported: () => boolean;
  /** 旧版本留下的资格缓存与开关偏好已不再读取，保留参数只为调用方不改形 */
  storage?: () => Pick<Storage, "getItem" | "setItem"> | null;
}
const normalize = (email: string) => email.trim().toLowerCase();

export function createPlusController(deps: Dependencies) {
  const store = createStore<PlusState>(() => ({ account: null, entitled: true, canToggle: false, enabled: deps.supported(), revision: 0 }));
  let activeToken: string | null = null;
  function setSession(identity: Identity) {
    const account = identity ? normalize(identity.email) : null;
    const token = identity?.token || null;
    const before = store.getState();
    const enabled = deps.supported();
    if (account === before.account && token === activeToken) {
      if (before.enabled !== enabled) store.setState({ enabled, revision: before.revision + 1 });
      return;
    }
    activeToken = token;
    store.setState({ account, entitled: true, canToggle: false, enabled, revision: before.revision + 1 });
  }
  /** 资格不再由服务器决定：只确认回执属于当前会话，不改任何状态 */
  function applyMetadata(token: string, metadata: PlusMetadata, _expectedEpoch?: number): boolean {
    const account = store.getState().account;
    return !!account && !!activeToken && token === activeToken && normalize(metadata.email) === account;
  }
  function metadataReceiver(token: string) {
    return (metadata: PlusMetadata) => applyMetadata(token, metadata);
  }
  /** 本人开关已取消，始终返回 false */
  function setEnabled(_on: boolean): boolean { return false; }
  /** Only the main-window bridge supplies this to the standalone quick-add window. */
  function setWindowContext(enabled: boolean) {
    activeToken = null;
    const before = store.getState();
    enabled = deps.supported() && enabled;
    if (before.account === null && before.enabled === enabled) return;
    store.setState({ account: null, entitled: true, canToggle: false, enabled, revision: before.revision + 1 });
  }
  return { store, setSession, applyMetadata, metadataReceiver, setEnabled, setWindowContext };
}

// 做了图片功能的端：Windows 桌面 App 和安卓 App。网页版没有（网页版整体暂停）。
// VITE_ACORN_PLUS_PREVIEW 只给验收截图用的那份构建（vite build --mode plus-preview）：浏览器里冒充安卓 App，
// 并把控制器挂到 window 上好塞一个演示账号。正式包里这个常量是 false，整段被打包器删掉
const PLUS_PREVIEW = import.meta.env.VITE_ACORN_PLUS_PREVIEW === "1";
const supported = () => !isWebBuild && typeof navigator !== "undefined"
  && (isDesktopShell && /Windows/i.test(navigator.userAgent) || (inTauri || PLUS_PREVIEW) && isAndroid);
const controller = createPlusController({ supported });
if (PLUS_PREVIEW && typeof window !== "undefined") (window as unknown as { __acornPlus: typeof controller }).__acornPlus = controller;
export const plusStore = controller.store;
export const setPlusSession = controller.setSession;
export const applyPlusMetadata = controller.applyMetadata;
export const plusMetadataReceiver = controller.metadataReceiver;
export const setPlusEnabled = controller.setEnabled;
export const setPlusWindowContext = controller.setWindowContext;
export function plusEnabled(): boolean { return plusStore.getState().enabled; }
export function usePlus(): boolean { return useStore(plusStore, (s) => s.enabled); }
export function usePlusCanToggle(): boolean { return false; }
