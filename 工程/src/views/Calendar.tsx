// 日历：整月俯瞰。任务条可拖到别的日子改期，双击某天空白处就地补记一条。
//
// 2026-08-31 起做完的事也进日历，按**实际完成日**落格（不是原计划日——逾期补做的事
// 得落在真正做完那天）。头上三选一：全部 / 计划 / 已完成。
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { Task } from "../core/model";
import { addDays, cmpYMD, dayOfWeek, daysInMonth, monthStart, todayYMD, weekStart } from "../core/dates";
import type { DateRow } from "../core/store";
import { taskDue, taskTime } from "../core/taskDue";
import { compareCompletedAt, rowCompletionAt } from "../core/completionOrder";
import {
  addTask, aliveTasks, byPriorityThenOrder, doneRows, expandTask, navigate, rowDoneDay,
  rowTaskIds, setTasksDue, useApp,
} from "../core/store";
import { rowKey } from "../components/RowList";
import { CommitMark, useCommitFlash } from "../components/commitFlash";
import TaskCard from "../components/TaskCard";
import { isMobile } from "../core/platform";
import MobileHead from "../mobile/MobileHead";
import MobileRow from "../mobile/MobileRow";
import Icon from "../components/Icon";
import "../styles/calendar.css";

const WEEK_HEAD = ["一", "二", "三", "四", "五", "六", "日"];
/** 一格最多列几条。周视图一行七格、格子高约六倍，给多得多——否则一格空着一大片却挂着「+N」 */
const MAX_SHOWN_MONTH = 3;
const MAX_SHOWN_WEEK = 10;

/** 手机月视图一格里最多几颗点（v1.12.1）。一格 56px 高，三颗就是极限。
 *  周视图 v1.14.1 起不画点了——一天一行、直接写事情的名字，见 weekLines */
const MAX_DOTS_MONTH = 3;
/** 手机周视图一行里最多列几条事，多出来的挂「+N」。
 *  行高钉死 60px（七行一样高），两行 13px 的字加上下留白正好，第三行就挤了 */
const MAX_WEEK_LINES = 2;
/** 点的三种颜色：逾期 warn / 计划 accent / 已完成 ok（样式见 calendar.css 的 .cal-dot）。
 *  已完成那颗是**同色系但压淡**的——森林主题里 ok 和 accent 是同一个色号，不压就分不出来 */
export type DotKind = "late" | "plan" | "ok";
const DOT_ORDER: DotKind[] = ["late", "plan", "ok"];

/**
 * 手机格子里画哪几颗点。格子里不写字（PM：「别塞文字」），一眼要看出两件事：
 * 这天有**哪几类**事、忙不忙。所以：在场的每一类先各占一颗，剩下的位子按
 * 逾期 → 计划 → 已完成 的顺序拿各类多出来的填，最多 max 颗；同色归拢在一起
 * （「两颗绿一颗黄」比「绿黄绿」好认）。纯函数，tests/mobile-calendar.test.ts 钉着
 */
export function dayDots(counts: Record<DotKind, number>, max: number): DotKind[] {
  const left = { ...counts };
  const out: DotKind[] = [];
  for (const k of DOT_ORDER) {
    if (left[k] > 0) {
      out.push(k);
      left[k]--;
    }
  }
  for (const k of DOT_ORDER) {
    while (out.length < max && left[k] > 0) {
      out.push(k);
      left[k]--;
    }
  }
  out.sort((a, b) => DOT_ORDER.indexOf(a) - DOT_ORDER.indexOf(b));
  return out.slice(0, max);
}

/** 手机周视图里，一天那一行要列出来的几条事 */
export type WeekLine = { key: string; kind: DotKind; title: string };

/**
 * 手机周视图（v1.14.1）：一天一行，行里直接写事情的名字。这个函数定「列哪几条、还剩几条」。
 * 规矩跟全 App 一致：
 *  · 还欠着的排前面（已按重要性排过序），做完的排后面；
 *  · **一条就是一条，跟网格底下那块「这一天」的清单一一对上**——那块列的是行
 *    （母任务一行、每条当天勾掉的子任务各一行），这儿就也数行。
 *    最初那版把做完的按件去重（三条子任务只算一条），结果被折叠掉的两条既不列出来
 *    也不算进 rest，「+N」该挂的时候不挂：屏幕上写着一条、点进去清单里躺着四条，
 *    PM 根本看不出这天还有没显示完的事。数行以后 `列出来的条数 + rest` 恒等于底下的行数。
 *  · 一件事既欠着母任务、又在这天做完了某条子任务时出两行——那本来就是两件不同的事实。
 * 逾期与否是整天的属性（这天已经过去了还没做完），所以由调用方传进来。
 * 纯函数，tests/mobile-calendar-week.test.ts 钉着
 */
