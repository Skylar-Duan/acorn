import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/themes.css";
import "./styles/base.css";
import "./styles/app.css";
import { addTask, appStore, initStore, isReadOnly, showToast } from "./core/store";
import { READ_ONLY_MESSAGE } from "./core/model";
import { finishCategoryDraft, prepareTaskCategories, taskCategoriesNeedConfirmation, useCategoryCreation } from "./core/categoryCreation";
import { startThemeSync } from "./core/themeCtl";
import { windowContext } from "./core/windowCtx";
import { plusEnabled, plusStore } from "./core/plus";
import { imageWindowContext } from "./core/imageWindowContext";
import { imageListUpdateError } from "./core/taskImages";
import { startReminderLoop } from "./core/reminders";
import { startEyeCareLoop } from "./core/eyeCare";
import { wireFocusCommands } from "./core/focusCtl";
import { applyQuickAddShortcut } from "./core/shortcutCtl";
import { inTauri } from "./core/persist";
import { hasDesktopFeatures, isMobile } from "./core/platform";
import { maybeRunSmoke } from "./core/smoke";
import { dailySyncIfNeeded, flushSync, initSync, syncStore } from "./core/syncCtl";
import { checkUpdateOnBoot, rememberLaunch } from "./core/updateCtl";
import type { AddTaskInput } from "./core/store";
import { applySavedSideW } from "./core/sideWidth";

// 侧栏宽度是本机记的（localStorage 同步可读），赶在第一次渲染之前套上，免得先闪默认宽再跳。
// 手机没有侧栏，不碰
if (!isMobile) applySavedSideW();

// 数据还在读取时也先铺好底纸与系统深浅色；读完后订阅会自动换成保存的主题。
startThemeSync();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

