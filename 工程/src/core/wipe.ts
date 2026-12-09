// 本机这份数据的两条「整份换掉」路径：清空、以及从云端拉一份覆盖下来。
//
// 两条都会让本机现有数据消失，所以都写在这里、都带同一套闸门，
// 免得哪天有人在界面上又拼一遍、少拼一道。
//
// 一条底线：**云端有没有那份东西，只认当场同步成功这一个证据**。
// syncStore.dirty 只活在进程内，重启就归零——离线改过的东西会被它谎报成「干净」。

import { appStore, clearUndo, flushSave, haltPersistence, isReadOnly, openReadOnlyBook } from "./store";
import { READ_ONLY_MESSAGE } from "./model";
import * as persist from "./persist";
import * as cloud from "./cloud";
import { holdAutoSync, signOut, syncNowChecked, syncStore } from "./syncCtl";
import type { SyncGate } from "./syncCtl";
import { restoreLocalOnlyImages } from "./imageLibrary";

/** 闸门没过。跟一般的报错分开，界面据此显示「先导出再清」那条出口 */
export class WipeBlocked extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "WipeBlocked";
  }
}

/** 本机这份是不是已经全在云端了。ok 时带上云端版本号，给确认文案用 */
export function checkWipeGate(): Promise<SyncGate> {
  return syncNowChecked();
}

/**
 * 清空这台设备上的橡果数据，并退出登录。
 *
 * 顺序本身就是正确性，一步都不能挪：
 * ① 闸门——当场同步一轮，成功了才往下走（确认框弹着的那几秒用户可能又改了东西，
 *    所以这里再跑一遍，不是重复劳动）
 * ② 停掉一切会写盘的东西并清撤销栈（haltPersistence）
 * ③ 删盘（Rust 侧还会自己判一次「有没有登录过」）
 * ④ 断开登录态
 * ⑤ 清 localStorage 那几个 acorn- 开头的 key
 *
 * 界面负责在这之后 reload。
 */
export async function wipeLocalData(): Promise<{ rev: number }> {
  if (!syncStore.getState().session) {
    // 没登录过账号的人，这条路根本不该可达：他们的数据从来没上过云，删了就是没了
    throw new WipeBlocked("这台设备没有登录账号，数据从来没上过云，不能清空");
  }
  const gate = await checkWipeGate();
  if (!gate.ok) throw new WipeBlocked(gate.why);

  await haltPersistence();
  try {
    await persist.purgeLocalFiles();
  } catch (e) {
    // 没删成就得把闸门放开，否则用户接着用却一个字都存不下去
    appStore.setState({ wiped: false });
    throw e;
  }
  await signOut();
  persist.clearLocalPrefs();
  return { rev: gate.rev };
}

/** 自动取回半路发现「本机已经不是空的了」而主动中止。跟一般的报错分开：
 *  这不是出了错，是**这一刻不该再覆盖**，调用方据此退回到合并那条路 */
export class RestoreAborted extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "RestoreAborted";
  }
}

export interface RestoreOpts {
  /**
   * 覆盖之前再核一次：内存里的事**超过这个数**就中止，一个字节都不写。
   *
   * 给开机自动取回用（syncCtl.autoRestoreOnBoot 传进来的是它起步那一刻的条数）。
   * 为什么需要：从决定取回到真的写下去，中间隔着 whoAmI 一个网络往返加 pullOnly
   * 拉整份账本——手机数据网络上轻松几秒到几十秒。这期间界面早就能用了，
   * 用户看见一本空账本，第一反应就是开始重新记；等这边拉完整份盖下去，
   * 刚敲的那几条当着面消失，撤销栈也被清了，Ctrl+Z 都撤不回来。
   *
   * 中止而不是「把新记的合进去再写」：合并这件事同步那条路本来就会做得更好
   * （syncCtl 退回去跑一轮 syncNow，两边都留住，新记的那几条还会被推上云）。
   * 在这里另写一遍合并，等于多一套会走偏的口径，而收益只是省一轮同步。
   *
   * **手动那条路不传这个**：用户自己点的「从云端覆盖到这台设备」，覆盖就是他要的。
   */
  abortIfTasksExceed?: number;
}

export interface CloudRestore {
  /** 覆盖下来的是云端第几版 */
  rev: number;
  /** 云端那份里还活着的任务条数 */
  tasks: number;
  /** 覆盖前留的退路文件名（浏览器环境没有文件，是 null） */
  backup: string | null;
}

/**
 * 从云端拉一份，**整份覆盖**本机。版本错位、本机被清空、换了新机器之后的统一恢复路径。
 *
 * 跟同步不是一回事：同步是把两边合起来（本机多出来的会被推上云），
 * 这里要的是云端原样——本机上云端没有的东西**会消失**。所以走 pullOnly 不走 syncOnce。
 *
 * 云端是空的、或者拉取失败时**一个字都不动本机**：先拉到手，再备份，最后才写。
 */