export function weekLines(
  open: Task[],
  done: DateRow[],
  late: boolean,
  max: number,
): { lines: WeekLine[]; rest: number } {
  const all: WeekLine[] = [
    ...open.map((t) => ({ key: t.id, kind: (late ? "late" : "plan") as DotKind, title: t.title })),
    // 子任务写子任务的名字，母任务写自己的。key 前面加个 d：同一件事既欠着又做完了半条时，
    // 待办那行的 key 就是 task.id，不加前缀会跟 rowKey 撞车、React 当场报重复 key
    ...done.map((r) => ({
      key: `d${rowKey(r)}`,
      kind: "ok" as DotKind,
      title: r.sub ? r.sub.title : r.task.title,
    })),
  ];
  return { lines: all.slice(0, max), rest: Math.max(0, all.length - max) };
}

/**
 * 「这一天」的完整清单：能点能滑的 MobileRow 行，一条都没有就一句话。
 * v1.15.0 起两处共用同一份——周视图每张日卡摊开之后的那块，和月视图网格底下那块。
 * 抄成两份早晚走样（一边加了「时间」另一边没加，用户点同一天看到两种长相）。
 */
function DayRows({ open, done }: { open: Task[]; done: DateRow[] }) {
  if (open.length === 0 && done.length === 0) {
    return <div className="cal-daylist-empty">这天没有安排</div>;
  }
  return (
    <div className="mcard">
      {open.map((t) => (
        <MobileRow key={t.id} task={t} />
      ))}
      {done.map((r) => (
        <MobileRow key={rowKey(r)} task={r.task} sub={r.sub} doneDate={rowDoneDay(r)} />
      ))}
    </div>
  );
}

/** 月 / 周（v1.9.1）。桌面的周视图只是「7 格横排、格子更高」，不带时间轴；
 *  手机的周视图 v1.14.1 起是一天一行竖着排（见下面 isMobile 那一支） */
type CalMode = "month" | "week";
const MODE_KEY = "acorn-calendar-mode";
function loadMode(): CalMode {
  try {
    return localStorage.getItem(MODE_KEY) === "week" ? "week" : "month";
  } catch {
    return "month";
  }
}
/** anchor 的口径按模式归一：月视图是月首、周视图是周一。切模式必须过这一道，
 *  否则 anchor 停在周一去算月网格会整片错位且不报错 */
function normalizeAnchor(ymd: string, mode: CalMode): string {
  return mode === "week" ? weekStart(ymd) : monthStart(ymd);
}
function mdLabel(ymd: string, withYear: boolean): string {
  const m = Number(ymd.slice(5, 7));
  const d = Number(ymd.slice(8, 10));
  return `${withYear ? `${ymd.slice(0, 4)}年` : ""}${m}月${d}日`;
}

/** 日格里显示哪一类。默认「全部」——先让人看见东西，再让他自己收窄 */
const FILTERS = [
  { id: "all", name: "全部" },
  { id: "plan", name: "计划" },
  { id: "done", name: "已完成" },
] as const;
type CalFilter = (typeof FILTERS)[number]["id"];
const FILTER_KEY = "acorn-calendar-filter";

function loadFilter(): CalFilter {
  try {
    const v = localStorage.getItem(FILTER_KEY);
    return v === "plan" || v === "done" ? v : "all";
  } catch {
    return "all";
  }
}