void (async () => {
  await initStore();

  if (await maybeRunSmoke()) return; // 冒烟模式：跑完自检直接退出

  startReminderLoop();
  void startEyeCareLoop();

  // 每次打开都查一次版本。放在 maybeRunSmoke 之后：冒烟验收不该多打一次网络请求。
  // **void 不 await**：查更新挡不得启动，断网时那 12 秒超时也不能让人干等。
  // 只放这儿——quickadd.html / focus.html 是各自独立的入口，写进共享模块就变成开机查三遍
  void checkUpdateOnBoot();

  // 记下「这一版开过了」。**读那一下在 updateCtl 模块初始化时就做完了**（App 第一次渲染
  // 就要问它），这里只负责写回去；写在冒烟模式之后，冒烟跑完就退出的那一趟不该算数。
  // 只有主窗写：quickadd / focus / guide 是各自独立的 webview，它们共享同一个 localStorage
  rememberLaunch();

  void initSync(); // 有登录态就恢复出来顺手同步一轮；没有就什么都不做，绝不阻塞启动

  // 每天至少同步一次。同步一直是「本地改了东西才传」，一台设备光看不改就永远拉不到
  // 另一台的更新；桌面版常驻托盘还可能好几天不重启，光靠启动那一轮不够。
  // 「没打开过就不算」——不做后台任务也不定时唤醒，只在应用重新回到眼前时补一轮。
  // 一律 void 不 await：这是后台行为，挡不得任何操作；没网就静默跳过，不打扰。
  //
  // 这两个事件来得很密：alt-tab 一次、关掉说明窗回主窗一次、从托盘恢复一次。
  // dailySyncIfNeeded 自己那道「今天试过就早退」只按日期算，所以这儿再加一道最短间隔，
  // 免得一分钟内被触发十几次（真要同步，改了东西那条防抖路照样会发）
  const FOCUS_SYNC_GAP_MS = 10 * 60 * 1000;
  let lastFocusSync = 0;
  const onBackToApp = () => {
    const now = Date.now();
    if (now - lastFocusSync < FOCUS_SYNC_GAP_MS) return;
    lastFocusSync = now;
    if (isMobile) void dailySyncIfNeeded();
  };
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") onBackToApp();
  });
  // 托盘恢复窗口时 visibilitychange 不一定会来（窗口只是隐藏不是标签页切走），focus 兜一道
  window.addEventListener("focus", onBackToApp);

  // 专注浮窗和全局快捷键都要「第二个窗口 / 系统级热键」，手机上都没有，
  // 硬调会在启动最早期抛错，把整个 App 卡在白屏
  if (hasDesktopFeatures) {
    await wireFocusCommands();
    await applyQuickAddShortcut();
  }

  // 手机上没有「退出」这个动作——系统随时可能在后台把 App 干掉。
  // 所以一切进后台就立刻落盘 + 尽力同步，不能等下次启动
  if (isMobile) {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flushSync();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", () => void flushSync());
  }

  if (inTauri && hasDesktopFeatures) {
    const { listen, emitTo } = await import("@tauri-apps/api/event");

    // 托盘「退出」：先冲掉未落盘数据再真正退出
    await listen("app:quit", async () => {
      await flushSync(); // 落盘 + 尽力推一把（最多等 3 秒，推不上去也照常退出）
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke("exit_app");
    });

    // 独立窗口一律不碰数据文件：补全候选和主题都由主窗下发（windowContext 在
    // core/windowCtx.ts，themeCtl 换主题时也用同一份往说明窗补发），写入也一律经主窗

    // 快速添加小窗的数据桥
    await listen("quickadd:pull", async () => {
      await emitTo("quickadd", "quickadd:context", windowContext());
    });
    // 说明窗只显示，不写任何东西
    await listen("guide:pull", async () => {
      await emitTo("guide", "guide:context", windowContext());
    });
    let plusContextQueued = false;
    const sendPlusContext = () => {
      if (plusContextQueued) return;
      plusContextQueued = true;
      queueMicrotask(() => { plusContextQueued = false; void emitTo("quickadd", "quickadd:context", windowContext()).catch(() => {}); });
    };
    // 等账号/资格监听都更新完context代号后再广播，避免浮窗收到上一代号。
    plusStore.subscribe(sendPlusContext);
    syncStore.subscribe((next, old) => { if (next.session?.email !== old.session?.email || next.session?.token !== old.session?.token) sendPlusContext(); });
    await listen<AddTaskInput & { listName?: string | null; requestId?: string; imageContextId?: string }>("quickadd:submit", async (e) => {
      const respond = (saved: boolean) => emitTo("quickadd", "quickadd:result", { requestId: e.payload.requestId, saved });
      let saved = false;
      let request: ReturnType<typeof useCategoryCreation.getState>["pending"] = null;
      try {
      const s = appStore.getState();
      // 数据没加载成功时不接收——此时任何写入都会拿空库覆盖磁盘真数据。
      // wiped：用户刚清空了本机，正等着 reload，这会儿收下也只会石沉大海。
      if (isReadOnly(s)) {
        showToast(READ_ONLY_MESSAGE, false);
        return;
      }
      if (!s.loaded || s.loadError || s.wiped) {
        showToast("数据尚未就绪（数据文件夹不可用），这一条没有保存", false);
        return;
      }
      const { listName, requestId: _requestId, imageContextId, ...input } = e.payload;
      const validImageContext = () => !input.images?.length || plusEnabled() && !!imageContextId && imageWindowContext().imageContextId === imageContextId && !imageListUpdateError(appStore.getState().data, [], input.images);
      if (input.images?.length && !validImageContext()) {
        showToast("图片未保存：账号或账本已改变，或图片容量不足", false);
        await emitTo("quickadd", "quickadd:context", windowContext());
        return;
      }
      const needsConfirmation = taskCategoriesNeedConfirmation(listName, input.who ?? []);
      const preparation = prepareTaskCategories(listName, input.who ?? [], undefined, validImageContext);
      request = useCategoryCreation.getState().pending;
      if (needsConfirmation && request) {
        // 浮窗暂藏着草稿，确认在主窗完成；取消后由回执把原句送回浮窗。
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const main = getCurrentWindow();
        await main.show();
        await main.setFocus();
      }
      const categories = await preparation;
      if (!categories || !validImageContext()) return;
      if (isReadOnly()) {
        showToast(READ_ONLY_MESSAGE, false);
        return;
      }
      addTask({ ...input, listId: categories.listId, who: categories.who });
      saved = true;
      showToast("已记录", false);
      } catch {
        if (request && useCategoryCreation.getState().pending === request) finishCategoryDraft(null);
        showToast("这一条没有保存，原句已留在记事窗口", false);
      } finally {
        await respond(saved).catch(() => {});
      }
    });
  }
})();