export async function restoreFromCloud(opts?: RestoreOpts): Promise<CloudRestore> {
  if (!syncStore.getState().session) throw new Error("先登录账号，才能把云端那份取回来");
  // 整段挡住后台同步（9-21 复核）：确认框一关窗口拿回焦点就会触发自动取，
  // 那一轮会把用户要丢的本机内容合并上云，覆盖等于白做。在途的那一轮先等它落地再拉
  const release = await holdAutoSync();
  try {
    return await restoreHeld(opts);
  } finally {
    release();
  }
}

async function restoreHeld(opts?: RestoreOpts): Promise<CloudRestore> {
  // 在途那一轮可能刚把 rev 往前推了：session 在等完之后再取
  const session = syncStore.getState().session;
  if (!session) throw new Error("先登录账号，才能把云端那份取回来");

  const pulled = await cloud.pullOnly(session);
  if (syncStore.getState().session !== session) {
    throw new RestoreAborted("账号已变化，请重新取回账本");
  }
  if (pulled.readOnlyBook) {
    openReadOnlyBook(pulled.readOnlyBook, "remote");
    return {
      rev: pulled.rev,
      tasks: pulled.readOnlyBook.data.tasks.filter((t) => t && !t.deletedAt).length,
      backup: null,
    };
  }
  if (isReadOnly()) throw new RestoreAborted(READ_ONLY_MESSAGE);
  if (!pulled.data) {
    throw new Error("云端还没有数据，没有东西可以覆盖下来（这台设备上的事一条没动）");
  }

  // 先把攒着的写完，留出来的退路才是「覆盖前那一刻」的样子
  await flushSave();

  // 拉这一份的工夫里，用户可能已经在对着那本空账本记东西了。**写之前再核一次**，
  // 多出来的一条都不许被这次覆盖抹掉（判在 flushSave 之后：那几条这会儿已经在盘上了，
  // 中止之后走同步那条路，它们会跟云端那份合起来，一条不少还能上云）
  const before = opts?.abortIfTasksExceed;
  if (before !== undefined && appStore.getState().data.tasks.length > before) {
    throw new RestoreAborted("取回的这会儿你又记了东西，先不覆盖了，改成把两边合起来");
  }

  // 备份是这条单向覆盖路上**唯一**的退路，确认框也白纸黑字承诺过会先备份，
  // 所以它是硬前置：写不成（磁盘满、备份目录被网盘/杀软锁着、移动硬盘掉线、目录只读）
  // 就一个字节都不写。吞掉失败照样覆盖，等于把「本机有、云端没有」的内容直接抹掉。
  //
  // **「没什么可备份的」不算写失败**：snapshotBackup 返回 null 只说明本机还没有数据文件
  // （刚清空过、换了新机器、或者登录后那一轮同步没成），没有旧数据就没有退路可言，
  // 硬前置在这里没有保护对象。把它一并当成失败，会把「清空之后从云端拿回来」
  // 这条唯一的恢复路径堵死，报的原因还是错的（用户的盘既没满也没只读）。
  // 只有真正抛出来的写失败才中止。
  let backup: string | null = null;
  let backupErr: unknown = null;
  try {
    backup = await persist.snapshotBackup("pre-restore");
  } catch (e) {
    backupErr = e;
  }
  if (persist.inTauri && backupErr) {
    const why = backupErr instanceof Error ? backupErr.message : String(backupErr);
    throw new Error(
      `覆盖前的备份没能写成，本机数据一条未动。请确认数据文件夹能写、磁盘还有空间，再试一次。${
        why ? `（原因：${why}）` : ""
      }`,
    );
  }

    // 云端不带仅本机图片；保留仍存在同owner的本机内容，不复活真正删除的任务。
    const restored = restoreLocalOnlyImages(pulled.data, appStore.getState().data);
    if (isReadOnly()) throw new RestoreAborted(READ_ONLY_MESSAGE);
    await persist.saveData(restored);
  // 不清的话 Ctrl+Z 一按就把覆盖前那份整份写回盘，等于白覆盖
  clearUndo();
  // 覆盖的是「事」，不是这台设备的偏好：主题 / 快捷键 / 需求方顺序本来就不参与同步（mergeData 同一口径），
  // 整份换掉会把另一台设备的主题、快捷键搬到这台上来——登录即覆盖那条新路（2026-09-02）让这个副作用露了头
  const keep = appStore.getState().data.settings;
  appStore.setState({
      data: { ...restored, settings: keep },
    loaded: true, loadError: null, dataFromNewer: null, rescue: null,
  });
  // 版本号跟着走：下一轮同步要报「我是基于第几版改的」，报错了会白白撞一次 409
  const next = { ...session, rev: pulled.rev, syncedAt: new Date().toISOString() };
  await cloud.saveSession(next);
  syncStore.setState({ ...syncStore.getState(), session: next });

  return {
    rev: pulled.rev,
    tasks: pulled.data.tasks.filter((t) => !t.deletedAt).length,
    backup,
  };
}