export default function Calendar() {
  const data = useApp((s) => s.data);
  const expandedId = useApp((s) => s.ui.expandedId);
  const today = todayYMD();
  /** 桌面：弹窗里列全的那一天（12-04 起当天议程是弹窗，不再挤进网格旁边 / 下面把页面顶走）。
   *  picked 在桌面上只管「哪一格描边」，单击格子不弹——双击还要留给补记 */
  const [agenda, setAgenda] = useState<string | null>(null);
  const [mode, setMode] = useState<CalMode>(loadMode);
  /** 月视图：当前展示月份的一号；周视图：当前展示那一周的周一 */
  const [anchor, setAnchor] = useState(() => normalizeAnchor(today, loadMode()));
  const pickMode = (m: CalMode) => {
    setMode(m);
    // 切模式时 anchor 不能机械地「周一 → 月首」：8/31–9/6 这一周切回月视图会落到 8 月，
    // 而人明明在看 9 月（PM 9/3 真机就撞上了）。规则：今天在这一段里就跟今天走；
    // 不在就按 ISO 的习惯取这周的周四所在月 / 这个月里第一个整周
    setAnchor((a) => {
      if (m === "month") {
        const inWeek = weekStart(today) === weekStart(a);
        return monthStart(inWeek ? today : addDays(weekStart(a), 3));
      }
      const inMonth = today.slice(0, 7) === a.slice(0, 7);
      return weekStart(inMonth ? today : a);
    });
    // 手机：切了月/周，选中的日子回到今天——不然它可能停在一个新视图里根本看不见的日子上。
    // 周视图里 picked 还兼当「哪张日卡摊开着」（v1.15.0），所以切过去得明确落在今天那张上：
    // 置成 null 的话七张卡全是收着的，下半屏又变回一片留白（v1.12.0 那个老毛病）
    setPicked(isMobile && m === "week" ? today : null);
    setAgenda(null);
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {
      /* 存不了就这次会话记得 */
    }
  };
  const maxShown = mode === "week" ? MAX_SHOWN_WEEK : MAX_SHOWN_MONTH;
  const [dropYmd, setDropYmd] = useState<string | null>(null);
  const [quickYmd, setQuickYmd] = useState<string | null>(null);
  const [quickText, setQuickText] = useState("");
  /** 日历格补记的提交回执（A2） */
  const quickFlash = useCommitFlash();
  const [filter, setFilter] = useState<CalFilter>(loadFilter);
  const pickFilter = (f: CalFilter) => {
    setFilter(f);
    try {
      localStorage.setItem(FILTER_KEY, f);
    } catch {
      /* 存不了就这次会话记得 */
    }
  };
  /** 选中日。桌面在旁边/下面显示完整议程，解决拥挤日的小格不能列全的问题。
   *  手机周视图（v1.15.0）借同一个值当「摊开的是哪一张日卡」：单值 = 同时只摊开一张。
   *  初值在周视图下就是今天，一进来今天那张是开着的 */
  const [picked, setPicked] = useState<string | null>(() =>
    isMobile && loadMode() === "week" ? today : null,
  );

  // 格子：月视图整月（周一开头，前后补齐到整周）；周视图就是 anchor 那一周的七天
  const cells = useMemo(() => {
    if (mode === "week") return Array.from({ length: 7 }, (_, i) => addDays(anchor, i));
    const y = Number(anchor.slice(0, 4));
    const m = Number(anchor.slice(5, 7));
    const lead = (dayOfWeek(anchor) + 6) % 7;
    const start = addDays(anchor, -lead);
    const weeks = Math.ceil((lead + daysInMonth(y, m)) / 7);
    return Array.from({ length: weeks * 7 }, (_, i) => addDays(start, i));
  }, [anchor, mode]);

  // 按日期归堆，两个桶各按各的日子：
  //   · 计划桶按整件事的显示日期（手排日期优先，否则取最近的未完成子任务）
  //   · 已完成桶按**实际完成日**——走 store.rowDoneDay，跟「已完成」视图同一个函数。
  //     它已经把 UTC ISO 转成本地日期了（本地 0-8 点做完的不能归到昨天）
  // 已完成是**按行**的：做完的子任务各占一条，母任务勾掉了也占一条
  const byDay = useMemo(() => {
    const map = new Map<string, { open: Task[]; done: DateRow[] }>();
    const slotOf = (ymd: string) => {
      let slot = map.get(ymd);
      if (!slot) {
        slot = { open: [], done: [] };
        map.set(ymd, slot);
      }
      return slot;
    };
    for (const t of aliveTasks(data)) {
      // 放弃的一格都不占：日历上的计划条是「那天要做什么」，已经不做了就不该再排在那儿。
      // 已完成桶走 doneRows，那个函数本来就只收做完的，放弃的进不去（见 store.droppedRows）
      const due = taskDue(t);
      if (due && !t.done && !t.droppedAt) slotOf(due).open.push(t);
    }
    // 完成时刻是猜出来的（老子任务没戳、母任务也没完成）一律不落格：
    // 那天用户其实什么都没做完，画上去就是凭空捏造一条完成记录。
    // 它们不会消失，只是留在「已完成」列表尾部（见 store.rowDoneGuessed）
    for (const r of doneRows(data)) {
      if (!rowCompletionAt(r)) continue;
      slotOf(rowDoneDay(r)).done.push(r);
    }
    for (const slot of map.values()) {
      slot.open.sort(byPriorityThenOrder);
      slot.done.sort((a, b) => compareCompletedAt(rowCompletionAt(a), rowCompletionAt(b)));
    }
    return map;
  }, [data]);

  const expanded = expandedId ? aliveTasks(data).find((t) => t.id === expandedId) : undefined;
  // 周视图的标题是一段区间，可能跨月跨年：年份只在跟今年不同、或起止跨年时才带
  const ymLabel = (() => {
    if (mode === "month") return `${anchor.slice(0, 4)}年${Number(anchor.slice(5, 7))}月`;
    const end = addDays(anchor, 6);
    const thisYear = today.slice(0, 4);
    const crossYear = anchor.slice(0, 4) !== end.slice(0, 4);
    const startYear = crossYear || anchor.slice(0, 4) !== thisYear;
    const endYear = crossYear || end.slice(0, 4) !== thisYear;
    return `${mdLabel(anchor, startYear)} – ${mdLabel(end, endYear)}`;
  })();

  // 桌面两层弹窗的 Esc：任务详情那层由 TaskCard / App 的全局键收（收卡 = expandTask(null)），
  // 这里只管当天议程那层，而且详情开着时不抢——先收上面那层
  useEffect(() => {
    if (isMobile || !agenda || expandedId) return;
    function onAgendaKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setAgenda(null);
    }
    document.addEventListener("keydown", onAgendaKey);
    return () => document.removeEventListener("keydown", onAgendaKey);
  }, [agenda, expandedId]);

  function goPrev() {
    if (!isMobile) setPicked(null);
    setAgenda(null);
    setAnchor((a) => (mode === "week" ? addDays(a, -7) : monthStart(addDays(a, -1))));
  }
  function goNext() {
    if (!isMobile) setPicked(null);
    setAgenda(null);
    // 月视图：一号加上当月天数正好落到下月一号
    setAnchor((a) =>
      mode === "week" ? addDays(a, 7) : addDays(a, daysInMonth(Number(a.slice(0, 4)), Number(a.slice(5, 7)))),
    );
  }

  /** 日历格里补记一条。回车之后**框留在原地清空**，接着记下一条同一天的事；
   *  点走则记完就收（A1：空的就丢、有字就提交）。text 显式传进来，
   *  免得 Esc 清空之后 blur 读到的还是上一拍的 state */
  function submitQuick(text: string, keepOpen: boolean) {
    const title = text.trim();
    if (title && quickYmd) {
      addTask({ title, due: quickYmd });
      quickFlash.flash();
    }
    setQuickText("");
    if (!keepOpen) setQuickYmd(null);
  }

  function onDrop(e: React.DragEvent, ymd: string) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain");
    if (id) setTasksDue([id], ymd);
    setDropYmd(null);
  }

  // 这两组控件桌面上跟标题挤在同一行，手机上放不下，交给顶栏另起一行摆（MobileHead 的 extra）。
  // **同一份 JSX 喂给两边**：分成两份写，早晚有一边少一个按钮
  const filters = (
    <div className="all-sort" aria-label="日历记录">
      {FILTERS.map((f) => (
        <button
          key={f.id}
          className={filter === f.id ? "on" : undefined}
          aria-pressed={filter === f.id}
          onClick={() => pickFilter(f.id)}
        >
          {f.name}
        </button>
      ))}
    </div>
  );
  const modes = <div className="all-sort" aria-label="日历视图">
    <button className={mode === "month" ? "on" : undefined} aria-pressed={mode === "month"} onClick={() => pickMode("month")}>月</button>
    <button className={mode === "week" ? "on" : undefined} aria-pressed={mode === "week"} onClick={() => pickMode("week")}>周</button>
  </div>;
  const nav = (
    <div className="cal-nav">
      {isMobile && modes}
      <button className="arr" onClick={goPrev} aria-label={mode === "week" ? "上一周" : "上个月"} title={mode === "week" ? "上一周" : "上个月"}><Icon name="arrowLeft" size={15} /></button>
      <button
        onClick={() => {
          const day = todayYMD();
          setAnchor(normalizeAnchor(day, mode));
          // 手机：选中的日子也一起回到今天。月视图 picked 为空就是今天（见下面 .cal-daylist）；
          // 周视图得写实今天那一天，否则七张卡会全收起来
          setPicked(isMobile && mode === "month" ? null : day);
        }}
      >
        今天
      </button>
      <button className="arr" onClick={goNext} aria-label={mode === "week" ? "下一周" : "下个月"} title={mode === "week" ? "下一周" : "下个月"}><Icon name="arrowRight" size={15} /></button>
    </div>
  );

  return (
    <section className={`main calendar-page${isMobile ? "" : " cal-desktop"}`}>
      {/* 手机上走 MobileHead：顶部安全区统一在它那儿留。
          「哪一个月」当副标题，月/周 与 全部/计划/已完成 落到顶栏第二行（那一行横着能滑） */}
      {isMobile ? (
        <MobileHead
          title="日历"
          sub={ymLabel}
          search={false}
          onBack={() => navigate("today")}
          // 风景跟顶栏等高：这一页顶栏底下还挂着两排控件，190px 的固定高会切进第一行日期（v1.12.1）
          sceneFit
          extra={
            <>
              {nav}
              {filters}
            </>
          }
        />
      ) : (
        <>
          <div className="view-head"><h1>日历</h1><span className="sub">安排与完成记录</span></div>
          <div className="cal-toolbar">
            <div className="cal-period"><span className="cal-ym">{ymLabel}</span>{nav}</div>
            <div className="cal-tools">{modes}{filters}</div>
          </div>
        </>
      )}

      {/* 模式挂在容器上：窄屏周视图要把七列拍成七行，那时候上面那排「一二三…」的
          列头就没有意义了，得能选中它关掉，而列头自己不知道现在是月还是周 */}
      <div className={`view-body cal-body${mode === "week" ? " cal-week-mode" : ""}${isMobile && expanded ? " cal-has-detail" : ""}`}>
        <div className="cal-board">
        <div className="cal-week">
          {WEEK_HEAD.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>

        <div className={`cal-grid${mode === "week" ? " week" : ""}`}>
          {cells.map((ymd) => {
            const slot = byDay.get(ymd);
            const open = filter === "done" ? [] : slot?.open ?? [];
            const done = filter === "plan" ? [] : slot?.done ?? [];
            // 绿点数字不跟着筛选走：它是「这天干成了几件」的一眼信息，切到「计划」也该在。
            // **按件去重**：一件事的三条子任务同一天勾完只算 1 件，不是 3 条——
            // 数字的含义从来是「几件事」，别让它跟着按行列的改动悄悄换口径
            const doneCount = slot ? rowTaskIds(slot.done).length : 0;
            // 计划的先占位，剩下的位子给已完成——一格就那么高，不能两边都硬塞
            const shownOpen = open.slice(0, maxShown);
            const shownDone = done.slice(0, Math.max(0, maxShown - shownOpen.length));
            const hidden = open.length - shownOpen.length + (done.length - shownDone.length);
            // 周视图里七天全是「这一周的」，不发灰；月视图才把补齐用的邻月日子压暗
            const inMonth = mode === "week" || ymd.slice(0, 7) === anchor.slice(0, 7);
            // 手机：两种视图两副长相，都不画补记框、不拖放（那是桌面的事）。
            //   · 月视图（v1.12.1）：一格只有「日期 + 最多三颗点」，不塞文字——
            //     51px 宽的格子里标题只写得下一个字，事情叫什么由网格底下那块列表交代；
            //   · 周视图（v1.14.1）：一天一整行，横向宽度一下子从 51px 变成两百多，
            //     写得下标题，所以直接把事情的名字写出来。
            // 两边点一格都是切到这一天。
            // 逾期 = 这天已经过去了还没做完：过去的日子里所有还开着的事都是逾期的
            if (isMobile) {
              const late = cmpYMD(ymd, today) < 0;
              const shownDay = picked ?? today;
              // 周视图（v1.14.1）：一天一行竖着排，像别家日历的周视窗——
              // 左边日期（几号 + 周几，今天是实心圆）、中间这天的事（真写名字）、右边数量。
              // PM v1.13.0 真机原话：「日历里面的周视窗不对，我想要的是竖着的……
              // 能够显示有多少任务，甚至部分文字显示」。原来那版是七列拍成七行的 48px 窄条，
              // 只有日期圆和几颗点，一眼看不出这天到底是什么事。
              // 放不放得下字是量出来的：标题那一栏 360 宽 224px、390 宽 254px、430 宽 294px，
              // 13px 的汉字一个正好 13px，也就是 17 / 19 / 22 个字——够说清一件事，
              // 所以这一版写文字，没退回 PM 兜底说的「不够就只显示数量」
              if (mode === "week") {
                const { lines, rest } = weekLines(open, done, late, MAX_WEEK_LINES);
                // 右边那两个数跟 weekLines 一个口径：**数行，不按件去重**。
                // 一屏之内三处必须对得上——行里列出来的 + 「+N」= 右边两个数之和 = 底下清单的行数。
                // （手机月视图那几颗绿点数的也是行：dayDots 收的就是 done.length。
                //   胶囊上那句「N 件」是另一个口径、也明写着「件」，两者不冲突）
                const doneN = done.length;
                // 摊开的是不是这一张。沿用 picked 这一个值 ⇒ 同一时刻只摊开一张；
                // 点已经开着的那张就收回去（一行既是开关也是当前位置，不另放一颗关闭键）
                const unfolded = picked === ymd;
                return (
                  <div key={ymd} className={`cal-cell cal-wcard${unfolded ? " cal-open" : ""}`}>
                    {/* 表头 = v1.14.1 那一行原样：收起来的时候长相一个像素不变
                        （PM 原话「折叠后就是现在这样很好」）。点表头才切换展开 */}
                    <div
                      className={`cal-wrow${unfolded ? " cal-picked" : ""}`}
                      onClick={() => setPicked((cur) => (cur === ymd ? null : ymd))}
                    >
                      <span className="cal-wdate">
                        <span className={`cal-num${ymd === today ? " today" : ""}`}>
                          {Number(ymd.slice(8, 10))}
                        </span>
                        <span className="cal-wd">周{WEEK_HEAD[(dayOfWeek(ymd) + 6) % 7]}</span>
                      </span>
                      {/* 摊开的那张不画预览：完整清单就在表头底下贴着，
                          同一张卡上摆两遍是重复。左边的日期和右边那两个数照旧留着，
                          这一行仍然看得出「这天有几件」 */}
                      <span className="cal-wpeek">
                        {unfolded ? null : lines.map((l, i) => (
                          <span key={l.key} className={`cal-wline${l.kind === "ok" ? " done" : ""}`}>
                            <i className={`cal-dot ${l.kind}`} />
                            <span className="cal-wtitle">{l.title || "（未命名）"}</span>
                            {/* 「+N」挂在最后一行末尾：另起一行会把钉死的行高撑破 */}
                            {i === lines.length - 1 && rest > 0 && <span className="cal-wmore">+{rest}</span>}
                          </span>
                        ))}
                      </span>
                      <span className="cal-wn">
                        {open.length > 0 && (
                          <span className="cal-wnum">
                            <i className={`cal-dot ${late ? "late" : "plan"}`} />
                            {open.length}
                          </span>
                        )}
                        {doneN > 0 && (
                          <span className="cal-wnum">
                            <i className="cal-dot ok" />
                            {doneN}
                          </span>
                        )}
                      </span>
                    </div>
                    {/* 摊开的那块。收起时内容仍在树上、只是高度压成 0（跟设置页 .set-fold 同一套），
                        所以有过渡动画；visibility 一起关掉，看不见的行才摸不到。
                        onClick 在这儿截住：里面的行自带右滑完成、左滑动作条、长按动作单，
                        手指在行上落一下要是冒泡到表头，这张卡会当场合上——
                        表头的开关现在挂在 .cal-wrow 上，这块本来就不在它的冒泡路上，
                        但这道闸留着：哪天有人图省事把开关提到整张卡上，它是唯一的护栏 */}
                    <div
                      className={`cal-wfold${unfolded ? "" : " shut"}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="cal-wfold-inner">
                        <DayRows open={open} done={done} />
                      </div>
                    </div>
                  </div>
                );
              }
              const dots = dayDots(
                { late: late ? open.length : 0, plan: late ? 0 : open.length, ok: done.length },
                MAX_DOTS_MONTH,
              );
              return (
                <div
                  key={ymd}
                  className={`cal-cell${inMonth ? "" : " dim"}${shownDay === ymd ? " cal-picked" : ""}`}
                  onClick={() => setPicked(ymd)}
                >
                  <span className={`cal-num${ymd === today ? " today" : ""}`}>{Number(ymd.slice(8, 10))}</span>
                  {/* 周几只在周视图露面（七列拍成七行、列头关了），月视图由 CSS 藏起来 */}
                  <span className="cal-wd">周{WEEK_HEAD[(dayOfWeek(ymd) + 6) % 7]}</span>
                  <span className="cal-dots" aria-hidden="true">
                    {dots.map((k, i) => (
                      <i key={i} className={`cal-dot ${k}`} />
                    ))}
                  </span>
                </div>
              );
            }
            return (
              <div
                key={ymd}
                data-day={ymd}
                className={`cal-cell${inMonth ? "" : " dim"}${dropYmd === ymd ? " cal-dropping" : ""}${picked === ymd ? " cal-picked" : ""}`}
                tabIndex={0}
                role="group"
                aria-label={`${mdLabel(ymd, true)}的安排`}
                // 单击只描边：弹窗挂在单击上，双击补记的第二下就落到遮罩上了
                onClick={() => setPicked((cur) => (cur === ymd ? null : ymd))}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault(); setPicked(ymd); setAgenda(ymd);
                  }
                }}
                onDoubleClick={() => {
                  setQuickYmd(ymd);
                  setQuickText("");
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropYmd((cur) => (cur === ymd ? cur : ymd));
                }}
                onDragLeave={() => setDropYmd((cur) => (cur === ymd ? null : cur))}
                onDrop={(e) => onDrop(e, ymd)}
              >
                <div className="cal-head">
                  <span className={`cal-num${ymd === today ? " today" : ""}`}>
                    {Number(ymd.slice(8, 10))}
                  </span>
                  {/* 周几。窄屏周视图把七列拍成七行，那排列头就关掉了，
                      日期旁边得自己写上是周几；桌面和月视图里由 CSS 藏起来 */}
                  <span className="cal-wd">周{WEEK_HEAD[(dayOfWeek(ymd) + 6) % 7]}</span>
                  {/* 绿点和「+N」都挤在日期这一行：日格是固定高 + overflow:hidden，
                      排在条目后面的东西在 6 周布局里会被整条裁掉，用户根本看不见还有没显示完的 */}
                  <span className="cal-head-right">
                    {doneCount > 0 && (
                      <span className="cal-done" title={`当天已完成 ${doneCount} 项`}>
                        <span className="cal-done-dot" />
                        {doneCount}
                      </span>
                    )}
                    {hidden > 0 && <button type="button" className="cal-more" aria-label={`查看${mdLabel(ymd, false)}的全部${open.length + done.length}条安排`} onClick={(e) => { e.stopPropagation(); setPicked(ymd); setAgenda(ymd); }}>+{hidden}</button>}
                  </span>
                </div>
                {/* 补记输入框排在条目之前：排最后会被挤出可视区，得靠浏览器滚一下才露出来，
                    日期数字跟着滚没，看着像格子错位 */}
                {quickYmd === ymd && (
                  <div className="cal-quick" onDoubleClick={(e) => e.stopPropagation()}>
                    <input
                      autoFocus
                      className={quickFlash.on ? "commit-lit" : undefined}
                      placeholder="回车添加"
                      value={quickText}
                      onChange={(e) => setQuickText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) submitQuick(quickText, true);
                        // Esc 才是丢弃
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          setQuickText("");
                          setQuickYmd(null);
                        }
                      }}
                      // A1：点走 = 提交（空的照旧直接收）。
                      // 但**窗口失焦不是点走**：alt-tab 去别的程序不该凭空多一条任务，
                      // 框原样悬在这儿等用户回来自己了结
                      onBlur={(e) => {
                        if (!document.hasFocus()) return;
                        submitQuick(e.target.value, false);
                      }}
                    />
                    <CommitMark on={quickFlash.on} />
                  </div>
                )}
                {shownOpen.map((t) => (
                  <button type="button"
                    key={t.id}
                    className="cal-task"
                    title={t.title}
                    draggable
                    onClick={(e) => {
                      e.stopPropagation();
                      expandTask(t.id);
                    }}
                    onDoubleClick={(e) => e.stopPropagation()}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", t.id);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={() => setDropYmd(null)}
                  >
                    <span className={`flag p${t.priority}`} />
                    {taskTime(t) && <span className="cal-task-time">{taskTime(t)}</span>}
                    <span className="cal-title">{t.title || "（未命名）"}</span>
                  </button>
                ))}
                {shownDone.map((r) => {
                  const title = r.sub ? `${r.task.title} › ${r.sub.title}` : r.task.title;
                  return (
                    <button type="button"
                      key={rowKey(r)}
                      className="cal-task cal-task-done"
                      title={`已完成：${title}`}
                      // 做完的事不给拖：拖它去改截止日既没有意义，还会把一件已完成的事写脏
                      onClick={(e) => {
                        e.stopPropagation();
                        expandTask(r.task.id);
                      }}
                      onDoubleClick={(e) => e.stopPropagation()}
                    >
                      <span className="cal-check">✓</span>
                      <span className="cal-title">
                        {(r.sub ? r.sub.title : r.task.title) || "（未命名）"}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        </div>

        {/* 手机月视图（v1.12.1）：网格底下**常驻**「这一天」的列表。默认今天，点别的格子切过去，
            永远有东西可看——下半屏是内容不是空白（PM：「下面的留白不符合审美」）。
            行走 MobileRow：点一行拉出任务详情那张纸，左右滑、长按都跟今天页一样。
            只给月视图（v1.15.0）：周视图的清单已经摊在那一天自己的卡里了，
            PM 原话「不要放在最下面」——点第三天还要把眼睛甩到屏幕最底下，就是他说的这件事 */}
        {isMobile && mode === "month" &&
          (() => {
            const day = picked ?? today;
            const slot = byDay.get(day);
            const open = filter === "done" ? [] : slot?.open ?? [];
            const done = filter === "plan" ? [] : slot?.done ?? [];
            // 「N 件」按件数不按行数：一件事的几条子任务同一天勾完算 1 件（跟格子上那颗绿点一个口径）
            const count = rowTaskIds([...open.map((t) => ({ task: t, sub: null })), ...done]).length;
            return (
              <div className="cal-daylist">
                <div className="group-head split">
                  <span className="group-label">
                    {day === today ? "今天" : mdLabel(day, day.slice(0, 4) !== today.slice(0, 4))}
                    {" · 周"}
                    {WEEK_HEAD[(dayOfWeek(day) + 6) % 7]}
                  </span>
                  {count > 0 && <span className="cal-daylist-n">{count} 件</span>}
                </div>
                {/* 跟周视图卡里摊开的那块是同一份（DayRows），两处只此一处定义 */}
                <DayRows open={open} done={done} />
              </div>
            );
          })()}

        {/* 桌面当天议程：弹窗（12-04 用户：点日历要弹出来，不要在下面展开、不要让页面移位）。
            挂到 body 上：日历这一页的祖先里有滚动容器，fixed 的遮罩放在里面容易被裁 */}
        {!isMobile && agenda && !expanded && createPortal(
          <div
            className="cal-pop-layer"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setAgenda(null);
            }}
          >
            <div className="cal-agenda-pop" role="dialog" aria-modal="true" aria-label="当天议程">
              <div className="cal-daylist-head">
                <b>{mdLabel(agenda, agenda.slice(0, 4) !== today.slice(0, 4))}</b>
                <span className="cal-daylist-wd">周{WEEK_HEAD[(dayOfWeek(agenda) + 6) % 7]}</span>
                <button className="cal-daylist-x" aria-label="收起当天议程" onClick={() => setAgenda(null)}><Icon name="close" size={16} /></button>
              </div>
              {(() => {
                const slot = byDay.get(agenda);
                const open = filter === "done" ? [] : slot?.open ?? [];
                const done = filter === "plan" ? [] : slot?.done ?? [];
                if (open.length === 0 && done.length === 0) {
                  return <div className="cal-daylist-empty">这天没有安排</div>;
                }
                // 点一行 = 换成那件事的详情弹窗（议程这层先收，不叠两层遮罩）
                const openTask = (id: string) => { setAgenda(null); expandTask(id); };
                return (
                  <div className="cal-agenda-rows">
                    {open.map((t) => (
                      <button key={t.id} className="cal-day-row" onClick={() => openTask(t.id)}>
                        <span className={`flag p${t.priority}`} />
                        <span className="cal-day-title">{t.title || "（未命名）"}</span>
                        {taskTime(t) && <span className="cal-day-time">{taskTime(t)}</span>}
                      </button>
                    ))}
                    {done.map((r) => (
                      <button
                        key={rowKey(r)}
                        className="cal-day-row done"
                        onClick={() => openTask(r.task.id)}
                      >
                        <span className="cal-check">✓</span>
                        <span className="cal-day-title">
                          {/* 做完的子任务写成「母 › 子」，跟「已完成」视图一个口径 */}
                          {(r.sub ? `${r.task.title} › ${r.sub.title}` : r.task.title) || "（未命名）"}
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })()}
            </div>
          </div>,
          document.body,
        )}

        {/* 桌面任务详情：同样是弹窗，网格原地不动。点遮罩收卡；Esc 由 TaskCard / App 全局键收 */}
        {!isMobile && expanded && createPortal(
          <div
            className="cal-pop-layer"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) expandTask(null);
            }}
          >
            <div className="cal-task-pop" role="dialog" aria-modal="true" aria-label="任务详情">
              <button type="button" className="cal-pop-close" aria-label="关闭任务详情" onClick={() => expandTask(null)}><Icon name="close" size={19} /></button>
              {/* key 必不可少：不给 key，切换展开的任务时 React 会复用同一个实例，
                  已完成子任务的折叠状态、标题编辑草稿都会从上一张卡串到下一张。
                  detailMode：跟四象限的详情弹窗同一套——Esc 先收卡里的小菜单，再收卡 */}
              <TaskCard key={expanded.id} task={expanded} detailMode />
            </div>
          </div>,
          document.body,
        )}

        {isMobile && expanded && (
          <div className="cal-detail">
            <TaskCard key={expanded.id} task={expanded} />
          </div>
        )}
      </div>
    </section>
  );
}
