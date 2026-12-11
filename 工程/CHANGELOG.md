# 更新日志

> 这份是**工程记录**，写细没坏处，给自己排查用。
> **给使用者看的那份在 `src/core/changelog.ts`**（打进包里，侧栏版本号点开就是它），
> 写法是产品向的：一堆小修一句总结，真正的新能力才单独一条，不带文件名和变量名。
> **两处都要写**——改了功能先去那儿加一条人话，再回这儿记细节。`tests/changelog.test.ts` 会拦住漏写。
> 2026-09-18 起：三端各排各的号，改动先攒在下面「未发布」里、不给号；用户说发布时再定每一端的号，
> 这一节改成带号的标题，同时往 `changelog.ts` 补产品向条目。验收单是 `../交付验收/橡果 v1 怎么验.html`。

## 桌面 v2.0.2 · 安卓 v2.0.2 · 2026-12-11（应 98 12-11 需求汇总，先做不用讨论的几项）

- 任务加可选字段 `tags: string[]`（不升 DATA_VERSION：整条按时间合并，旧版原样保留）；项目加 `createdAt`（之后新建的才有）。
- 电脑详情：「标签」（已用标签勾选 + 输入回车新建）、「添加于」只读行、「提出人」里输入新名字回车即建人员并勾上。项目页工具栏「全部标签」筛选（顶层任务自己或子任务挂了即保留）；搜索 `#标签` 只按标签筛，普通词也命中标签（手机搜索共用）。
- 设置 → 数据 →「导出表格」：`core/v9/exportCsv9.ts`，带 BOM 的 CSV，29 列，母任务后紧跟子任务；只导出不导回。
- MCP：`tags` 读写（整组替换、去 #、去重）、`list_tasks.tag` 筛选、`overview.tags` 已用标签计数、项目带 `createdAt`；`get_task` 带 `createdAt` / 提出人名字 / `section`；`requester` 写没见过的名字自动建 `person:名字`（同批出错不留人）；`update_tasks` 上限 200 → 500；`create_project.ids` 可带子任务，批准时自动移出母任务。工具说明把 `requester` 误写成「协办方」的地方改正。
- 约定新增发布清单 2b：每次功能增改收尾核对 MCP 覆盖。
- 测试 +12（`tests/v9/needs-98-1211.test.ts`），全量 3313（含 2.0.1 时验收单待核说明未更新导致的那条，本次一并更新）。

## 桌面 v2.0.1 · 安卓 v2.0.1 · 2026-12-10（AI 写入口补齐，应 98 急件）

98 经 MCP 在桌面账本上逐个项目整理，发现五处写不了，用户让立刻补：
- `acorn_propose_changes` 新增 `rename_project` / `archive_project` / `update_project`（`project: {code, color, order, workspace: {folder, ai}}`，null 清除；`ai` 写人员名或 id，或 "all"）；`create_project` 也可带 `project`。项目类全部走提议——`workspace.ai` 管哪个 AI 能写哪个项目，不能让 AI 自己给自己开权限。
- `section`（子任务分组）、`planRank`（手动排序）执行层原本就收，补进工具说明，AI 才看得到。
- `acorn_create_tasks` 每件可带 `ref`，同一批后面的 `parentId` / `afterId` 可以填前面的 ref；结果多一个 `refs`（ref → 新 id）。新任务 id 原本就在结果 `tasks` 里。
- `acorn_overview` 的项目带出 `color` / `order` / `archived`。
- AI 说明（TS 与 Rust 逐字一致）加上项目类操作要提议。确认文字见 `src/v2/proposalText.ts`。
- 测试 +9（`tests/v9/aiTools9-projects.test.ts`），全量 3301。

## 桌面 v2.0.0 · 安卓 v2.0.0 · 2026-12-10（2.0 试用版，C5b · Claude 自做）

用户 12-10：「用我已有的数据……做一点样式出来，让我去感受各个功能的区别，仅做测试。到时候还是以 98 导进来的为准」——云端已清空、不再等 7 天。

用户 12-09：「要么继续推进，不要交给我」「换进去之前……不要给我汇报，继续推进」；12-10：现有清单不做额外保险，按最终数据结构导进去，内容整理归 98。

- **三端入口换新界面**：`index.html` → `src/v2/app/entry9.tsx`（桌面电脑界面、安卓手机界面，按构建目标定）；`quickadd.html` → `windows/quickadd9.tsx`；网页版仍走开发中门（`vite.config.ts` 换入口的匹配串跟着改）。1.x 入口 `src/main.tsx` 与旧模块 C5c 再删。
- `v2/app/boot9.ts` 启动读账本：v8 → pre-v9 快照 → migrate8to9（numbered）→ 对账 → 写回；`storage9.ts` 防抖落盘；`main9.tsx` 正式挂载（含回收站 30 天自动清）。
- 云同步 `cloud9.ts` + `sync9.ts`；账号 `account9.ts`；本机 AI `aiBridge9.ts`（Rust INSTRUCTIONS 换 v9）；电脑 AI 提议批准对话框；设置七组 / 登录 / 回收站 / 反馈 / 更新（`Panels9.tsx`、`update9.ts`）；6 套主题 + 深色（`theme9.ts`）；随手记浮窗与托盘退出（`desktop9.ts`）。
- Rust 备份前缀加 `pre-v9`；`persist.saveData9`、`LoadResult.unreadable`；`cloud.cloudCall` 导出；store9 加 `replaceData`、`change(op, text)`。
- 测试 +44（boot9 11、storage9 5、cloud9 8、sync9 6、ai-bridge9 8、account9 6），全量 3292。演练脚本 `scripts/rehearse9.ts`。

## 桌面 v1.17.5 · 安卓 v1.17.2 · 2026-12-09（2.0 前的 1.x 旧版保护，C5a）

spec：`../_work/261209-C5-切换上线-执行spec.md` §1，回报 `../_work/261209-C5a-回报.md`。发出后至少隔 7 天再发 2.0.0。

- `READ_ONLY_FROM = 9`：本机读到或同步拉到 `version >= 9` 的账本 → store 只读：mutate / 撤销 / 随手记 / AI 写入 / 提醒消费全拦；不落盘（v9 只在内存，本机 v8 原文件不动）；同步只拉不推；「退出登录并清空本机」闸门不认只拉的结果；「从云端覆盖」遇 v9 改只读查看。
- `components/ReadOnlyLedger.tsx`：顶部常驻提示 +「检查更新」「导出」，下面按项目分组列标题与日期。导出为橡果 JSON 信封，账本字段原样。
- 安卓导出走系统保存对话框：新增 `tauri-plugin-fs`（只在安卓编），安卓不编本机 AI 命令行入口。
- 带上 12-08 `bf43bb75c` 的 AI 读写说明（「读了、做了，写回才算结束」）。
- 测试：`tests/readonly-guard.test.ts` 新增 7 条；`schema-guard` 改 3 条；服务端 `test_ultra_authorization.py` 修测试邮箱跨用例冲突。

## 桌面 v1.17.4 · 2026-12-07（2.0 这一轮 A 期：AI 读写）

用户 12-07：「先做出来吧」「打包好了都要推服务器然后把之前服务器的版本删了」。spec：`../_work/261204-A期-AI读写-执行spec.md`。发布脚本 `publish-exe.sh` / `publish-apk.sh` 改为服务器只留最新 1 个包。

- Rust `src-tauri/src/ai_access.rs`（只在桌面编）：tiny_http 绑 127.0.0.1:47011（占用顺延到 47020），只收 `POST /mcp`；Host 必须是本机、带 Origin 一律 403、Bearer 常量时间比对、开关关着 403、请求体 ≤ 2 MB。JSON-RPC：initialize / ping / tools/list / tools/call / 通知 202；tools/list、tools/call 经 `emit_to("main","ai:request")` 转前端，`ai_respond` 回结果，等 20 秒。设置存 app config 目录 `ai-access.json`（开关、64 位密钥、端口），不进 data.json。命令 `ai_access_get / ai_access_set / ai_respond / ai_connect`（手机上是桩）。`ai_connect`：Claude 先走 `claude mcp add`，没有命令行就直接合并进 `~/.claude.json` 的 mcpServers（写前备份 `.claude.json.bak-acorn`，`serde_json` 开 `preserve_order` 保住键顺序）；Codex 替换 `~/.codex/config.toml` 的 `[mcp_servers.acorn]` 段（写前备份）。`main.rs`：`--mcp-stdio` 在进 Builder 前分走做 stdio 桥（参数 `--port/--token` 优先于读文件，绕开 MSIX 下 %APPDATA% 重定向）。`BACKUP_PREFIXES` 加 `pre-ai`。
- 前端 `core/aiBridge.ts`：9 个工具（overview / list_tasks / get_task / today / create_tasks / update_tasks / add_subtasks / propose_changes / proposal_status）；整批先校验、任何一条不合法整批不写；首次写入前 `snapshotBackup("pre-ai")`，失败拒写；改日期 `noPostponeCount`；追加备注署名「— Claude · 12-04 14:30：」；不返回图片数据。完成 / 放弃 / 删除 / 改标题 / 新建清单（可带 ids 移入）走提议队列，`AiProposalDialog` 逐条勾选，执行时复用 completeTasks / dropTasks / deleteTasks / updateTask / addList / 子任务函数，已被改掉的条目跳过并回报。
- `store.runBatch(label, fn)`：批量期间 mutate 只改数据、照常落盘，收尾压一张快照、弹一条提示；fn 抛错整批回滚。
- 设置新增「AI 读写」一节（数据之后），`components/AiAccessSettings.tsx` + `styles/ai.css`。
- 测试：`tests/ai-bridge.test.ts` 11 条；Rust 11 条（守门、分派、密钥、Codex 段替换、~/.claude.json 合并保序）；`settings-layout`、`data-safety` 两处钉住的清单补新项。冒烟 `scripts/ai-access-smoke.mjs`（默认只读）。

## 桌面 v1.17.3 · 安卓 v1.17.1 · 2026-12-04

用户 12-04：「对 AI 的那个是一个大的设计，在那之前可以先发一个版本。」

用户 12-04：「这个日历点击的时候，让它弹窗出来。不要在下面去展开，就不要产生那种页面的位移」；「手机版可以做，把那个工具弄好」。

- 桌面 `views/Calendar.tsx`：任务详情从网格下方的 `.cal-detail`（带 scrollIntoView）改成挂到 body 的弹窗 `.cal-pop-layer > .cal-task-pop`，外形照四象限详情弹窗，`TaskCard detailMode`（Esc 先收卡内小菜单）；点遮罩 / 右上关闭 / Esc 收卡。当天议程从网格旁 / 下方的 `.cal-daylist` 改成弹窗 `.cal-agenda-pop`（新 state `agenda`）：「+N」或格子上回车打开，点一行先收议程再开详情（不叠两层），Esc 收。单击格子只描边（`picked`），不再弹议程——双击补记要用第二下。翻月 / 切模式清掉议程。`cal-has-agenda` 不再挂，手机分支（`.cal-detail`、常驻 `.cal-daylist`、周卡）不动。实测 1280 / 900 宽打开两种弹窗前后网格 boundingBox 完全一致。
- 测试：`content-workspaces` / `completed-order-dom` 改查 body 上的弹窗、单击只描边；`pin-expanded` / `mobile-calendar` / `mobile-calendar-week` 锚点换成弹窗写法。
- 安卓 1.17.1：没有安卓专属代码改动，带出桌面 1.17.2 已发的共用改动（图片对所有账号开放、去测试版、新日期写法等）。`build-android.sh` 找 JDK / SDK 改为：环境变量 → 本机 C 盘 → `S:\AI\Claude Code\android-toolchain\`（12-04 拷过去的共用一份）。

## 桌面 v1.17.2 · 2026-12-04

用户 12-04：「停用之前的 Plus 插件，所有的都能够用 Plus」「不再做 Beta，直接更新」「版本的处理尽可能精简」。本版同时正式发出 1.17.2-beta.1～6 已装在用户电脑上的改动（清单 / 需求方卡片页、需求方与清单候选、后年 / 指定年份 / 季度末日期、自定义快捷日期与工作日、快捷键录制、长子任务输入性能、撤销重做等）。

- `core/plus.ts`：资格不再看账号，支持图片的端（Windows 桌面 App、安卓 App）一律开启；删资格缓存、`PLUS_OWNER_EMAIL`、本人开关偏好。仍跟踪当前账号，换账号 / 退出时 revision 变，图片编辑上下文照旧作废。`applyMetadata` 只核对回执属于当前会话，不改状态；`usePlusCanToggle` 恒 false。
- 设置「数据」去掉 Plus 开关；`main.tsx`「Plus未启用」提示去掉；注销确认去掉「Plus授权」字样；历史更新日志里的「Plus」字样改成「图片」。
- 测试版停用：`updater.fetchUpdate` 只查 `/api/<端>/latest`，不再带登录凭证问 `/beta`；`build-app.mjs` 删 `--beta`（传了直接报错），`versions.json` 删 `beta` / `betaAfter`；`publish-exe.sh` / `publish-apk.sh` 的 `--beta` 直接报错。`version.ts` 的 `-beta.N` 比较保留，只为让旧测试版号被正式版盖掉。服务器 `/api/*/beta` 路由保留（旧测试版客户端还会问），清掉服务器上的 beta 清单后它恒回 `available:false`。
- 测试：`plus` / `plus-ui` / `plus-sync` / `updater` / `updater-ultra` / `version` / `changelog` / `build-app` 按新口径改写。

## 安卓 v1.17.0 · 2026-10-30

用户 10-30：「手机上也做成 plus 版本，根据账号权限确定功能，和电脑版的处理方法一致，可以发成 1.17.0」；同时「手机版里面不必要的描述统统删掉或者最简化」。

- `core/plus.ts` 的 `supported()` 加上安卓 App（`inTauri && isAndroid`），网页版仍不认；资格、缓存、Bower 本人开关逻辑不变。`VITE_ACORN_PLUS_PREVIEW`（`.env.plus-preview`，`vite build --mode plus-preview`）只给验收截图：浏览器冒充安卓并把控制器挂到 `window.__acornPlus`；正式构建里为 false，打包后不含。
- `ImageAttachments` 去掉两处 `isMobile` 排除；`TaskSheet` 新增 `TaskImagesBlock`（「＋ 图片」+ 缩略图）与子任务行 compact + 小加号 + 原地展开；`QuickAddSheet` 草稿图片（与 QuickAddBar 同一套：处理中不让记、记时复查容量、记完清空）；`MobileRow` 行尾缩略图与张数。设置「数据」里图片空间 / 管理图片 / 已完成自动移除云端，原样随 Plus 出现。
- 去冗余说明：账号纸「下次打开还认这台手机」→「自动登录」并去掉解释，删「让提醒准时响」行与退出说明；四象限去副标题 / 图例 / 脚注，横轴写「截止」；更多页去副标题、格子说明、「按住可换位置」，登录卡「登录 / 多设备同步」；设置、统计去副标题；设置 `.set-hint` / `.set-desc` 手机隐藏，安卓不摆「导出与导入」节和应用目录路径；清单设置删「调整清单顺序 · 在电脑上长按拖动」；记一条 / 添加子任务占位只写名字，写法在「?」。
- 测试：`image-attachments` / `tilde-time` / `mobile-*` 按新口径改写，`mobile-v2.test.ts` 补 Plus 与去说明两组。

## 安卓 v1.16.0 · 2026-10-30

用户 10-30：「手机版直接发正式版，目前只有我一个用户」。此前 1.15.1-beta.1～5 的改动全部并入，beta.5 起：

- 手机第二版视觉层 `src/styles/mobile-v2.css`（三类选择器 `.shell.mobile .mshell` 提权）：分组大卡、行尾日期、重要性画在勾选圈、段标题去胶囊、＋ 与导航留白、滑动底色未让开时 `visibility: hidden`（修圆角处透红边）、设置收起时 `.set-fold-inner` 去上内边距。
- 今天 / 计划手机端改走 `parentRowsForToday` / `mergeParentRows` + `useFoldPlan(..., true)`；`RowList` 手机分支按 `pendingChildRows` 在母行下渲染 `MobileRow nested`，母行带 `parent={folded,next,onToggle}`。
- `MobileHead` 在所在 `.main` 上捕获 scroll，滚过 28 收 `.compact`、回到 8 内放开。
- `mobile/haptic.ts`（`navigator.vibrate`，仅 isMobile）；`swipe.ts` 新增 `onThreshold`，跨线只触发一次；`setPointerCapture` 抛错兜住。`build-android.sh` 幂等补 `android.permission.VIBRATE`。
- `TaskSheet`：属性块移到子任务上方并改胶囊样式；无子任务不写 0/0；底部加「完成」主按钮。
- `startAutoPull(mobile)`：手机只挂 visibilitychange → `autoPullIfDue`（同一间隔、先比修订号），不挂定时器和 focus；设置「自动同步间隔」手机可见。
- 手机四处 `dateOptions` 传 `dateShortcuts`；`DateShortcutSettings` 不再按 `hasDesktopFeatures` 隐藏。
- 四象限点色与 `.flag` 统一（p3 红 / p2 warn），手机文案「按住拖动安排」。
- 测试：新增 `tests/mobile-v2.test.ts`；旧版长相断言按新设计改写。DATA_VERSION 仍 8，只发安卓。

## Windows 未发布 · 2026-10-28

### 清单／需求方改成右侧卡片页（10-30，Claude专项）

- 侧栏「清单」「需求方」不再往下展开条目，点入口在主区打开总览页（`views/CategoryOverview.tsx`）：圆角卡片按原顺序排，显示未完成数、最近三件及日期、还有几件／已过期几件；从没放过事的写「还没有事」。整页从右滑入，卡片28ms错开跟上，悬停微浮。
- 卡片承接原侧栏条目的能力：点卡进入、HTML5拖卡换顺序（moveList／moveWho）、任务拖到卡上归清单或追加需求方；单个清单／需求方页左上加「‹ 清单／需求方」返回，同样滑入。侧栏＋新建后直接进入新建的那个。
- 侧栏删去清单／需求方条目与长按排序等不再使用的代码；标签分组保持原收展。手机端不受影响。

### 本月未标Claude的四项修正

- 修复闭合双引号后的/边界：候选的路径保护不再受引用内部斜杠影响；母／子新增编辑均支持，引用内部正文仍保护。
- 日期识别支持两位／四位年份年底与年末、相对／指定年份的第1—4季度末、本季度末和下季度末；两位年份固定按20xx，遵守~门槛、引号、合法日期和后写日期优先规则。
- 子行点外提交草稿并收起，保留母卡；同一行日期弹层、图片预览和分类创建不中断，定位入口的临时展开也可点外收起。
- 优化通用输入变更与撤销重做，减少未改动内容和图片的重复处理；输入框内仍使用文字自身的撤销重做。
- 长子任务卡片打字卡顿（Claude专项）：图片显示过滤按dataUrl缓存结论，子行重绘不再每键整段解码每张图（40张约180KB图首轮396ms→重复0.48ms）；子框补量高只量内容或展开态变化的框，30条展开时连敲4字量高132次→12次。

### 提前处理10-22到期任务

- 按用户追加要求，母／子标题编辑的/与@统一候选选择及新分类确认；裸/、部分清单名及大小写匹配可用，子清单保留追加归类语义。清除日期后隐藏已被点选覆盖的旧日期／时间预览，重写日期标记则恢复预览。

- 需求方候选匹配大小写无关，裸@与部分名字可选择；母／子新增和已有标题／独立需求方框复用补全，新名字必须确认，未确认片段不进入需求方预览。复用已有标准拼写，保留多需求方、双引号与输入法保护。
- 解析扩展后年年月日／月末／年底及已有节日口径；月份省略日号仍取1号，不合法日期保留原文，农历年份仍以既有表为界。
- 展开任务卡的日期按钮展示母手排日期／时间，较近的子安排单独标注；列表排序／分组继续使用最近待办日期，不改子任务继承或原始日期。
- 日期编辑补齐明确清除入口，同时取消待提交草稿并清钟点；新增在带默认日期的视图里也能显式清空；子清除恢复继承，侧栏清除沿用弹层撤销合并键，顺延菜单的向后语义保持。

### 10-21首批测试版内容

- 新增本机dateShortcuts可选设置，桌面六个日期入口统一读取；支持天数偏移、指定自然周/星期、月/季度/自然半年/年末，按周一至周五计算工作日。设置可增删、排序、命名、保存/取消/恢复默认，不改原有半年内解析或移动端菜单。
- Plus图片管理增加来源及完成状态四项多选；切换筛选清空选中，批量操作仅针对可见选择。按账号独立保存默认关闭的已完成图片清云偏好，只关闭全部引用均完成图片的云同步，本机数据保留；合并及409重试重新判断，撤回完成可恢复自动清理过的图，手动仅本机图不补传。
- AccountPanel使用应用内确认弹窗，保留操作范围、账号复核及错误处理；卸载组件或换账号取消待确认动作，云端下载同步锁正常释放，键盘事件不触发后台快捷操作。
- 快捷键改为独立弹窗录制与显式保存，最多三个实体键，处理系统注册冲突；录制暂停旧全局键，取消恢复，重置默认值，失焦不提交。
- 普通与Plus仍为一个Windows包，DATA_VERSION保持8；网页与安卓继续暂停，新设置不参与账号云端偏好同步。

## Windows 1.17.1 · 2026-10-20

- 合并下节1.17.1-beta.1的五项今日改动，并补齐13:16更新清单的账号操作、Plus图片管理和子任务紧凑间距；普通与Plus继续共用同一Windows安装包。
- 账号页移除常驻冗余说明，退出登录、删除本地数据、注销橡果账号分别提供按钮和确认；云端下载移到立即同步左侧，完成提示保留替换前备份路径。纯退出保留本机，明确删除本机不依赖联网或强制上传，确认提醒仅本机图片也会删除。
- 注销先由服务器确认删除橡果云端账号、账本、反馈、Plus申请／下载／授权、验证码与账号限流记录，再清本机并退出；同时清除反馈处理人邮箱快照及身份缓存。cdpandas统一账号、服务器访问日志与应用外备份明确保留，不跨产品删除共享账号。
- 新增图片管理，支持单张／多选删除和云端同步选择；20 MB用于云端图片空间，本机不设总量和张数上限。关闭图片云端同步保留本机图，整本同步、云端下载与未知字段兼容由共享图片控制元数据处理，DATA_VERSION仍8。
- 子任务图片缩略图靠近日期，日期、重要性及加图／删除操作使用统一紧凑间距；展开时完整文字与图片集合排布在同一步内。
- 原生清理只删除明确属于橡果的文件，未存在视为已清；文件占用、读取范围或设置写入失败会返回错误，不能假报清理完成。明确确认的本机删除支持本次已登录但关闭自动登录的会话，旧调用仍保留登录文件护栏；部分清理失败不允许旧内存重新写回已删数据。
- 已正式发布、同步GitHub和介绍页并安装本机，安装前后66任务／5清单、账本SHA和指针一致；121文件2886应用测试、5原生测试、103服务测试、163实际界面检查通过。网页和安卓入口继续暂停，未执行真实账号注销或本机数据清理。完整证据见`../_work/261020-1.17.1最终交付报告.md`。

## Windows 1.17.1-beta.1 · 2026-10-20

- 子任务支持逐条独立展开，默认一行显示标题；展开后完整显示文字，Plus图片在下方平铺。收起时缩略图移到日期前，无图步骤的日期、重要性仍对齐；整组收起留前三条的行为保留。
- 设置→账号新增本机云端检查周期：5分钟、1小时、6小时、1天，默认5分钟。定时与回焦检查遵循同一周期，成功上传后按实际时刻重排，避免编辑后4秒上传把下一次检查延至两倍周期；手动、启动、本机修改与安全退出同步保留。换号、登出、过期及账本失效时清理旧计时器和防抖上下文。
- 编辑已有母／子标题时即时预览日期、重要性、循环和归类，母任务在属性栏、子任务在行右侧显示；预览只读，确认后才写入，取消或账号／目标变化不留下草稿属性。
- 半角双引号、中文双引号、全角双引号内的内容按原文保留，不解析日期、重要性、清单、需求方、标签或循环；未闭合引号保护本行余下内容。补全、手机新增合并与快捷用语指南同步遵循保护范围。
- 母任务属性栏及分隔线由卡片底部移到备注下方、待办子任务上方，日期、循环等按钮和既有浮层操作保留。
- 正式版仍1.17.0，Plus继续通过同一Windows包按账号解锁；DATA_VERSION仍8，本机周期设置不参与云同步。网页与手机下载入口继续暂停，本轮不发布安卓包或网页版本体；共享解析源码待将来安卓新包承接，桌面交互不据此视为手机已提供。
- 已推管理员测试通道并安装本机；116文件2839测试、116项实际界面检查与31项线上验证通过，13图逐张目检。安装前后66任务／5清单、账本SHA和指针一致，最终exe与安装器payload精确一致；清单只读未代勾。

## Windows 1.17.0 / Web 1.17.0 · 2026-10-20

- Windows每版本仅一个完整安装包，Plus由`/api/me`可信账号资格解锁；正式/beta是独立版本通道。新增plus/plusCanToggle，旧ultra字段及历史授权记录保留兼容；仅verified Bower可在设置启停本机Plus，其他授权用户自动开启且没有开关。
- Plus开关和按账号缓存均在本机，不写账本；离线沿用当前账号最近确认资格；登出/换号/开关变化使在途图片操作失效。普通状态隐藏图片入口及内容，读取、编辑、同步、导出完整保留可选图片和未知字段，DATA_VERSION仍8。
- 待办母行按母任务及待办子中最近的生效日期/钟点排序；不覆盖母任务手排截止日，子任务继承只取原始母安排，顺延不会提前母截止日。同刻待办子重要性次排序、完成时间倒序保留。
- 构建固定统一包名，旧--ultra/--plus标志在构建前拒绝；普通和Plus共用一次原生编译。公共安装包校验后发布，同一字节副本自动提供给旧Ultra私有更新器，以便原有用户迁入统一包。
- 按用户新方向暂停网页和手机入口：介绍页网页版、安卓下载灰色禁用，10顶级卡文案聚焦桌面；网页构建替换为独立“正在开发中”弹窗入口，不初始化账号、任务、提醒或同步。Android1.15.0包和用户数据不变。
- 本轮将以下累计UI、母子展开、标题语法和图片缩略图合并进入1.17.0；1.16.1已公发的事实保留在下节，未曾上线的Web1.15.1候选不再单独发布。

### 10-20 先前发布与候选记录

普通Windows1.16.1此前已上传正式通道并发布GitHub；Ultra1.16.1只构建未上传，Web1.15.1只准备未部署。以下为那批源码实现记录，最终产品与当前入口以1.17.0为准。

- Windows 普通与 Ultra 同为1.16.1；网页版1.15.1；安卓沿用1.15.0，DATA_VERSION仍8。10-15～16累计改动随本次正式发布，产品日志已改写为正式摘要，Ultra条目按edition过滤。
- 桌面Plan/Today先显示母任务，箭头展开全部待办子任务并缩进，母行保留；默认折叠单独保存本机偏好，不改变其他列表、手机和账本。保留搜索、日期分组、当前卡位置、完成、键盘、拖动和多选；顺延只改实际过期日期的所有者。
- 待办子统一按生效日期、钟点、重要性、原序排列；无日期后置，显式无重要性不误继承，母重要性变化立即重排。已完成记录继续按实际完成时刻倒序。
- TaskCard子行删除放弃按钮；Ultra原位置小加号打开多选图片窗口，保留文字输入粘贴/拖入。选图开始即绑定账号、目标与草稿版本，取消、换账号、删目标或切换组件后不写旧结果；压缩、容量、预览与无损兼容管线复用。
- 网站说明同步实际母子结构、直接标题编辑与坐标四象限；日期例子补~，不再沿用旧整句编辑入口文案。

### 10-15～16 累计实现记录（随本次正式发布）

本批最终整合验证：103文件2670测试和typecheck通过；追加右键取消后15场景测试及真实坐标交互87项通过，10张新图已目检。折叠/完成55项和图片70项沿用10/11同源证据，追加只修改四象限取消交互。浏览器合成组件检查不替代Windows系统剪贴板、资源管理器拖图、全局热键、置顶护眼及真实邮件/验证码下载体验。

### 本批 A · 四象限改为可操作坐标平面（已交付测试包、待核）

- 替换原四张任务卡列表，采用重要性纵轴、截止日期横轴；高/中/低/无四级独立带，中低分界y50。日期越近越靠右，未来以凸映射 `x=10+180/(d+3)` 压缩远期，今天70、明天55、后天46；明天/后天边界恰在x50，保留原紧急判据。逾期在右侧独立可逆段，无日期在左侧独立带；手机/窄窗减少日期刻度。
- 只显示可执行点：母任务有未完成、未放弃、未删除步骤时只列这些子任务，没有待办步骤才列母任务；完成/放弃/删除的母任务与习惯不出点。点按稳定行ID在所属日期单元与重要等级内散开，刷新、窗口尺寸或增加别的记录不使原点漂移；147点压力场景保留全部点，重叠不宣称能逐个鼠标直点，逐Tab仍可到达。
- 拖动只预览，松手才按真实变化的轴更新母/子属性；左键按住时点右键立即取消并回原位，松键顺序及长按都不会误保存、误开详情或弹菜单。指针取消、失焦、账号或目标变化也取消，同日/同级移动不固化继承。空格进入键盘调整、方向键改日期/四级重要度、回车保存、Esc取消；点击/回车打开原任务详情，子点定位到对应步骤。
- 展示原始合法日期支持0001..9999；鼠标/键盘新生成日期遵守现有1900..2999输入范围，使用UTC公历步进避免夏令时及0..99年份偏移。未动日期轴时完整保留全年/多年原值和时分。子任务拖入无日期带仍表示恢复母手排日期继承，预览明确提示继承，并按继承后的有效日期落点，不新增「显式无日期」字段。
- 纯模型14测、独立性质审查12组已通过；真实App浅深、窄窗、390px、空本、147点、子详情及拖动/右键取消/键盘最终87项检查通过，空态提示叠印已修并复验。最终普通1.16.1-beta.12、Ultra1.16.1-beta.13已安装并推各自测试通道，本机当前Ultra13。

### 本批 B · 子任务折叠与备注高度修复（已交付测试包、待核）

- 待办子任务超过3条时可收起为排序后的前3条，并显示剩余条数；3条及以内全部保留，新增入口持续可用。折叠偏好只存本机，不改账本；从坐标子点打开详情时临时展开并定位对应步骤。
- 修复备注/输入框的多余空白：备注从一行撑起，已有内容、后续编辑及窗口宽度变化时重算高度，长备注保留最大高度与滚动；标题和子任务自动增高、Shift+Enter等既有输入行为保留。

### 本批 C · 已完成记录按真实结束时刻倒序（已交付测试包、待核）

- 已完成页、TaskCard已完成步骤、今日已完成小列表、日历完成预览及完整议程统一按实际doneAt倒序，后完成的在上；放弃筛选按droppedAt，全部筛选按各条实际结束时刻，保留原时间分组及完成/放弃/全部筛选。
- 同刻稳定保留原顺序，缺失/非法时刻后置；已完成页未知时间留在更早尾部且不显示伪日期，日历不编造完成日。老子任务没有自己的戳时可沿用已完成母任务的有效戳，不用createdAt/updatedAt代替；编辑旧记录文字不会跳到顶部。
- 比较按实际毫秒而非ISO字面字符串，带不同时区的时刻也能正确排序；只构造显示顺序，不重排原账本数组，不补写旧数据。定向9文件259测、typecheck通过，包含真实completeTask置顶、updateTask改旧标题不跳位及桌面TaskRow/手机MobileRow共用排序。

### 全办公界面重设计（待核，普通/Ultra共同）

- 实际组件统一现代sans标题、中性浅深底面、8/12/16圆角、控件高度和SVG图标，保留六套accent及淡风景，移除纸纹。桌面壳、页头、任务列表、设置、账号、登录、搜索、命令、更新/指南/护眼等浮层与独立窗口同步采用统一尺度。
- 任务行的标题、勾选、日期/重要性对齐；任务卡按标题/备注/归类/子任务分区；待办步骤原位折叠时保留前三条，新增栏保留，133条步骤压力场景覆盖。记一条和Alt+Space整理输入、标记选择与语法预览，日期/循环/顺延/标签浮层统一排版。
- Calendar新增独立工具栏、任务钟点和真实持续议程；拥挤日+N显示完整记录，宽屏侧列、窄窗下排，展开原TaskCard后进入可见区域。月周/筛选/拖动改期/完成日口径不变。
- Habits保留今天要做/重复计划/今天不用做，桌面按固定七天列对齐；详情月历与编辑分栏，手机原行和抽屉不变。Stats按概览、热力/趋势、清单/人物分布双栏组织，1120双栏/880单栏，完成与放弃仍分开。
- Quadrant最终采用本批A的坐标平面，四级重要度与非线性截止日期共同定位可执行母/子点，替换原四卡列表。ListView回收站抽成独立TrashRow，恢复优先、保留期限单列，母/子记录同一结构；手机操作下排。
- 手机共有字体、底面、圆角、控件和内容页跟随；标题直接解析、独立子归类与分类确认弹窗仍待手机专门跟随。安卓现包1.15.1-beta.4、网页版本体1.15.0均未新发布，不能把共享源码变更当成上线。
- 此前完整重设计证据：内容页定向11文件313测、typecheck通过；隔离Edge合成组件18场景/182断言/120图覆盖normal/Ultra、1440/1120/880/390、浅深和空本，并修复手机旧flex规则把新标题压成零高的联动。这是此前批次证据，本批A/B/C的最终整合数字另补；合成图不能替代原生系统快捷键/安装更新。
- 本批最终普通1.16.1-beta.12、Ultra1.16.1-beta.13已分别安装并上传各自测试通道，含全办公UI、图片粘贴/拖入、坐标四象限与右键取消、留三和完成倒序；两次安装各自账本66任务/5清单、SHA和指针前后一致，服务器清单SHA与本地包一致。内部候选beta.9未安装/上传，因空态小修重新构建；10/11交付后追加右键取消，升级本记录两版。普通正式版仍1.16.0；本文与beta日志累计相对正式版的最终行为。

### Windows Ultra 与网站私密下载（待核）

- Windows独立edition构建，共享数据及普通功能，图片可选字段保持DATA_VERSION8；普通版无图UI但无损保存。
- 主任务/子任务/记一条/Alt+Space在实际文字输入处粘贴或拖入图片自动附上，不提供附件文件选择入口；JPEG压缩、8张/所有者及20MiB新增图限额，异步目标与账号校验，预览与移除。两版无图时界面一致，记录小窗同为210，含图/处理时扩为330。
- SQLite持久化自然日验证码申请，固定Bower收件，验证码正确立即授权、Bower可信账号默认授权；三次申请到期未完成下载仍锁七天，完整传输+SHA确认后清零；包存私有目录。App静默处理授权不可用状态，手动检查仅给通用重试信息；管理后台可只读识别授权来源、验证与完整下载状态。
- 网站普通/Ultra选择、登录回跳、明确申请、向管理员获取验证码、完整下载校验和过期/锁定提示；不改共享平台脚本。
- 获授权账号账本32MiB、普通5MiB，nginx40m；同步正文等待120秒，空闲修订号检查及在途上下文保护。
- 独立edition更新渠道及私有发布脚本；普通/Ultra包仍处于beta验收，未发布普通正式版本或网页版本体。

### 普通功能累计（相对桌面1.16.0）

- 桌面侧栏保留清单／需求方／标签分组，统一入口行/前置加号与展开/数字右对齐；整组拖动实体横条，邻项实时让位，松手持久化、Esc/指针取消回滚。右键别名/隐藏，功能区设置两排小按钮恢复；组内拖动与任务拖入动作保留。
- 新建清单与人物统一确认名称、颜色和图标，覆盖加号、快速记事、标题识别与独立小窗路径；取消不留下半份记录。
- 10-16追加：主／子任务直接编辑标题解析显式快捷标记、未提字段保留，移除整句改；子任务新增可选归类字段，需求方／清单去重追加、末尾小签可删除，不改母任务归类。
- 设置外观改主题、侧栏改功能区设置，反馈为最后一张可折叠卡，关于始终最下；护眼预览在卡片标题右侧。长子任务已直接实施在TaskCard，可原位收起为前三条并记住本机偏好，133条真实组件合成步骤已验。
- 桌面护眼提醒默认关闭，可选小窗或全屏；每20分钟，10秒准备后20秒倒计时，可预览、跳过。独立桌面窗口，托盘常驻由系统时钟驱动，唤醒不补发积压提醒。
- 三端读取数据、云端恢复共用加载页；初始化主题提前，切页标题与正文一起淡入，尊重系统减少动效。
- 新增只读 taskDue/taskTime：母任务手动日期优先，否则使用未完成、未删除、未放弃子任务的最近安排。清单、日历、搜索、统计及顺延统一显示语义；手机详情同时标注「最近子任务」，编辑仍只读写手动日期。未安排兄弟步骤不继承推导值，不写回用户日期；坐标四象限的可执行子点仅继承母手排日期。
- 主、子任务新增时间解析一致，支持正文紧贴半角/全角波浪号；保护URL、文件路径和数字范围，去除子任务误删正文「每／每月」的逻辑。
- DATA_VERSION仍为8；安卓/网页共有改动已累计到各端待发布说明。正式版未发布。
- 打包时版本计数与固定名安装包先写临时文件再替换，避免覆盖中断损坏原件。
- 最新已交付为普通beta.7/Ultra beta.8，完整UI及图片粘贴/拖入已安装上传各自测试通道；介绍页Ultra下载已发布，生产只读33项检查为此前发布证据，本批最终发布检查另记。所有用户验收项仍待核，真实账本由用户自行勾选；普通正式版/安卓新包/网页版本体本轮未发布。

## 桌面 v1.16.0 · 2026-09-23（安卓 / 网页仍未发布，接在 v1.15.0 之后）

> 用户 09-23 说「桌面版本APP正式release」，号定 1.16.0（用户选的：反馈入口、头像账号面板、账号并进 cdpandas、自动取回、
> 习惯页「重复的计划」、循环自定义都是新入口 / 新机制）。这一节下面所有批次桌面都随 1.16.0 发出；安卓停在 1.15.1-beta.2、网页停在 1.15.0，
> 这些改动对那两端仍是「未发布」。DATA_VERSION 没动（仍是 8），所以只发桌面不会让另两端弹「已有更新版」。
> 发布同时：桌面 beta 那段更新日志改写成给使用者看的 1.16.0 条目（6 张卡）后清空；下一次桌面测试版从 1.16.1-beta.1 起数。
> 服务端：「橡果旧密码兜底」关掉（`acorn-sync.service` 加 `Environment=ACORN_LEGACY_LOGIN=0`，不写 `/etc/acorn-sync/env`——write-env.sh 会整份重写它）。
> 用户确认两位用户在 cdpandas 的邮箱、密码跟橡果一致，关掉对已登录的人没有影响（令牌照旧有效），下次在橡果里输密码由 cdpandas 核。
> GitHub Release：标签 `desktop-v1.16.0`，挂 `Acorn_1.16.0_x64-setup.exe`（用户 09-23：「发布的意思就是发布」——说发布就连 Release 一起发，不再等验收）。

- **三端各排各的号**（用户 2026-09-18 定）：真源 `versions.json`（`public` 三端公开号 + `beta` 测试版计数），
  vite 把整张表写进产物（`__APP_VERSIONS__`），打包脚本再盖一个「这一包是谁、几号」的戳（`__APP_BUILD__`，
  来自 `ACORN_BUILD_PLATFORM` / `ACORN_BUILD_VERSION`）。运行时 `core/version.ts` 按 `APP_PLATFORM`
  （网页构建 → web；安卓 UA → android；其余 desktop）挑自己那格。`model.APP_VERSION`、`updater.compareVersions` 改为转手导出。
- **测试版**：号 = 公开号下一个小修号 + `-beta.N`（1.15.0 → 1.15.1-beta.1）。`compareVersions` 认 semver 预发布段：
  同号测试版 < 正式版、beta 序号按数字比。界面上原来写号的地方测试版只写 `beta`（`shortVersion` / `displayVersion`），
  不露占位号、不加别的字（用户 09-18 改口，撤掉了一版「测试版 1（v1.15.0 之后）」的写法）。测试版开机不弹更新日志（`App.tsx` 的 `!IS_BETA`）。
- **打包入口** `scripts/build-app.mjs <desktop|android> [--beta]`：用 tauri `--config` 临时盖版本号（`src-tauri/tauri.version.json`，
  打完删、已 gitignore），不再手改 `tauri.conf.json`；测试版产物复制成 `安装包/橡果 beta 安装包.exe`（固定名、每次覆盖），
  计数只在真出包后落盘。`build-android.sh` 改用 `ACORN_BUILD_VERSION` / `versions.json` 安卓格 + `--config`；
  `publish-web.sh` 改读 `versions.json` 网页格，且拒绝发带 `-` 的号。`publish-exe/apk.sh` 的文件名正则本来就认不出 `-beta`，测试版推不上服务器。
- **更新日志三端各一份、全部重写**（用户 09-18 批「基本每个版本的说明都极差」）：内容挪进 `core/changelog-data.json`
  （`desktop` / `android` / `web` 各自已发布的 + `beta` 每端一段未发布的），`changelog.ts` 只管类型和 `changelogFor(platform, {beta})`。
  每一端只列它真拿到、且看得见变化的版本（电脑没有 1.14.2/1.14.3，安卓没有 1.9.x/1.14.1/1.14.3，网页只有 1.15.0）。
  写法照 `_work/约定.md` 第五节（对照了滴答清单、微信、Things、Craft 等二十来个产品的更新说明后定的）：新功能直接点名 + 日常例子，
  界面小调整合成一句，跟使用者无关的不写。测试版的日志第一块是 beta 那段（号用这台的测试版号，显示成 beta），上一个正式版挪进「之前的版本」；
  测试版里不再显示顶上「这台设备上是…」那句；没有新功能的版本不画小卡。测试版升级后照常弹出更新日志（撤掉了一版「测试版不弹」）。
  `tests/changelog.test.ts` 重写：按端校验版本、beta 第一块、被骂过的说法（「某一步」「点开一个」「手风琴」「圆点」「隔了几版」……）不许回来。
- **管理员测试版通道**（用户 09-18）：服务端 `/api/{desktop,android}/beta`，要登录，只对 `ACORN_ADMIN_EMAILS`
  （默认 bower.6868@gmail.com、skylar@cdpandas.com、1254823795@qq.com）回 `<端>/beta/latest.json`，别的账号回 available:false。
  `publish-exe.sh` / `publish-apk.sh` 加 `--beta`：包和清单放 `<端>/beta/`，文件名必须是测试版号，不碰正式清单和固定下载名。
  App：`fetchUpdate` 登录着就顺便问测试版，`pickNewest` 挑号大的（正式版一发，它比这一轮所有 beta 都新）；测试版那一路出错一律当没有。
  `build-app.mjs --beta` 打完自动推测试版通道（`--no-publish` 不推）；`versions.json` 加 `betaAfter`，正式版发过后测试版从 beta.1 重新数。
  服务端 09-18 已 `deploy.sh --code` 上线（35/35 测）；桌面 1.15.1-beta.4 已推测试版通道。
- 更新日志的「还有」撤掉：细节合成最后一张「体验优化」小卡（工程上的叫「工程优化」）；测试版那段改成逐条列出累计的每处改动（给开发者 / 管理员看）。
- 显示版本的六处（侧栏小标签、更新日志顶上、升级弹窗、设置「版本更新」摘要与面板、设置「关于」、云端设备名）**不带端名**，
  写法跟以前一样，只是测试版换成 `beta`（用户 09-18：「从哪个端进去别人自己知道什么端」）。
- 顺手修：`tests/web-build.test.ts` 还在找 9-17 之前那颗直链下载按钮（10 改成「一个按钮 + 平台弹窗」后就红了），对齐到新结构。
- 测试：新增 `tests/version.test.ts`（号码来源、测试版号、比大小、装着测试版时的更新提示）；`changelog.test.ts` 改为按端校验
  （每端最新一条 = versions.json 公开号、文件内按端有序且不重号、电脑看不到 1.14.2、网页只有 1.15.0）；`changelog-jump.test.ts` 加从测试版升正式版。64 文件 2092 测全绿。

**2026-09-21 这一批（账本「橡木开发」七组，只动桌面为主；手机要跟的记进 README「手机跟随清单」）**

- **顺延可选哪天 + 右键「调整日期」**（桌面；手机 09-22 跟上，见下一批）：
  `core/dates.ts` 新增 `weekendOf(today, weekendDay, shift)`（跟 `parse.ts` 内部 `resolveWeekend` 同一套算法，测试逐天对照）。
  选项清单本身 09-22 统一进 `core/options.dateOptions`（见下一批），这一批先加的 `postponePresets` / `adjustDatePresets` 和老的 `duePresets` 都已删掉。
  `store.ts` 新增 `postponeRowsTo(rows, ymd)`：按行落日期，母任务行只有旧日期存在且新日期更晚才 `postponeCount +1` 并重算提醒；
  子任务行只改这一条，继承来的日期和钟点先落成自己的（走 `subTime`）；**不往前拉**：母任务行和子任务行都拿当下生效的日期（子任务自己的，没有就母任务的）比，选的日子不晚于它就跳过，
  一行都没改时只 toast「选的这天比原来的日期还早，没有顺延」、不写库、不留撤销；一次调用一次写库、一张撤销快照，toast「已顺延 N 项」可撤销。另有 `overdueSubRows(task, today)`。
  新组件 `PostponeMenu.tsx` + `postpone.css`：弹层 `createPortal` 到 body、fixed 定位、放不下反向弹（`.row-slot` 会裁切）；
  根节点吞掉 click / contextmenu / pointerdown / mousedown / dragstart（portal 事件会沿组件树冒泡回行）；点外、Esc、滚动、改窗口尺寸关闭。
  选项走 `dateOptions(today, {weekendDay, after})`，`after` 在开菜单那一刻从要顺延的行里取最早的有效日期（子任务按生效日期），所以过期的行第一项是「今天」、多选按最早的算。
  「选日期…」抽成 `components/DatePickRow.tsx`（顺延菜单和右键共用）：DateField，`onCommit` 只记草稿，点「确定」/回车才调一次；回车 `stopPropagation`，不冒泡去打开别的任务卡；
  「确定」故意不设 disabled（日期框停手 350ms 才落定，禁用的按钮收不到 mousedown）。
  挂三处：今天页逾期组「全部顺延 ▾」、多选浮条「顺延 ▾」（按件取母任务行）、`TaskRow` 行尾常驻「顺延 ▾」
  （`!isMobile && !dateOnlyTail && !doneDate`，且本行过期或它是收起的链头、这件事里有过期子任务；链头推 `overdueSubRows`；Ctrl/Shift 点仍走多选）。`Ctrl+→` 没动。
- **右键「整件事」菜单**：`TaskRow` 加 `whole` prop，`RowList` 的 FoldPlan 加 `solo`（整页只露一行的子任务行），`whole = fold.more.has(key) || fold.solo.has(key)`；
  `sub && !whole` 仍出子任务菜单，否则出任务菜单并带 whole，标题「整件事 · 名字」，日期和优先级改母任务、子任务字段一个不写。
  `UIState.ctxMenu` 加可选 `whole`，`openCtxMenu` 第 5 参 `opts.whole`。`ContextMenu.tsx` 两个菜单都删「推到明天」，「安排日期」改名「调整日期」，
  选项走 `dateOptions` + 末尾 `DatePickRow`「选日期…」+「清除日期」/「继承母任务」。`datePicking` 状态：日期框摊开时鼠标移出不收子菜单，移到「优先级」上复位。
  子菜单往左弹的判断任务菜单依赖 `[sub, datePicking]`；子任务菜单原来完全不会往左弹，补上同一套（日期、优先级两个子菜单，依赖 `[subOpen, datePicking]`）。
- **循环：「~每个月末」+ 自定义面板**：`parse.ts` 的 `repWeekly` / `repWeekend` / `repMonthly` 放宽成可带「个」；新增 `repMonthEnd`（`每个?月(最后一天|末|底)` → `{monthly, day:31}`，排在日期规则之前扫，免得「月末」被当成一次性日期）；
  新增 `repWeekBare` / `repMonthBare`（只写「每周」「每个月」，否定前瞻排除带下文的写法；「每月初」「每月中」这次不认），先按今天占位，state 的 `repeatBare` 记住占位，
  汇总时若句中写了日期就按 `st.due` 重算周几 / 几号并改芯片。都走 `~` 闸门。子任务残留清理正则 `每月?` → `每(?:个?月)?`。
  `recur.describeRepeat` 在 day≥31 时写「每月最后一天」，`syntax.repeatToSyntax` 同步输出「每月最后一天」，整句改能往返。数据模型、DATA_VERSION 不动（仍存 31 号，老版本小月本来就落月末，只是显示成「每月31号」）。
  新组件 `RepeatPicker.tsx` + `repeatpicker.css`（天 / 周 / 月三页，月页 1–31 加「最后一天」同为 day 31，`describeRepeat` 实时预览、周一天不选「好」按不动；
  `sameRepeat` 09-22 挪进 `core/options.ts`，这里转手再导出），渲染在调用方原有的 `.popmenu` / `.qa-picks` 里，外部点击判断不用改。
  菜单本身 09-22 统一成 `core/options.repeatMenu` + 新组件 `components/RepeatMenu.tsx`（见下一批）；`QuickAddBar` 删掉手写 `repeatLabel`，anchor 取 `pick.due ?? today`。
  顺手修 `TaskCard` `new Date(task.due).getDay()` 按 UTC 零点解析、西半球差一天，改 `dayOfWeek(task.due ?? today)`。`GuideContent` 补卡片「~每个月末 交房租」。
- **侧栏宽度可拖**（桌面 + 电脑浏览器网页版）：新 `core/sideWidth.ts`（键 `acorn-sidew`，带 `acorn-` 前缀被 `clearLocalPrefs` 扫掉、避开 useFold 的 `acorn-side-` 前缀；默认 232 / 180~360；存默认值时删键），
  新 `SideGrip.tsx`（role=separator，pointer 事件 + setPointerCapture，拖动中只改 `--side-w`，pointerup / cancel / lostpointercapture 写一次存储，只认左键，双击恢复默认，拖动时 body 加 `.side-resizing`）。
  `main.tsx` 在 createRoot 前 `applySavedSideW()`，第一帧就是记住的宽度。存 localStorage 不进 settings（settings 会同步到手机，各电脑屏宽也不同）。`.side-grip` fixed、宽 6px、`-webkit-app-region:no-drag`，≤760px 隐藏。
  侧栏竖向滚动条藏掉（09-22）：只在 `.side` 上加 `scrollbar-width:none` + `::-webkit-scrollbar{display:none}`，滚轮 / 触控板照滚；`.side` 桌面与窄屏抽屉共用，一次改两处；`.side-grip` 与 `Sidebar.tsx` 没动。
- **子任务可以写几行**（桌面）：`parse.ts` 的 ParseOpts 加 `keepNewlines`，内部 `tidyTitle` 不开时逐字等价旧代码，开时逐行清理、丢空行再用 `\n` 拼回；`parseSubtaskInput` 加可选第 5 参 `{keepNewlines}`（手机 4 参调用不变）。
  `SyntaxInput` 加 `allowNewline`（Shift+Enter 交给 textarea 换行、不调 onShiftEnter，补全下拉开着时 Enter/Tab 仍优先），`autogrow.ts` 新增 `keepLines`。
  `TaskCard` 新加子任务栏开 `allowNewline`、去掉 `onShiftEnter`；已有子任务标题改用 `keepLines`、Shift+Enter 放行。母任务标题、备注、整句改、记一条、快捷记浮窗都没动。其他显示多行标题的地方逐个查过（列表 / 日历 / 手机行换行显示成空格，导出与搜索不受影响）。
- **桌面导航重排**（用户 2026-09 定：计划 / 日历 / 今日任务 / 习惯，已完成进「更多」）：`Sidebar.tsx` 常驻组改顺序，「今天」改名「今日任务」（角标、拖上来改今天做照旧，日历不挂角标不接拖放），
  「更多」改为 已完成 / 专注 / 统计 / 回收站，`MORE_VIEWS` 用 done 换掉 calendar。`store.ts` 新增 `startView(mobile)`：桌面进 plan、手机仍进 today。
  `App.tsx` 的 `Ctrl+2~5` 改成 计划 / 日历 / 今日任务 / 习惯；`CommandPalette` 跳转项同序、「今天」改「今日任务」；`Today.tsx` 只改桌面大标题。日期意思上的「今天」一处没动；手机导航没动。
- **桌面右上角头像 + 账号小面板**：新 `AccountPopover.tsx`（`AccountCorner`，App 里 `!isMobile` 挂一次）。没登录画人形、点了 `openLogin("manual")`；登录后面板里改头像 / 改名字（只经 `core/profile.ts`）、立即同步、下次自动登录、
  「更多账号设置」（`forceFoldOpen("cloud")` + 去设置页）、退出登录（只接 `signOut`，保留本机）。清空本机、注销账号只在设置页（测试钉住）。
  点外 / Esc 关，改名半途 Esc 先退回原字；卸载时 cleanup 补存名字；session 变空自动收起。样式单独 `account-pop.css`，fixed、z-index 50（低于抽屉遮罩 89、弹层与网页提示条 100、写盘停手红条 300），
  `web-note-on` 时下让；`.shell:not(.mobile) .view-head` 右侧让出 44/46px。
- **设置页账号卡置顶、每次展开、改叫「账号」**（三端）：`Settings.tsx` cloud 节挪到第一、title「账号」、defaultOpen 从 general 挪来；节 id 仍是 cloud。
  `useFold.ts` 新增 `preferFoldOpen(key, prefix)`：同前缀已有别人的占位条就让位，否则只往内存 `pendingOpen` 写占位（不写 localStorage、不广播），Settings 用 `useState(() => preferFoldOpen(...))` 赶在各节 claim 之前；
  挂载那拍对凭占位条打开的那块补写记忆「1」。侧栏「数据异常」先 `forceFoldOpen("data")`，账号卡让位。文案里「云账号」都改「账号」（含手机 `AccountSheet` 一句）；`AccountPanel` 那句说明两端通用、不再包 isMobile。
- **名字和头像跟账号走**：`model.ts` 新增 `Profile {name, avatar, updatedAt}`，AppData 顶层可选 `profiles?: Record<规范化邮箱, Profile>`（不进 defaultData，DATA_VERSION 仍 8）；`settings.profileName/profileAvatar` 标为旧字段。
  按账号分键而不是单条，免得换账号合并时上一个账号更新的那条盖掉新账号的。`merge.ts` 新增 `mergeProfiles()`：键取并集逐个比，`updatedAt` 晚的整条赢，一边缺 / 形状坏不覆盖另一边，时间相等比 JSON 保证两端算得一样。
  `syncNow` 的采纳条件改为 `changed || profiles 变了`（否则只有头像变时落不到本地）。新 `core/profile.ts`：`getProfile` / `setProfileName` / `setProfileAvatar`（只收 `data:image/`、上限 200K 字符、新戳总比上次晚）/ `avatarInitial`（唯一定义）/ `shrinkToAvatar`，
  `adoptLegacyProfile` 只在这台还没有任何账号的条目、旧字段非空、已登录时搬一次（戳 1970）。`store.setProfiles`（skipUndo），撤销时保留当前 profiles。
  老客户端 1.15.0 会原样保留未知的 `profiles` 键；它的撞名规则是本地赢，可能把云端推回旧的一条，下一轮新版比 `updatedAt` 再推回来，不会丢，老设备升级后消失。
- **桌面自动取回云端**（桌面 App + 电脑浏览器网页版）：`syncCtl.ts` 新增 `autoPullIfDue` / `startAutoPull` / `stopAutoPull`，窗口回到前台取一次（距上次同步不足 60 秒跳过）、登录期间每 5 分钟一次；
  没登录、离线、被服务端挡着等升级、正在同步都跳过；`lastAutoPullAt` 在发送前就记，focus 与 visibilitychange 连着来只跑一轮。只调 `syncNow`，出错不弹窗。`initSync` / `adoptSession` 里启动，`signOut` 与登录过期时停；手机不启动。`main.tsx` 原有的每日补一轮照旧并存。
- **三处样式修复**：手机子任务 `.msh-sub` 补 `touch-action: pan-y`（详情纸是 pan-x pan-y，横向拖动在 setPointerCapture 生效前就被系统当滚动收走、pointercancel），订正 `mobile.css` 那句错误注释；
  手机日历周视图展开区 `.cal-wfold` 内标题 / 小字 / 圆圈按比例缩到跟预览行一致，手指可点仍 44px（分隔线覆写要写在原 56px 规则之后，靠源码顺序生效）；
  更新弹窗 `.up-skipped` 没有样式导致贴边，换成现成的 `.update-note`，`.update-foot` 内边距 20→22px。
- 有意按新口径改写的旧测试：`polish-fixes` / `date-presets` / `mobile-shell` / `commit-guards`（顺延与调整日期）、`mobile-quickadd-syntax`（repeatLabel → describeRepeat）、`row-tail`（子任务标题 keepLines、SyntaxInput 解构改名）、
  `quickadd-dialog`（Ctrl+2~5 新顺序）、`mobile-account`（名字头像经 mergeProfiles、avatarInitial 只一份）、`settings-layout` / `login-page`（账号卡置顶、说明两端通用）。
  新增：`postpone-presets`、`repeat-picker`、`sidebar-resize`、`subtask-multiline`、`desktop-nav-order`、`desktop-account`、`profile-sync`、`auto-pull`、`update-dialog-align`。

**2026-09-21 第二批：账号并进 cdpandas + 反馈（服务端已上线；App 三端未打包；介绍页未发布）**

- **服务端 · 账号转接 cdpandas**（`server/app/main.py` + `app/account.py`）：`/api/auth/*` 路径与请求体一个字没改（老客户端照用），
  里面转给 cdpandas 账号后端，橡果只做三件事：翻译回话成 `{error, message}` + 状态码、按邮箱找或建橡果自己的 users 行（vault 仍挂橡果 user_id，不迁移）、
  签**橡果自己的**令牌（60 天、token_epoch 照旧；已发的令牌继续有效，cdpandas 令牌用完即弃）。原始客户端 IP 经 X-Real-IP 转给 cdpandas 做失败计数和 IP 黑名单。
  新错误码：注册 `409 already_registered`（以前回 202 装作发了信，现在 cdpandas 本来就回 409）、验证 `409 already_verified`、登录 `403 unverified`、
  cdpandas 连不上 / 超时 / 5xx → `503 account_unavailable`（不是密码错）。过渡兜底：cdpandas 说密码不对但橡果库里旧密码对得上仍放行、响应带 `legacy:true`，
  `ACORN_LEGACY_LOGIN=0` 关掉。`/api/health` 带 `account:"cdpandas"`。
- **服务端 · 管理员口径**：`is_admin(user, fresh=False)` = 邮箱在 `ACORN_ADMIN_EMAILS`，或最近一次经 cdpandas 登录时它说是管理员（`cdp_admin`，登录时刷新 `cdp_admin_at`）。
  测试版通道 `/api/{desktop,android}/beta` 用不看新鲜度的那一档，所以 cdpandas 管理员登录过一次就能收到测试版；
  反馈后台用 `fresh=True`（`ACORN_CDP_ADMIN_FRESH_HOURS`，默认 24 小时），免得 cdpandas 撤了管理员后拿着 60 天的旧令牌还能看所有人的邮箱和原文。
  `/api/me` 加 `isAdmin`、`feedbackAdmin`（= fresh 那一档）、`displayName`、`account:"cdpandas"`。
  `DELETE /api/account` 只删橡果云端数据、橡果那一行和他的反馈，绝不动 cdpandas 账号，返回 `cdpandasAccountKept:true` + `message`。
- **服务端 · 反馈**：`POST /api/feedback {text, platform, version, device}` → 201；text 去控制字符后 1–2000 字，platform 白名单 desktop/android/web，
  version ≤32、device ≤64；每人每小时 `ACORN_FEEDBACK_PER_HOUR`（默认 20）条，超了 429。错误：400 `empty_feedback` / `feedback_too_long` / `bad_platform`，429 `too_many`，401。
  管理员接口 `GET /api/feedback?status=open|all&limit=&before=`（时间倒序、按 id 翻页，带 `open` 未处理总数）与 `PATCH /api/feedback/{id} {done}`（记 `done_at` / `done_by`）。
  认管理员两条路：橡果 Bearer 令牌且已验证、`is_admin(fresh=True)`；或浏览器带来的 cdpandas 登录 cookie（`sbg_session`）原样转给 cdpandas `/api/auth/me`，
  按 cookie 哈希内存缓 60 秒、不落盘不打印，cdpandas 连不上后 10 秒内这条路直接当非管理员（防乱编 cookie 占满线程池）。不是管理员一律 404，跟没有这个接口一样。
- **App · 登录改口径**（三端同一份）：`useAuthFlow.ts` 新增 `UNAVAILABLE_TEXT` / `isApiErr` / `offer` 状态；`errText` 在 503 且 slug 是 `"error"`（网关回 HTML 页时 `cloud.call` 给的）
  或说明里没有中文时换成「账号服务暂时连不上，过一会儿再试」，服务端自带中文的 503（如改完密码那句）原样显示。注册 409 already_registered → 红字 + 「去登录」「忘记密码」（邮箱密码保留）；
  验证 409 already_verified → 回登录那步并提示；登录 403 unverified → 跳到填验证码、借现有重发自动再发一封；注册成功提示加「邮件来自 cdpandas」。
  `LoginPage.tsx` 新增 `ACCOUNT_LINE`，每步一句写在原灰字位置，布局不动。`cloud.ts`：`RemoteInfo` 加可选 `isAdmin` / `feedbackAdmin` / `displayName` / `account`（老服务器不回也不报错），
  `deleteAccount` 带回服务器回复，`needsLogin` 仍只认 401（503 不算要重新登录）。`AccountPanel.tsx` 注销确认框写明只删橡果云端数据、反馈一并删、cdpandas 账号还在；有 `cdpandasAccountKept` 时结果提示换新说法。
- **App · 设置里的反馈**（三端）：`Settings.tsx` 在「账号」后加「反馈」一节（现有可折叠卡片），新 `components/FeedbackPanel.tsx` + `core/feedback.ts`
  （`FEEDBACK_MAX` 2000 与服务端对齐、剩不到 200 字才显示字数、`feedbackPayload` 自动带 `APP_PLATFORM` / `APP_VERSION`（测试版是完整 beta 号）/ `deviceName`、`feedbackErr` 出错说法）。`cloud.submitFeedback`。
  401 时调新抽出来的 `syncCtl.expireSession()`（清会话、停监听、停自动拉取、状态改「登录状态已过期…」，本机数据不动；`syncNow` 也改用它），这一节变成没登录的样子，框里的字留着；
  503 / 429 不断开。样式追加在 `settings.css`。
  **App 里不设管理员入口**（用户 09-22 撤掉）：卡里没有「查看大家的反馈」链接和「先退出再登录一次」提示，管理员看反馈只走介绍页。`FeedbackPanel` 不再问 `/api/me`；
  `core/feedback.ts` 里只为这条链接服务的 `FEEDBACK_ADMIN_URL` / `isFeedbackAdmin` / `feedbackAdminStale` / `FEEDBACK_ADMIN_STALE_TEXT` / `openExternal` 与 `.fb-admin` 样式一并删了。
  `cloud.ts` 的 `RemoteInfo.feedbackAdmin` 字段、`whoAmI` 导出和服务端 `/api/me` 的 `feedbackAdmin` 没动（账号 / 服务端契约，介绍页照用）。
- **介绍页 · 管理员看反馈**（`网站/`，未发布）：`网站/assets/feedback-admin.js`，挂在 `index.html` 的 `<span data-feedback-mount hidden>`（「打开网页版」右边）。
  加载后先带同源 `acorn-auth` 令牌问 `/api/feedback`，不认再不带 Authorization 让浏览器带 cdpandas cookie；200 才换成「反馈」按钮 + 未处理数角标，普通访客什么也不出（控制台有浏览器自己打的 404，不是脚本错）。
  面板是 `<dialog>`：未处理 / 全部两页、每页 50 条「再看更早的」、每条原文 / 邮箱 / 端与版本 / 设备 / 时间、「标记已处理」「改回未处理」。
  字段一律 textContent 渲染不拼 innerHTML，被套 iframe 时整段不启用。线上 `/intro/` 只映射 index.html 和 `/intro/assets/*`，所以脚本必须在 `网站/assets/`。本地截图在 `../界面截图/介绍页反馈/`。
- 测试：新增 `tests/feedback-entry.test.ts`（21）、`tests/login-cdpandas.test.ts`（17，含真 `cloud.call` + nginx 503 HTML 页）；`settings-layout` 加「反馈」一节顺序，`auto-pull` 改查 `expireSession`。
  全量 77 文件 2378 测全绿，`tsc --noEmit` 无错。

**2026-09-22 这一批（选日子 / 选循环全应用一套、习惯页列出重复的计划、习惯频率、手机跟上；未打包）**

- **唯一一份选项清单 `core/options.ts`**（纯函数，今天 / 周末日 / 这件事的日期全由调用方传，不读时钟不读设置）：
  `dateOptions(today, {weekendDay, after})` = 今天 / 明天 / 本周末 / 下周末 / 本月末（「选日期…」由界面画，名字 `PICK_DATE_LABEL`）。先去重、后按 `after` 藏：
  「今天」被藏了，跟今天同一天的「本周末」也不顶上来；顺序固定不按日子排（月底那周「本月末」早于「下周末」仍排在后面，测试钉住）。
  `repeatMenu(anchor, current)` = [现值（不在常用项里时，kind current）] 每天 / 每个工作日 / 每周X / 每月X号 / 每隔几天… / 自定义… / [不重复（有循环时）]；
  `repeatCommon(anchor)`、`everyNDays(input)`（只收 1–365 整数，写 `{daily, every:n}`）、`sameRepeat`（每周天数排序后比，七天全勾 = 每天）。
  `core/dates.ts` 删 `duePresets` / `DuePreset`（手机切完后全仓已无调用）以及上一批的 `postponePresets` / `adjustDatePresets`。
- **桌面各入口切过去**：任务卡日期（主任务 / 子任务小签）、`QuickAddBar` 日期与重复、右键「调整日期 ▸」（任务 / 子任务）、顺延菜单（逾期组 / 多选浮条 / 行尾）、侧栏拖到「计划」的「安排到哪天？」。
  命令面板没有日期项，不涉及。任务卡、QuickAddBar、侧栏弹层里常驻的日期框就是它们的「选日期…」；没有常驻日期框的（顺延菜单、右键）用 `DatePickRow`。
  循环菜单抽成 `components/RepeatMenu.tsx`（可选 `items` prop，默认 `repeatMenu(anchor, value)`）：「每隔几天…」原地变「每 [ ] 天 · 好」、回车写入（回车 `stopPropagation`）；「不再循环」改名「不重复」，只在有循环时出。
- **`describeRepeat` / 习惯说法统一**：`recur.describeRepeat` 七天全勾说「每天」、乱序勾的按周日→周六顺序说；`habits.describeHabitRule` 直接调 `describeRepeat`（「每3天」「每月8号」不带空格，31 号「每月最后一天」）。
- **习惯页「重复的计划」**（桌面 + 手机）：新 `core/repeating.ts` 的 `repeatingRows(d)`（单独成文件，因为要用 store 的 `aliveTasks` / `aliveSubtasks` / `rowDue` / `rowTime`，放 habits.ts 会跟 store 互相引用）。
  口径：母任务带循环、没做完没放弃就出一行（有子任务也只占这一行）；它底下自己带循环、没做完没放弃没进回收站的子任务各出一行「母 › 子」；按生效日期 + 钟点排，没日期沉底，同刻按标题。
  两端都用 `RowList` 渲染、传空折叠方案 `NO_FOLD`（每条循环都要露出自己的日期）；桌面展开位置 `cardAnchor(planRows, ui.expandedId)`，就是计划页那张内嵌 TaskCard，习惯详情原来的本地 `expandedId` 没动。
  勾完成走原有「推到下一次」。行尾不加「下次」前缀（要改 TaskRow，这次不动）。
  习惯行加「下次 周三」「下次 10月1日」（`habits.nextHabitDay` / `describeNextDay`，今天该做没打卡的不写；跨年写全年份）；「今天不用做」按下一次排（`sortHabitsByNext`）。
  手机那句在 `.mhb-side` 里七个点上方（`.mhb-next` 最宽 150px，名字栏收窄让位）。副标题 / 空状态文案见验收单。
- **习惯频率**：`habits.habitRepeatMenu(today, current)` = `repeatMenu` 去掉「不重复」、anchor 用今天；`RULE_CHOICES`（一三五 / 二四六 / 每 2 天 / 每 3 天）删掉。
  桌面新建行与详情用 `Habits.tsx` 里的 `HabitRulePick`（按钮 + `RepeatMenu items=`）；选择器 `.hb-add select.hb-add-rule` → `.hb-add .hb-add-rule`、`.hb-edit select.input` → `.hb-edit .hb-rule-pick`。
  「今天不用做」那组变淡只作用在 `.hb-row.off > .hb-head`，展开行 `position:relative; z-index:1`，菜单不再半透明、不被下面的卡盖住。
  手机 `HabitSheet` 周期胶囊按同一顺序，「每隔几天…」「自定义…」在胶囊下展开（自定义直接嵌桌面 `RepeatPicker`，样式 `.mhs-custom`，补了 hover / 选中 hover / 按下三条）；
  存着的非常用规则一直留在最前面可点回；保存改用 `sameRepeat` 比较（每周天数只是顺序不同不算改动）。数据格式不变，仍走 `setHabitRepeat` / `addHabit`。
- **手机（安卓 + 网页手机界面）跟上**：任务详情、记一条、动作单「安排日期」走 `dateOptions`（390 宽三列两行），动作单「选个日子」改名「选日期…」。
  左滑「推明天」、动作单「推到明天」→「顺延」，今天页「全部推到明天 →」→「全部顺延 →」，三处都开新的底部小纸 `mobile/PostponeSheet.tsx`（`PostponeSheetHost` 挂在 `App.tsx`）：
  `sheetStore` 新增 `{kind:"postpone"; rows:{taskId, subId?}[]}`（排在 habit 前，老测试要求 habit 收尾）；纸里只存 id，点选项时 `resolvePostponeRows` 现找（删 / 完成 / 放弃的跳过，一行不剩自动收纸），
  落库同样走 `store.postponeRowsTo`，下限同桌面；动作单先 `closeSheet` 再 `openSheet`，选完全收。已完成 / 已放弃的事动作单不出「顺延」。长按收起的整件事那一行仍只推那一行（这次不改）。
  「重复」换成新组件 `mobile/RepeatOptions.tsx`（任务详情 + 记一条共用）：「每隔几天…」下面长出数字输入（`inputMode` 数字、1–365）；「自定义…」用组件本地开关叠一张底部纸放 `RepeatPicker`（格子放大到 390 宽约 46×44），
  不进 `sheetStore`——`TaskSheetHost` 只在栈顶时开，往栈里推一张会把底下的任务详情卸掉、日期段顺延结算也会提前触发。配合叠纸，`Sheet` 的 Esc 只收 DOM 里最后一张 `.msheet-back`。
- **数据**：`DATA_VERSION` 没动，数据模型没变。
- **流程上要记的**：`core/dates.ts`、`views/Habits.tsx`、`App.tsx`、`components/RepeatMenu.tsx` 这四处是用脚本整文件读写回去的（违反「不直接开 w 覆盖写」），写前各自确认没有别人的未提交改动，写后逐个 `git diff` 核过只有本组改动。
- 有意按新口径改写的旧测试：`date-presets`（安排日期、五处入口，`duePresets` 换成「已不再导出」守卫）、`postpone-presets`（原两组 presets 与源码守卫；手机「全部顺延 →」开小纸）、
  `polish-fixes`（右键和侧栏）、`repeat-picker`（`repeatCommon` / `repeatOffList` / `const wd` 守卫；手机两张纸共用 RepeatOptions）、`commit-guards`（日期框名单 PostponeMenu → DatePickRow，全仓 8 → 9 处加 PostponeSheet）、
  `mobile-sheets` ①、`mobile-shell`（左滑与动作单开顺延小纸）、`mobile-pages`（`RULE_CHOICES` → `habitRepeatMenu`、`HabitRulePick`）、`habits`（周期说人话改「每3天」「每月8号」、补 31 号与七天全勾）、
  `feedback-entry`（删「④ 管理员才有『查看大家的反馈』」整块，②③ 补「不再调 whoAmI、页面没有那两行字」）。
  新增：`options`、`habits-list`、`habit-rules`、`mobile-options`、`review-0922-picks`（第二轮复核 5 处样式 / 源码守卫），`sidebar-resize` 加滚动条隐藏一条，`recur` / `postpone-presets` 各补一条。
  复核后 `tsc --noEmit` 通过；全量 vitest 当时 82 文件 2442 测里 5 条红（1 条复核者自己写错数目已改；2 条 `commit-guards` + 1 条 `repeat-picker` 断言 `QuickAddBar.tsx` 的老写法，
  该文件现为 `changePick("due", …)`；1 条 `review-0921` 要验收单桌面说明写「还没打测试版、没装到这台电脑」，验收单已改）。

**2026-09-23 这一批（计划页按日历分组 + 「~半年内」；随桌面 1.16.0 发出）**

- **计划页「按时间」改成 逾期 / 今天 / 本周 / 本月 / 半年内 / 更远 / 未安排**（用户 09-23 定）：原来中间三段是固定天数（一周内 7 / 一个月内 30 / 半年内 182），
  现在按日历切。`core/plan.ts` 的 `PLAN_BANDS`（天数表）换成 `planBands(today)`，每段给最后一天（含）：本周 = `dates.weekEnd`（本周日，周一开始的自然周，跟周末日设置无关）、
  本月 = `dates.monthEnd`、半年内 = 新增的 `dates.halfYearEnd`（月份 +6、取那个月最后一天：9-23 → 明年 3-31，9-01 也是 3-31）。
  每段只收上一段剩下的：右端点早于左端点（月底落在本周里，如 9-28 周一看本周到 10-04）时这一段为空，下一段从左端点接着收。组 key 改语义名 `week` / `month` / `half`（原 `w1` / `m1` / `h1`）。
  「逾期」没动（用户那句没提它，但去掉的话逾期的事就没地方去）；「按重要性」没动。
- **记事语法认「~半年内」「~半年之内」**：`parse.ts` 新增 `RE.halfYear`，走 `dates.halfYearEnd`，跟计划页「半年内」同一个右端点（用户：「要求一致，月份向上取整的月内最后一天」）。
  照样过 `~` 闸门，没打 `~` 原样留在标题；子任务里也认。用法页「什么时候做」加一张卡「~半年内 考驾照」。
- 手机的计划页也用同一个 `planGroups`，所以安卓 / 网页下次发版时一起带上（已记进这两端的 beta 更新日志）。
- 测试：`plan.test.ts` 按时间那组重写（用户给的 9-23 例子、月底落在本周里、今天是周日、400 天 × 404 个日子每条进且只进一组、800 天逐天核「~半年内」= 半年内那组的最后一天）；
  `parse-phrases.test.ts` 加「3b. 半年内」；`pin-expanded.test.ts` 那组原来拿真实今天算、改成钉死 2026-09-23（按日历切之后「三天后的丙」月底几天会跟两个月后的事同组），key 跟着改；
  `subtask-order-inherit.test.ts` key 改 `month`；`changelog.test.ts`「装着测试版时第一块是测试版」改成对每个攒着改动的端都核，另加「刚发完正式版、这一端没攒改动时测试版也只列正式版」。

## v1.15.0 · 2026-09-15

> 账本「橡木开发」里 9/20 及以前未打勾的 9 条，一次做完。第二位是因为**网页版是新的一端**（新入口新机制），
> 其余 8 条按规矩都是小修。Workflow 六波十路（第一波五路并行，其后按共用文件串行）+ 七维挑刺复核。

**G · 快捷语的时间要打 `~`（用户 9/14 拍板「严格：不加 ~ 就不认」）**
- `parse.ts` 的 `scan()` 按 `chip.kind` 加闸门（date / time / repeat 三类），新增 `licensed[]` 记「被某个 ~ 领进门的字符」。
  25 条日期/时间正则**一条没改**——闸门只有一处，以后新加的写法自动受管。
  半角 `~` 与全角 `～` 都认；一个 `~` 管紧跟着它的一整串（空格即断）；接不上时间词时 `~` 当普通字符留在标题里。
- `syntax.ts` 的 `taskToSentence` 生成 `~日期 ~钟点 ~循环`（三段各带一个 ~，中间有空格）；`UNSAFE_NAME` 加 `~～`。
  **这是最容易漏的一处**：不补 ~ 会让往返对账全线判不一致，所有带时间的任务掉进「快捷改」降级。
- 连带：`SyntaxInput` / `mobile/quickAddMerge` 两份 `TOKEN_RE` 认 ~ 作边界；`smoke.ts` 自检句；`GuideContent` 新增一节「时间前面打个 ~」（正反两张卡）+ 各节例句全改；三处 placeholder；`TaskCard` / `TaskSheet` 的子任务 placeholder。
- `tests/tilde-time.test.ts` 25 条（含「界面文案要跟规矩对得上」一组源码断言）。老断言「标题含日期词 → 不 safe」按新规矩如实改写。

**D · 「数据打不开」那一屏从死胡同改成有出路（最高优先级）**
- 根因：`App.tsx` 在画那一屏之前就提前 return，侧栏/设置页/更新弹窗/登录窗统统没上树，**那颗「打开设置」是个死按钮**（v1.8.0 起）。
- 新的 `DataErrorScreen`：显示当前数据文件夹完整路径 + 五条真出路（重试 / 去别处找找 / 换个文件夹 / 检查更新 / 退出登录），有数据时多给「导出一份 JSON」。`DataRescue` 那张选择卡能就地挂出来。
- `store.ts`：读成功就算成功——写盘/备份失败只给提示条，不再上墙；已登录且盘上没有账本文件时不再自造「工作/生活」两条清单（云端多出重复清单的来源）。
- `syncCtl.ts` 新增开机自动取回，**三道硬闸门**：盘上连账本文件都没有（不是「读出来 0 件事」）+ 已登录 + 云端有内容。取前留备份，取后侧栏给可点回执。现成的「是不是全新设备」判据不能用（它规定同步过的一律不算全新）。
- `Sidebar.tsx`：`revealCloudSection` 抽成通用的 `revealSetSection(节id, 锚点)`，「数据异常」那行跟「同步失败」一样能点。
- `tests/data-error-exits.test.ts` 28 条。

**C · 电脑任务卡：点卡片里别处，六个小浮层一起收**
- `TaskCard.tsx` 顶部那条 document mousedown 三岔路（顺序不能乱）：不是当前那张 → return；点到卡外 → 落库 + 收卡；**点在卡里且不在 `.popmenu` / `.pill` 上 → `closeMenus()` 只收浮层**。
- 带输入框的需求方 / 标签在收之前走 `commitWho` / `commitTags`。「放过 `.pill`」是硬需求：mousedown 早于 click，不放过等于按不动。
- v1.9.0 那三颗钉子原样保住并重新钉：任务卡 DateField 上不给 `onDone`、落库回调里不关浮层、点日历格留窗。

**I · 手机任务卡整体重做（用户 9/14 拍板，推翻 9/02 的「一件事一行，绝不折行」）**
- 圆角/投影/裁切从 `.mcard` 下放到每行的 `.swipe-wrap`，删掉行间发丝线，`.mcard` 退成透明容器——五个视图 JSX 一个字没改。
- `MobileRow` 改成「左边圈 + 右边一叠」：标题独占第一层、`line-clamp: 2`（约 32 字），日期/母任务名收到第二层；`--m-row-h` 从「固定高」变「最矮多高」；`PARENT_MAX` 6 → 14。
- 详情纸子任务：看的一档 `line-clamp: 2`，改的一档从单行 `<input>` 换成复用 `autogrow.ts` 的 `textarea`。
- 习惯页跟同一形制（有断言钉死）。首屏件数 9 → 6~7，是用户认下的取舍。

**H · 关掉安卓原生按下高亮，补自家反馈**
- 根因：全仓从没写过 `-webkit-tap-highlight-color`，安卓 WebView 用出厂默认的 Holo 蓝；`.set-head` 又通栏又直角，按下去就是一条蓝横杠。
- `base.css` 全局关掉（**全仓唯一一处，删了所有页面的蓝条一起回来**），然后按已有的成对写法（老式底色兜底 + `color-mix` 压深）补回：设置标题行**故意不铺底色**（铺了还是通栏横条，只是从蓝换成灰），改成标题和小三角变主题色；底部导航、更多页四宫格、顶栏按钮、版本日志手风琴各补一条。
- 从今往后手机上新加的可点元素，谁加谁补 `:active`。

**F · 更多页拖动换位：跟手 + 其他行让位**
- `touchSort.ts` **只增不改**（`useLongPressSort` 等桌面侧栏共用的一个字没动），新增纯函数 `slotOf / shiftOf / dropKeyOf / clampDy / settleDy / edgeScroll` + 新钩子 `useCardSort`。
- 落点线整条撤掉，落点改成「让出来的空位」；行的位移写在**行内 style**（每行各走各的距离），所以 `.mli.lifted` 里故意没有 transform。拖到上下边缘列表自己滚。
- `store.ts` 的 `moveBefore/moveList/moveWho` 落点参数放宽成 `string | null`（null = 排队尾）——不放宽的话拖到最后松手会停在倒数第二格。
- 拖动全程不写数据，松手且真换了位置才落一次。`tests/mobile-reorder.test.ts` 63 条（几何纯函数单独一节，jsdom 里 `getBoundingClientRect` 全返回 0）。

**B · 手机账号入口**
- `Settings` 加三个**可选**字段 `autoLogin / profileName / profileAvatar`，靠 `{ ...defaultSettings(), ...d.settings }` 自动补齐，**`DATA_VERSION` 仍是 8**（动了会把没升级的桌面端挡成 409）。设置天生不参与同步（`merge.ts` 的 `settings: local.settings`），所以这三样是「这台设备的事」。
- `MobileHead` 加 `account` prop（**只有 Today 传**），新建 `mobile/AccountSheet.tsx` 走现成抽屉栈。退出登录从四步变两步，接的是「只退出登录，保留本机」——**「退出并清空本机」永远只在设置 → 云账号，永远先过 `checkWipeGate`**。
- 头像走 `input type=file` + canvas 压到 128×128 JPEG（整份数据每次同步连它一起传，服务端单账号 5MB）。
- `autoLogin` 口径「缺字段 = 开着」（`v !== false`），老数据和桌面端升上来不会被踢下线；关掉的当场 `cloud.saveSession(null)`。

**A · 网页版（这一版走第二位的原因）**
- `platform.ts` 从两个开关拆成六个：`isMobile`（只说长相）/ `hasDesktopFeatures`（只说长相，= !isMobile）/ `isDesktopShell`（真装在电脑上的那个）/ `isWeb` / `canSaveFile` / `isWebBuild`。**判「按了要真管用」一律用 `isDesktopShell` / `canSaveFile`。** `inTauri` 真源从 `persist.ts` 挪进 `platform.ts`（`persist.ts` 转手再导出，全仓十几处 import 没改）。
- `persist.ts` 浏览器分支 localStorage → IndexedDB（上层一行没动）。三条规矩：没有 IndexedDB 那条路一个 `await` 都不许有（`store.test` 的防抖 400ms 钉着）、写成功就删掉 localStorage 那份、老数据自动搬家。新增公用的 `downloadTextFile` / `pickTextFile`。
- 四个「说的和做的不一样」修掉：设置页全局快捷键/导入导出、统计页导出按钮、账号面板导出、全局屏蔽右键（只留给 Tauri）。
- PWA：`manifest.webmanifest` + 192/512 图标（`start_url` / `scope` 都是 `/app/`）、`index.html` 那几行声明、`base.css` 的 `100dvh`（`@supports` 包着，老引擎那条 100% 必须留）+ `overscroll-behavior: none`。
- 「添加到主屏幕」引导住在 `MobileMore.tsx`（导出 `useAddToHome / AddToHomeNudge / hushAddToHome`，`MobileShell` 反向引用会成环）。关掉的标记 `acorn-a2hs-off`，必须 `acorn-` 开头（清空本机按前缀扫）。
- `webUpdate.ts`：网页版没有「检查更新」，改成轻量版本轮询 → 借现成 toast 提一句「有新版了，点这里刷新」。
- 发布：`vite.config.ts` 加 web 构建（`dist-web`）、`nginx-acorn.conf` 加 `location /app/`（`/`、`/api/`、`/download/` 三段不动）、新建 `server/deploy/publish-web.sh`（**不走 10 的 `publish_utility.py`**，那条通道校验工具页模板）。介绍页加「打开网页版」按钮 + iPhone 添加到主屏说明。
- 字体：网页版首屏 ~183 KB 可看可用，5.5 MB 字体后跟；桌面/安卓两端仍是本地文件，没改。

**E · 手机日历周视图，每天一张能摊开的卡**
- 每天从「一行」变「一张卡」：原来那一行原样当表头（收起来一个像素没动），底下接展开区，把原先钉在屏幕最下面那块清单的内容搬进来；`.cal-daylist` 改成只在月视图渲染，两处共用同一个 `DayRows`。
- 一次只摊开一张；切到周视图默认摊开今天（别回到 v1.12.0「下面全是留白」）。展开区**挡住点击冒泡**，否则 `MobileRow` 的右滑/左滑/长按会把卡当场关掉。
- 七行的高度仍写在 `.mshell` 自己那节——横屏视口 892px，760px 的媒体查询整段失效（有历史教训）。顺带修了「周三」标签在横屏下整个消失。

**这一版没做、明确留着的**
- 安卓开机广播 + 前台服务（「提醒不开 App 也能响」）：独立功能，通知栏常驻 + 耗电 + 国产手机逐层放行，要用户单独点头。这一版手机上的「自动启动」只给一句实话。
- 「卡片单独摘出来、不进 Utility」：那是 cdpandas 门户首页的卡片归属，代码在 10-Platform，已留言。
- 离线可用（Service Worker）、推送通知：用户明确说先不做。
- 版本 1.15.0；测试 63 文件 2037 条全绿（开工时 57 文件 1800 条）。

## v1.14.3 · 2026-09-09

> 用户问：「电脑版没更新对吧，这种情况下点开还是会弹出来更新到 1.14.2，这种怎么处理？」
> 装是没问题的（代码累积，1.14.2 里含 1.14.1），**问题在话没说到**：他电脑停在 v1.14.0，
> 升级弹窗只念服务器清单里最新那版的说明（讲的还是手机上的事），装完弹出的更新日志也只把最新一条做主卡，
> 中间那版专门给电脑做的改动（手风琴 / 设置重排 / 子任务排序）被折叠进了「之前的版本」——他会以为这次跟自己没关系。

- `updateStore` 新增 `prevVersion`：**必须在模块初始化那一刻读** `acorn-last-version`——`main.tsx` 的 `rememberLaunch()` 一跑就把它覆盖成当前版本了。
- `entriesSince(list, prev)`（纯函数，可测）：比 prev 新的都算「这次一起装上的」；prev 为空（头一次装）或算不出时退回原样「只讲最新一条」，不把整部历史糊人一脸。
- `ChangelogDialog`：这几版全做成主卡并列，顶上一句「你上次用的是 vX，这次一起装上了 N 版的改动」；剩下的才进「之前的版本」折叠区。
- `UpdateDialog`：装之前补一句「装完打开，更新日志里会列出这次一起装上的所有版本」。
- 版本 1.14.3；`tests/changelog-jump.test.ts` 9 条；全量 57 文件 1800 条全绿。

## v1.14.2 · 2026-09-09

> 用户放行安卓那条后单独一路（Workflow + 挑刺复核 + 回炉），把「手机版更新无法自动安装」真正修掉；顺带把 v1.14.1 那批手机端改动一起带上手机。

- **安卓 App 内安装改走 `PackageInstaller` 会话**（`src-tauri/android/InstallPlugin.kt` 95→458 行）：`SessionParams(MODE_FULL_INSTALL)` → `createSession` → `openWrite`（写完 `fsync`）→ `commit(PendingIntent)`；回执用**运行时注册**的 BroadcastReceiver（`ContextCompat.registerReceiver` + `RECEIVER_NOT_EXPORTED`，不改 manifest）；`STATUS_PENDING_USER_ACTION` 拉起系统确认页；终态带 `EXTRA_STATUS` + `EXTRA_STATUS_MESSAGE` 原话回前端。原 `ACTION_VIEW` 留作兜底（主路抛异常才走，界面标明「走的是兜底那条」）。
  根因：`ACTION_VIEW` 只是「把 APK 丢给系统安装器」，Activity 起了就算成功，**装没装成、为什么没成，App 一无所知**——所以此前三次都修不到点上。
- 复核挑出并回炉的 5 条：① **major** 整条会话（含 13MB 拷贝）跑在安卓 UI 主线程 → 挪进单线程 Executor，外层 catch 收 `Throwable`（工作线程漏异常 = 前端 await 永不返回）；② 注册接收器改走 `ContextCompat`（API 33 以下裸注册对外开放，别的应用能伪造终态）；③ 接收器/终态/会话号提到 companion（进程级），Activity 重建也丢不了结果；④ 回执按 `EXTRA_SESSION_ID` 认领、开新轮前先 `abandon` 上一轮（连点两次不会张冠李戴）；⑤ 验证包改名 `DO-NOT-SHIP`，避免误发。
- 前端：`InstallOutcome` 加 `install-failed`；`watchInstallResult` 轮询终态（1.5s × 200 ≈ 5 分钟）；`installStatusText()` 把「状态码 + 名字 + 系统原话」压成可截图的一行；`installFailureSay()` 把状态码翻成人话；成功清掉已下好的包，`INVALID` 也清（包本身坏），其余保留供重试。
- `scripts/android-dexcheck.py` 加字符串断言（`android.content.pm.extra.STATUS/STATUS_MESSAGE/SESSION_ID`、会话 action、`install_status`/`lastResult`），少一条就不收包。
- 版本 1.14.2；测试 56 文件 1791 条全绿；桌面与安卓两个包一起发。
- **真机未验**（本机无安卓设备）：只做到「编得过 + 类与 @Command 方法真在 dex 里 + 逻辑对照 Android 文档」。装不上时红字下那行灰字就是给 PM 截图用的。

## v1.14.1 · 2026-09-09

> 把 PM 账本里「橡木开发」逾期的那批做完（安卓 App 内安装那条他叫停了，没动）。Workflow 六路并行 + 逐路挑刺复核 + 硬伤回炉。
> 档位按用户 9/4 定的新规矩：这批全是小修与重排，只动第三位。

- **手风琴**：`core/useFold.ts` 加第四个可选参数 `group`，同组只摊开一块（模块级 owner 表当场分胜负 + `SOLO_EVENT` 广播 + `pendingOpen` 占位条给 `forceFoldOpen` 用）；不传 group 的调用方（侧栏四处）行为一字未变。`ChangelogDialog` 的「更早的版本」从原生 `<details>` 换成按钮 + grid `1fr↔0fr` 折叠壳（一次只开一条，`nextOpenOlder` 纯函数可测）；设置页各节改用同一套。
- **设置页重排**：行为 → **通用** 并置顶，「一句话记事」整节并入、在里面叫「快捷用语指南」；顺序改为 通用 → 外观 → 云账号 → 数据 → 导出与导入 → 版本更新 → 关于。用法页两个宿主（抽屉 / 独立窗）的标题跟着改成「快捷用语指南」，不再一件事两个名字；手机「更多 → 账号」跳设置时先 `forceFoldOpen("cloud")`，免得进去还要自己找。
- **子任务排序按生效日期**：`splitSubtasks` 原先只看 `s.due`，没自己填日期的（继承母任务）一律沉底——PM 账本里「Serge留学」那条就是这么被三条 9/30 挤到最后的。改成走 `subDue` 一份口径（自己填的优先，否则继承母任务），签名要求传母任务、漏传即 typecheck 报错；调用点全改，日历/已完成/四象限/搜索逐处核过。
- **手机日历周视图竖排**：一天一行（日期 + 这天的事真写名字 + 右边数量），标题栏宽度 360/390/430 实测能放 17/19/22 个汉字，所以写文字没退回「只显示数量」；超出挂「+N」；选中那行不再重复画预览（完整清单就在下面那块）。
- **手机导航换位**：底部五格改成 今天 / 习惯 / 计划 / 四象限 / 更多，已完成收进「更多」四宫格（日历 / 已完成 / 统计 / 回收站）；四象限升成常驻格后撤掉页头返回箭头，已完成降成子页后补上。
- **手机能拖动排序**：「更多」页的清单与需求方长按拖动换顺序，复用 `core/touchSort.ts` 的长按状态机，落库走桌面侧栏同一套（清单 `list.order` 会同步，需求方 `settings.whoOrder` 每台设备各排各的）。
- **手机更新日志弹窗**：顶端 42→110、高度 88%→76%、底部余量 59→93、圆角 14→22（390×844 实测）；桌面那份两张 PNG 的 sha256 完全相同，一个像素没动。
- 版本 1.14.1；测试 56 文件 1770 条全绿。
- **没做**：安卓 App 内安装（PM 叫停，等他放行）；因此这一版**只发桌面包**，安卓仍停在 v1.14.0。

## v1.14.0 · 2026-09-04

> 用户看完 v1.13.0 的尾巴清单点了两条：「「每周末」在子任务里认循环、森林主题里计划点和已完成点可以同色系但不能完全同色」。

- **子任务带自己的循环（DATA_VERSION 7→8）**：`Subtask.repeat`；`SUBTASK_SKIP` 去掉 `"repeat"`（每天 / 每周一三五 / 每周末 / 每月5号 / 每个工作日 / 每2天在子任务里都认，没写日期时 due 走 `firstOccurrence`，与整件事共用 `parseQuickAdd` 那一行）。
  勾完成 / 放弃一条带循环且有 due 的子任务 = 推到下一个落点且仍未完成（`store.advanceSub`，锚点 `max(旧 due, 今天)`，与 `completeTask` 同口径），判据放在 `applySubPatch` 这个咽喉，五条勾选路径自动覆盖；
  **故意与整件事不同：不留已完成副本**——子任务历史堆在母任务卡片里，一条每周重复的一年 52 行。
- 母任务转轮时子任务的处理抽成 `resetSubForRound`（三处共用）：普通步骤照旧清干净；**带自己循环的那步保住 due**（过期的推到今天或之后的第一个落点）——清成 null 等于留下「repeat 还在、锚点没了」的死规则。
- 循环标记：任务卡子任务行、手机任务详情、列表里拆出来的子任务行（`TaskRow` 的 `sub?.repeat`）三处都画。
- **日历那几颗点**：森林主题 `--ok` 与 `--accent` 是同一个色号（浅 #66875A / 深 #92B283），一格里计划点和已完成点完全同色。按用户要求「同色系但不完全同色」：不换色相，`.cal-dot.ok` 加 `opacity: .45`（不用 color-mix，老 WebView 也认，邻月那层 .45 叠加更淡正好）。
- 台账 `docs/数据模型变更.md` 追加 v7→v8 六栏；`tests/subtask-repeat.test.ts` 38 条、`migration.test.ts` +7、`mobile-calendar.test.ts` +2；共 50 文件 1616 条全绿。

## v1.13.0 · 2026-09-03

> 用户真机试 v1.12.0 后的第三轮（Workflow 五路并行 + 逐路挑刺复核 + 手机便捷输入一路）。

- **安卓 App 内安装从来没成功过**：`tauri-plugin-opener` 安卓端 `open()` 只做 `Intent(ACTION_VIEW, url.toUri())`，递裸文件路径无 scheme 无 mime → reject。改为 App 自己的 `InstallPlugin.kt`（FileProvider `${applicationId}.fileprovider` + APK mime + GRANT_READ；`canRequestPackageInstalls()` 为 false 先跳 `ACTION_MANAGE_UNKNOWN_APP_SOURCES`，回 needs-permission），lib.rs `register_android_plugin` + 主 App 命令 `install_apk`（注册失败不再让 App 崩，`include_bytes!` 编译期拦 .kt 缺失）；红字带系统原话；开完权限回来复用已下好的包（`acorn-update-ready`）。
- 🔴 **复核揪出：从 v1.11.1 起打的安卓包缺 `app.tauri.opener.OpenerPlugin` 类，装上即崩**——`gen/android` 的 `tauri.settings.gradle` / `app/tauri.build.gradle.kts` 是 8-24 生成的（只含 dialog/notification），robocopy 镜像回旧文件让 build.rs 不重生成。已补上 opener 两行；`build-android.sh` 每次镜像后删掉这两份让 build.rs 重生成，打完用 `scripts/android-dexcheck.py` 断言两个类都在。v1.12.0 的安卓包**不能装**，v1.13.0 起才对。
- 安卓图标拆 adaptive 两层（`icons/icon-manifest.json`：`android-fg.png` 无底板橡果占 40% 高 + `android-bg.png` 纯色；`android_fg_scale` 只影响安卓 7 的旧图标）。Windows 图标逐字节不变。
- **回收站收子任务**：`Subtask.deletedAt`，DATA_VERSION 6→7（台账 v6→v7 六栏）；`removeSubtask` 软删、`restoreSubtask` / `purgeSubtask`、30 天清理、`aliveSubtasks` 全仓统一口径（TaskRow 分母、SearchOverlay、搜索、日历、统计、导出）；回收站页列「母任务 › 子任务 · 还剩 N 天」；侧栏/更多的回收站角标数进子任务行。
- **便捷语**（用户批准并改三处）：周末/本周末/下周末（`Settings.weekendDay` 默认 sun，设置「行为」可选）、下下周X、N天内=N天后、N个月后、下月初/中/底/月末、下个月X号、明早/明晚/后天晚上（时段默认时刻，裸钟点跟时段走）、X前、今年年底/明年X月、每周末循环、节日（公历表 + 农历 2025–2030 查表 `core/holidays.ts`，今年/明年前缀）。`tests/parse-phrases.test.ts` 83 条。
- **手机**：顶栏 padding-top +22（标题离状态栏 34）；日历页月格 56 + 三颗点 + 网格下常驻当天列表、风景高度=顶栏高度；toast 在手机上半截在屏外（桌面 translateX(-50%) 没清）→ 改写并给 ＋ 让位；周↔月切换不再跳到上个月；记一条抽屉加回边打边认（chips 可 ×，打字优先，`mobile/quickAddMerge.ts`）+ 「?」举例卡片页（`GuideSheetHost`）。
- 登录：云端与本机内容一样（`merge.sameContent`）就不问、不说合并。
- 版本 1.13.0（1.12.0 的安卓包有崩溃隐患，直接换号）。

## v1.12.0 · 2026-09-03

> 版本号从 1.11.1 换成 1.12.0：1.11.1 当天出过两次包（第二次是同号重发），用户机器上已装第一次那份，客户端按版本号比对 → 不提示更新（1.10.0 那次同样的坑，第二次踩）。**包一旦推过更新服务器，任何再发都必须换号。**档位按用户定的规则算：这一轮不是微调（随手记两端退场、四象限独立成页、手机整套换样子），走中等档 1.12.0。

> 用户真机试完 v1.11.0：「总体上比之前肯定好很多，至少不是粗制滥造，但还是不够亲切、可爱、现代」+ 六条具体反馈 + 橡木开发里本周三条。
> 方向性的「质感」不猜：出了 A 软糯可爱 / B 清爽克制 / C 纸与风景 三张同页面画板（画布第二页）让用户选；这一版只做明确的修整。

- **`splitSubtasks` 未完成的子任务按日期排**（早的在前、没日期的沉底且保持原序、做完的不动），TaskCard / TaskSheet 共用同一函数所以两端一致。`tests/subtask-order.test.ts`。
- **更新日志顶上**：「再查一次」改叫「检查更新」并放到「✓ 你用的已经是最新版本」前面（用户点名）。
- **便捷语（本周末 / 周末 / N天后 / 下月初…）没插**：用户要先批准；候选清单在验收单里。
- **登录时选哪份档案**（Agent B）：云端和本机都有东西时不再问「合起来还是覆盖」，并排摆「云端的那份 / 这台设备上的那份」两张卡（件数、清单数、最近更新），选一份「用这份」或「合并两份（重复的只留一份）」。`loginCtl.signInWithLocalData` 重写：问之前 `cloud.pullOnly` 只拉不落；「用本机」走 `merge.keepLocalOverCloud`（云端独有的事和清单立墓碑，两边都有且云端更晚的重盖本机时间戳，免得下一轮同步翻案）；「合并」走 `mergeData → dedupeSameTasks（种类+标题+清单名+日期，只折跨档案的）→ dedupeListsByName`，整套算成一份数据后 **`applyRemoteData` 只落一次**——原来 `syncNow()` + `tidyDuplicateLists()` 各落一次就是侧栏数字先翻倍再跳回的来源。`LoginChoice` 由 replace/merge 改成 cloud/local/merge。登录页图标换成 `src/assets/app-icon.svg`（与 `src-tauri/icons/icon.svg` 逐字节相同，测试钉住）。26 条新用例。
- **手机每一页都有顶栏**（Agent FH）：习惯 / 日历 / 统计 / 设置 / 回收站原来没走 `MobileHead`，标题钻到状态栏底下；现在九个视图全走 `isMobile ? <MobileHead> : .view-head`，状态栏留白只在 MobileHead 一处写。顺手修了 `.mhead` 同时挂 `.view-head`（flex）导致顶栏第一行只占 277px 的老毛病，改 `display:block` 后控件贴右、筛选行老实排第二行。
- **底部导航**：今天 / 习惯 / 计划 / 已完成 / 更多，随手记出局（右下角 ＋ 就是它；「更多」页清单上方留一行「随手记 · N」）。习惯图标改成线性两支箭头，跟另外四格同笔画。当前格加 accent-soft 胶囊。
- **保守的观感修整**（不换风格，等用户选 A/B/C 再统一）：`.mcard` 纸纹 + `--shadow-sm`；行分隔线 inset（从圆圈后起）；顶栏进度环轨道改成看得见的浅灰绿（深色 `#525F49`）；标题字重回常规；按下一行微微变深；FAB 56→54、同色系柔光投影。`color-mix` 三处都写了老 WebView 退路。12 个视图 Playwright 量过：首元素 top 18px、无横向溢出；桌面 1280 对照全部与改前一致。`tests/mobile-shell.test.ts` +12 条。
- 遗留：习惯行在窄屏下打卡圈仍被 `habits.css` 的 700px 规则挤到第二行（v1.11.0 就有，下轮随质感方向一起定）；「用云端的」会拉两次云端（几百毫秒，没优化）；「用本机」管不到专注记录（没 id 没墓碑）。
- 版本 1.11.1；产品向日志更新。

### 同号第二轮（9/3 下午，用户看图后的裁定，不升版本号）

> 用户原话要点：质感「1 明显好于 2 和 3」（方向 A）+ 主题图像加在后面（C 那种）；登录不要一整页，中间悬浮弹窗 + 逐字给的文案；习惯页比例不对、要在别的手机上自由伸缩；「随手记的意义到底是什么……电脑版都可以用加号＋弹窗输入替代掉」；习惯进了导航就别再放更多里，换四象限，日历和四象限拆开；「你每次重构应该是有能力全局思考的呀」。

- **登录弹窗**（Agent L）：手机不再整页，`.login-scrim` + `.login-sheet` 居中悬浮卡（`min(92vw,380px)`，`dvh` 高度，键盘顶起时卡内滚）；桌面选档案态收成 `.login-modal.solo` 单栏 440；文案：「欢迎回到橡果~」/「目前检测到您的本地档案和云端不一致：」/ 卡名「云端」「本设备」/「更新于 …」/ 次按钮「差异化合并（保留不同之处）」；底部「不登录的话…」两端两态都删。
- **手机习惯页 / 四象限 / 更多 / 去词**（Agent H）：`MobileHabitRow` 一行一件（圈 + 标题 + 周期·🔥连续 + 最近 7 天点，360/390/430 不折行不溢出）；新 `mobile/HabitSheet.tsx`（`SheetKind` 加 `habit`，新建/编辑/两步删除），FAB 在习惯页开它；`ViewId` 加 `quadrant`，手机上 `Quadrant` 独立成页（MobileHead + 返回），`Plan` 手机不再有 tab；更多四宫格 日历/四象限/统计/回收站，删「随手记 · N」；手机端「随手记」一词清零（先不分清单 / 没有清单 / 不放进清单 / 移出清单 / N 件事会变成没有清单）；新 `styles/mobile-pages.css`、`tests/mobile-pages.test.ts`（33 条）。
- **桌面「＋ 记一条」**（Agent D）：侧栏删 `inbox` 导航项，品牌行下加 `.side-quickadd`；新 `components/QuickAddDialog.tsx`（居中 640，复用 `QuickAddBar withPickers autoFocus`，回车记下不关窗，Esc/×/遮罩关）；`UIState.quickAddOpen` + `setQuickAddOpen`；Ctrl+1 开弹窗；`case "inbox"` 桌面渲染 Plan（ViewId 保留兼容老 `lastView`）；`deleteList` 后 `navigate("plan")`，toast「清单已删除，N 件事变成没有清单」；命令面板加「记一条」；桌面界面「随手记」清零（未分清单 / 不归清单 / 移出清单），`stats.ts` 按清单表空行也改「未分清单」；README 同步；`tests/quickadd-dialog.test.ts`（38 条）。
<!--AGENT-S-->

## v1.11.0 · 2026-09-02

> 用户 9/2 在真机上第一次看手机版，整体打回（「像十几年前的学生作业」）。**手机端界面改为先出稿对齐再动手**：
> 设计稿在 `acorn/方案/手机端设计稿/`（Claude Design 画布 + PNG 预览 + `手机端方案（等你定）.md`）。
> 用户定了：导航 A（底部五格 + 悬浮 ＋）、详情用底部抽屉、手机上不用快捷语法全靠点选、登录做独立页（验证码 / 密码）、字体选开源的（文楷 + 思源黑体）。
> 中等更新（手机端重做 + 字体 + 登录）= v1.11.0，数据格式仍 schema 6。

- **字体**：标题文楷（LXGW WenKai Regular + Medium）、正文思源黑体（Noto Sans SC Regular + Bold），都是 OFL，按
  「GB2312 全字 + 界面源码用字 + ASCII / 常用标点符号」（8055 字）子集成 woff2，四个文件合计 5.5 MB（`src/assets/fonts/`、`styles/fonts.css`）。
  **撤掉 `lxgw-wenkai-lite-webfont` 切片包**——它在 dist 里是 582 个 woff2、35 MB，是安装包 27 MB 的大头；正文以前一直是系统字体，两端不一致。
  粗细映射：正文 500–900 → Bold（界面 46 处 600、4 处 700、1 处 500，不值得多带一档）；文楷 501–900 → Medium（文楷没有 Bold）。
  子集外生僻字回落系统字体。重跑：`python -m fontTools.subset <font> --text-file=chars.txt --flavor=woff2 --layout-features='*' --no-hinting --desubroutinize`。
  用户 9/2 先选了 MiSans，我说明它不开源且许可不许改字体文件（不能子集、整份 15 MB）后改选思源。`tests/fonts.test.ts`。

- **手机端共用原语**（`src/mobile/`）：`sheetStore.ts`（抽屉栈 task / quickAdd / actions / listSettings + 登录页开关 `loginStore`）、
  `Sheet.tsx`（底部抽屉外壳：portal 到 body、遮罩、把手**只上下拖**、Esc、进出场走 `--dur-2`）、`swipe.ts`（`useSwipeRow`：先判横纵意图再 `setPointerCapture`，
  右滑过阈值松手即触发、左滑停在动作条、滑过吞 click；左边开着时按在 `.swipe-act` 上不抢——否则行本体滑回来盖住按钮，「删除」变「点开」）、
  `styles/mobile.css`（`--m-*` 尺度、`.msheet-*`、`.swipe-*`；`.msheet` 的 `touch-action` 是 `pan-x pan-y`——它沿祖先链取交集，写死 pan-y 会钉死纸里横向滚的 chips）。

- **手机壳子与列表（画板 ① ② ⑤ ⑥）**：`mobile/MobileShell.tsx`（底部五格导航固定不动 + 悬浮 ＋ + 「更多」本地开关，**没扩 ViewId / UIState**）、
  `MobileHead.tsx`（文楷 30px 大标题 + 副标题 + SVG 进度环 + 搜索钮 + 可选返回 / 色点 / 第二行筛选键；单独成文件避开 MobileShell ↔ MobileMore 循环引用）、
  `MobileRow.tsx`（3px 重要性条 → 24px 圆圈（命中区 44×44）→ 单行省略标题（子任务行带「母任务名 ›」限 6 字）→ 日期；右滑完成、左滑三动作（已了结只剩删除）、
  点开抽屉、长按 450ms 动作单；`useSwipeHint` 首次进今天页第一行滑一下示意，`acorn-swipe-hinted` 只演一次）、`ActionSheet.tsx`（四宫格 + 收场五项，全走现有 store，候选日 `duePresets`）、
  `ListSettingsSheet.tsx`（改名 / 六色 / 顺序说明 / 删除两步确认——**删清单的事回随手记不是进回收站**，按 `store.deleteList` 真实行为写文案）、`icons.tsx`（24 网格 1.8 描边 currentColor）、
  `views/MobileMore.tsx`（账号卡 + 四格 + 清单 / 需求方 / 标签 + 齿轮）、`styles/mobile-shell.css`。
  接线：`App.tsx` `isMobile` 时不渲染 ☰ / Sidebar / 遮罩（窄桌面那套原样），`<MobileShell>` 包 body，挂四张纸 + `<LoginPageHost/>`（两端都挂），首启 `shouldOfferLogin` → `openLogin("first-run")`；
  `RowList.tsx` 在 `isMobile` 分支一组一张 `.mcard`、行换 MobileRow、不画 CardSlot；`Today / ListView / Plan / Done` 顶栏分叉（筛选键同一份 JSX 喂两边），
  Today 的 `.day-foot` 只在桌面画、「已完成」默认收成一行；ListView 手机上不渲染色板 / 删除清单 / 常驻输入栏。
  量出来：390 宽零横向溢出、行高 58、导航 60、左滑 `--dx -216`、三块各 72、可点元素 ≥ 44；1280 与 420 宽桌面对照零变化。`tests/mobile-shell.test.ts` 62 条；`tests/node-fs.d.ts` 给 `statSync` 补 `size`。
  未做：手机上拖动排清单顺序；回收站页的行仍是桌面那套。

- **任务详情抽屉 `mobile/TaskSheet.tsx`（画板 ④）**：手机上「点开一件事」的唯一去处，版式重画但**每一次写库照抄 TaskCard 那一份**（完成 / 放弃 / 删除 / 标题 / 属性 / 子任务），
  含日期那套「顺延次数按段开→段关整段算一次」的 `POPUP_WRITE + settleDuePopup`。子任务一行一条、`useSwipeRow({leftWidth:144})` 左滑放弃 / 删除；
  属性一行一个、点开在同一张纸内展开（不叠第二层抽屉）；候选日走 `duePresets`；删除按两下（第一下变「真的删？」）。`tests/mobile-sheets.test.ts` 37 条。
- **记一条抽屉 `mobile/QuickAddSheet.tsx`（画板 ③）**：**不解析语法**（文件里没有 `parseQuickAdd` / `SyntaxInput`，测试钉着），标题原样落库；
  日期 / 清单 / 需求方 / 重要性 / 重复全靠点，点中的亮起；记完只清标题、点选与焦点留着（跟桌面「选中保持生效」同口径）；从清单页点 ＋ 预选该清单；
  `DateField` 的 pending + flush 那套照 QuickAddBar 搬。`tests/commit-guards.test.ts` 的 DateField 调用点计数 4 → 7（名单加 ActionSheet / QuickAddSheet / TaskSheet）。
- **登录页 `components/LoginPage.tsx` + `core/useAuthFlow.ts` + `styles/login.css`（画板 ⑦ / ⑦b）**：手机整页 / 桌面 680×420 居中弹窗按 `isMobile` 分，两端同一套文案；
  账号状态机从 AccountPanel 抽成 `useAuthFlow`（注册 / 验证码 / 登录 / 忘记密码 + `settleSignIn` → `loginCtl.signInWithLocalData`），全仓请求代码只剩一份；
  「合并还是覆盖」那一问长在页里（不再是系统 confirm），问着的时候四个出口暂时收起；first-run 关闭时 `markLoginLater`。
  **tab 是「密码登录 / 忘记密码」不是画板上的「验证码登录」**：服务端的验证码只有注册验邮箱与忘记密码两种用途，用后者顶「验证码登录」必然当场换密码，是误导——不为凑画板改服务端。
  AccountPanel 未登录只剩说明 + 「登录 / 注册」（`openLogin("manual")`），已登录那半原样。`tests/login-page.test.ts` 54 条。

- **登录时的本机数据处置**（用户报：新装手机登录后两个「工作」）：新增 `core/fresh.ts`（`isPristineLocal` / `planLoginData` / `shouldOfferLogin`，
  判严不判松：无任务、无墓碑、无专注、`whoOrder` 空、清单为空或恰好是默认两条且未改名、从未同步）与 `core/loginCtl.ts`
  （`signInWithLocalData`：本机全新且云端有数据 → 走 `wipe.restoreFromCloud` 整份覆盖，复用其备份闸门；两边都有 → 交界面问「合并 / 覆盖」，
  不传问法默认合并；云端空或状态问不出来 → 合并）。`adoptSession` 加 `{sync:false}`，先落登录态再决定合还是覆。
  `merge.ts` 新增 `dedupeListsByName`（按名字折叠重复清单：留挂任务多的 → 老的 → id；被折掉的任务改挂并重盖 `updatedAt`、立墓碑），只在登录路径跑一次，不进每轮同步。
  `restoreFromCloud` 现在**保留本机 settings**（主题 / 快捷键 / 需求方顺序本来就不同步，整份覆盖不该把别的设备的偏好搬过来）。
  `tests/login-fresh.test.ts` 58 条。已知边界：去重后另一台设备晚于去重改了被改挂的任务，`listId` 可能悬空——要补的话在 `mergeData` 里加「指向不存在的清单就归随手记」，另开一条。
- **首启 / 升级后的反馈**（用户报：新装打开没有任何版本反馈）：`updateCtl` 新增 `firstRun`（`acorn-last-version`：install / upgrade / same）、`lastCheck` / `found` /
  `updateFootState` / `openFoundUpdate`；侧栏底部状态行追加「· 已是最新 / · 有新版本 vX（可点，开 UpdateDialog）/ · 版本检查失败」；
  App 仅在 `firstRun === "upgrade"` 时自动打开更新日志（全新安装不弹日志，那一刻该弹的是登录，见下）。
- **首次启动登录提示的判据**已备好（`shouldOfferLogin` + `acorn-login-later`），**弹窗本身等设计稿定了再做**（画板 ⑦ / ⑦b）。
- **安卓图标**：`gen/android` 里一直是 `tauri android init` 放的 Tauri 默认图标（用户第一眼就看见了）。`npx tauri icon src-tauri/icons/app-icon.png` 重生成，
  并写进 `build-android.sh` 每次打包前跑一遍（顺手删 `icons/ios/`、`icon.icns`）。
- **发包固定文件名**：`publish-exe/apk.sh` 上传后维护 `Acorn-latest-x64-setup.exe` / `Acorn-latest-arm64.apk` 符号链接，网站下载链接永远不用改；
  服务器上已建。网站文案真源 `网站文案.md` 同步到 v1.10.1，10 的 INBOX 已留言（用户 9/2 定：每次发版必须同步网站，见记忆 acorn-release-checklist）。

## v1.10.1 · 2026-09-02

> 中等更新（按用户定的分档：手机端追平 + 更新服务联网 = v1.10.x）。**数据格式没动，仍是 schema 6。**
> 桌面和安卓同一个版本号、同一天发。**1.10.0 发到服务器后第一次真跑更新就撞上两处 bug，修完以 1.10.1 重发**
> （1.10.0 可能已经有人装上了，同号重发不会被当成新版本；1.10.0 那个包从服务器清单和 `安装包/` 里都撤了）。

- **应用内更新第一次真跑就挂了的两处**（用户 2026-09-02 报：「Failed to fetch」+「改用浏览器下载」没反应）：
  - **服务器**：`/download/` 是 nginx 静态目录，没有 CORS 头；橡果在 webview 里（`tauri.localhost` 源）用 `fetch` 拉包，
    跨源响应缺 `Access-Control-Allow-Origin` 直接被内核拒收，界面只剩一句「Failed to fetch」。`/api/` 那边是 FastAPI 的
    CORS 中间件在给，静态目录得 nginx 自己给。补了 Allow-Origin `*`、Expose-Headers（进度条要 Content-Length 当分母）、
    OPTIONS 预检回 204。**这一条改的是服务器，用户手里的 v1.9.1 点「重试」就好了**，用 Playwright 从别的源 fetch 过三个地址确认。
    以前从没人真跑过这条路（安卓真机一直没验），所以拖到现在才炸。
  - **客户端**：capabilities 只给了 `opener:allow-open-url` / `allow-open-path` 这两条**命令**权限，没给 URL / 路径**范围**，
    插件一律拒绝；`openFallback` 兜底的 `window.open` 在 Tauri 的 webview 里静默无效——按钮就成了「按了什么都不发生」。
    现在 `opener:default`（自带 http/https 默认范围）+ 显式放行 `acorn.cdpandas.com` / `github.com` + `open-path` 放行 `$APPCACHE/**`
    （安卓装 APK 靠 `openPath` 打开 `write_to_cache` 存下的文件，同一个病，只是还没人撞上）。
    `openFallback` 改开**安装包直链**（不是 Release 页——Release 没发时那页是旧版本），三种结果都回给界面：
    开了 / 打不开就把地址复制到剪贴板 / 连剪贴板都不行就把地址原文显示出来。`tests/opener-scope.test.ts` 钉住 capabilities、
    updater、两个入口和 nginx 配置四处。

- **更新服务上线**。`https://acorn.cdpandas.com/api/desktop/latest` 与 `/api/android/latest` 已部署
  （`deploy.sh --code` 推的是 13ab89d 之后的 `server/app`，含 vaults.schema MAX 棘轮那版；nginx 补了 `.exe` 的 MIME）。
  安装包由 `publish-exe.sh` / `publish-apk.sh` 发到 `/var/www/acorn-public/{windows,android}/`。
  以前桌面端每次打开都弹「版本更新检测失败」，是因为接口根本没上，不是网络问题。

- **更新日志弹窗重做**（用户 09-02 打回第二次：「不要弄成这种文本框风格」「用语 AI 感弱一点」
  「细枝末节带过」「已删除或隐藏的功能不要提」「历史建立的部分去掉」）：
  - `core/changelog.ts` 数据结构改成 `headline / highlights[{title, body}] / minor`；「更早」那条回顾删了；
    专注收起、用法页去掉这类不再出现。`tests/changelog.test.ts` 加了 banned 词表、highlights ≤ 5、
    title ≤ 12 字、body ≤ 90 字、工程词表扩到 schema / DATA_VERSION / localStorage。
  - `ChangelogDialog.tsx`：最新一版是主卡（大版本号 + 一句话 + 新能力小卡两栏 + 「还有」一行），
    之前的版本用原生 `<details>` 收成一行一版。`.modal.cl-modal` 必须写 `min-width: 0`——
    base.css 的 `.modal` 带 480px 最小宽，手机上会把弹窗顶出屏幕左边（截图抓到的）。
  - 顶上「检查新版本」：`updateCtl` 新增 `memo`（`acorn-update-last-check`，只记查成功的），
    今天查过且最新 → 绿勾「你用的已经是最新版本」+「再查一次」；查到新版 → 「有新版本 vX，去更新」；
    查失败不入 memo，按钮留着能重试。开机那次 `checkUpdateOnBoot` 也写 memo，所以进弹窗直接是绿勾。

- **设置页去掉「回收站」一节**：侧栏「更多」里已经挂着回收站，设置里再放一个「打开回收站」是重复入口（用户点名）。

- **添加子任务时任务卡不再被重排打断**（用户报的 bug：母任务两个月后、子任务今天，加完卡片就收起）。
  病因是三条各自都对的规矩叠在一起：`openRows` 一有未完成子任务就撤母任务行、改成一行一子任务；
  `planGroups` 按**行**的日期分组，新子任务行落进「今天」；而视图是「一组一个 `<RowList>`」、卡片画在它那一行下面——
  于是卡片换了 React 父节点，整张 `TaskCard` 卸载重挂，焦点 / `newSub` / 草稿全丢。`card:${id}` 那个 key 只在同一组内管用。
  今天视图还有更狠的一种：加一条明天的子任务，这件事整个退出该视图，`cardAnchor` 算不出锚点，卡片凭空消失。
  **修法**：新增 `core/pin.ts` 的纯函数 `pinExpanded(next, prev, expandedId, ids, pool)`——展开期间**按行**把这件事钉回上一版的位置
  （记前邻居 key 列表不记下标；新冒出来的行插到卡片那一行旁边；卡片那一行没了就让接替的行顶上；这件事真没了就放手；
  `pool` 兜底从未过滤的全集里捞），配套 `usePinExpanded` 把上一版存 ref、只在提交后写，收起后再多钉一拍 `cardMs()` 让收起动画演完。
  今天 / 计划 / 已完成 / 清单类视图（随手记 / 清单 / 需求方 / 标签，`listGroups` 抽成纯函数、组 key 改语义名、空组也返回）四处接上；
  日历的卡片本来画在网格外的固定区，不用钉（测试里有守卫）。`tests/pin-expanded.test.ts` 36 条。
  **没接的**：四象限（卡在格子里硬换、连收起动画都没有，改重要性会换格重挂——下一轮）；习惯只在改循环规则那条罕见路径会换组。
  有意为之的两处：已完成的组标题数字和今天底部的进度圈照旧数真实数据，不算被钉在别处的那一件。

- **手机端追平**：安卓 APK 从 v1.7.0 直接跳到 v1.10.0，把 v1.8 → v1.9.1 的全部桌面改动带过去。README 的「手机跟随清单」清空。
  先只读走查（390×844，P0 × 7 / P1 × 6 / P2 × 8），再全部修掉，桌面 1280 逐像素比对无连带变化。要点：
  - **根因一处管三件**：v1.8/v1.9 那批 grid `0fr↔1fr` 折叠容器只写了 `min-height: 0`，漏了 `min-width: 0`
    （grid item 默认 `min-width: auto`，收不到 min-content 以下）。补齐 `.card-slot > *`、`.set-fold > .set-fold-inner`、`.side-fold > *`。
    实测任务卡 839→362px、卡内出界元素 71→0；设置「云账号」块 429→332px，「立即同步」从屏外回到屏内。
  - `.tc-sentence` 的解析 chips（`flex: none` + nowrap）是顶宽任务卡的直接原因，窄屏改为输入框与 chips 各占整行可换行，圆角 999px→`--r-md`。
  - `TaskRow` 把子任务链的 `›` 与子任务名各包一层 span（裸文本是匿名 flex 项拿不到 `text-overflow`），窄屏 `.chain-parent` 限 45%、两段各自省略。
  - 子任务 `.rm` / `.sub-drop` 只在 `:hover` 显形 → `@media (hover: hover)` 包住，`(hover: none)` 常驻 `opacity: .55` 且 30×30；`.sb` 13→18px。
  - `index.html` 补 `viewport-fit=cover`（targetSdk 36，Android 15 起强制 edge-to-edge，否则六处 `env(safe-area-inset-*)` 恒为 0）；`.view-body` 补底部安全区。
  - `base.css` 的 `.modal` `min-width` 改 `min(480px, calc(100vw - 24px))`，`overlays.css` 窄屏块补 `.cp-modal / .so-modal / .rescue` 豁免。
  - `quadrant.css` / `calendar.css` / `statsview.css` / `contextmenu.css` 各补 760px 断点：四象限单列四段；日历窄屏格内只画日期 + 优先级圆点 + 计数，
    新增 `.cal-daylist` 当天清单（`Calendar.tsx` 加 `picked` 状态），周视图七列拍成七行。
  - `TaskRow` 接入长按唤右键菜单（复用 `core/touchSort` 的 `LONG_PRESS_MS` / `SLOP_PX`），抬手时对 `touchend` `preventDefault()`
    掐掉兼容鼠标事件——否则补发的 `mousedown` 会被 `ContextMenu` 的「点外面就关」当场关掉（`stopPropagation` 无效，两个监听在同一个 document 上）。
    `.task-row` 加 `-webkit-touch-callout: none` 防系统「复制 / 全选」气泡抢戏。
  - `StatsView.onExport` 判据 `inTauri` → `inTauri && hasDesktopFeatures`（安卓 `save()` 返回 `content://`，Rust `fs::write` 写不了），按钮文案随之切换。
  - 折叠收起的 `.side-fold` / `.set-fold` 加 `visibility: hidden`（挂容器不挂子元素，`motion.test.ts` 钉着），`transition` 必须与 `grid-template-rows` 同一条简写。
  - `tests/mobile-layout.test.ts` 44 条源码结构断言（含「窄屏规则必须写在本体之后 / 写在各自 CSS 文件里」的位置断言）。
  - **真机还没验的**（这台没有安卓设备）：安全区真值、键盘弹起（Manifest 没声明 `windowSoftInputMode`）、长按菜单在真机 WebView 上留不留得住、
    `:has()` 在 WebView < 105 上失效会退回「子任务名看不见」（不崩）、状态栏图标配色、签名仍是 debug 密钥。
  - 遗留一个小 nit：手机上已放弃的子任务那一行，`×` 会单独掉到下一行（pill 太多挤的），下一轮收。

- **发包**：`publish-exe.sh` / `publish-apk.sh` 已发到服务器，两个接口都回 `available: true, version: 1.10.0, schema: 6`。
  安装包也放在 `acorn/安装包/`（exe + apk）。**GitHub Release 没发**（等用户验收）——所以清单里 `pageUrl` 指的 releases/latest 暂时还是 v1.7.0 那页。
  **这台笔记本故意留在 v1.9.1**：让用户从 v1.9.1 走一次应用内更新到 v1.10.0，那是这一版最该验的路。

- **字体方案**先给用户选（`acorn/方案/字体方案（待你定）.html`，四个候选，推荐 A：思源黑体正文 + 文楷 Screen 标题），
  这一版**不动字体**。

## v1.9.1 · 2026-09-01

- **橡果再也不会因为「这份数据太新」就不给你看自己的日志**。以前一台电脑升级了、另一台还没，
  没升的那台打开橡果只有一屏「版本过旧」，一条任务都进不来，同步也永久停摆，
  重启都解不开（得重新登录一次才行）。现在：**照常打开、照常记、照常改、照常同步**，
  弹一次「已有更新版橡果」的框——新版本支持更多功能，建议更新后再继续编辑；
  下面「现在更新 / 取消」两个键，**取消了照常用**（万一没网又急着用）。
  每次打开都会再问一次（它带着「现在更新」这条行动，不该关一次就永远不提），点了取消这次不再弹。
  文案与形态是用户 2026-09-01 定的：不做常驻横幅，也不做「关掉就永远不提」。

- **计划里可以搜索了**。标题下面一条搜索框，标题 / 子任务 / 备注 / 标签 / 需求方任一命中就留下，
  一件事留下就连它的所有行一起留下。Ctrl+F 在这个视图里直接聚焦它（别处照旧弹全局搜索）。
  跟全局搜索浮层的两处不一样：不截断（浮层只显示前 50 条，当筛选器用会静默丢事）、
  只认子串不认子序列（「ab」不再把任何含 a…b 的标题都留下）；子任务标题也搜得到——
  计划视图本来就是按子任务分行的，那一行明明在屏幕上、搜它的名字却一无所获，用户会当成坏了。

- **日历新增周视图**，在月历翻页按钮左边切换。只是「一行七格、格子更高」，不带时间轴。
  周视图一格能列 10 条（月视图 3 条），七天全亮不压暗；标题写成「9月1日 – 9月7日」，
  跨年或不是今年才带年份。切换时锚点会归一（周视图是周一、月视图是月首），
  否则拿周一去算月网格会整片错位且不报错。

- **设置页分节可以收起展开**。标题行整条可点，右边一个小三角；收起时标题旁给一句摘要
  （比如数据那节显示数据文件夹在哪、行为那节显示现在的全局快捷键），不点开也知道里面是什么。
  默认「外观」「云账号」打开、其余收起，开合记在本机。
  正文用高度收不下树——条件渲染会把数据节的备份列表、行为节里打了一半的快捷键清掉。
  侧栏同步指示点一下滚到「云账号」时会先把那一节打开。

- **「橡果」旁边有了版本号**，点它就是给使用者看的更新日志（设置页「关于」那张卡上也有同一个入口）。
  设置齿轮往右挪了 4px，跟下面侧栏那些计数数字的右缘对齐（用户点名的）。

- **每一行右边只留日期，长标题不再把日期挤出去**。病根一处：`.row-slot > .task-row` 少了 `min-width:0`，
  标题那条 ellipsis 规则一直是对的，只是从来没机会生效。行尾的清单色点 / 需求方徽标 / #标签
  全局收起（`tail` 开关默认 lean，`full` 那条退路留着），重要性小旗和「已放弃」灰标签留着。
  已完成页 `tail=date`：只画「完成于 / 放弃于 X」，截止日、进度、循环、顺延全收；
  日期格定宽 88px **左对齐**（对齐的是起笔），超一年那档单独放宽、写两位年（`formatDoneShort`，
  跟 `formatShort` 分家，后者 8 处调用一个字没动）。点开走 CardSlot，行和卡同时挂着、都有动画。
  标题 / 子任务名 / 整句改三个框换成自动撑高的 textarea（`autogrow.ts`），
  Enter→备注 / Shift+Enter→收卡 那套约定原样保住，粘贴进来的换行当空格吃掉。
  顺带修掉：顺延徽标漏到已放弃行（判据改成「未了结」不是「未完成」）。

- **子任务收起后不再多出一截空白，能点的地方多了**。一个 CSS 病根解释了三件事：
  `.row-slot.shut` 的 0fr 收不到 0，因为 `.task-row` 自己有 padding（盒子不可能比 padding 矮）——
  每行残留 16px、卡片位残留 42px，「收起子任务」总开关一按整页一截一截空白。
  现在 padding 一起压掉并纳入过渡，`@keyframes row-leave` 关键帧同步。
  折叠热区：小三角 24×24、「母任务 ›」前缀可点、「+N」可点、←/→ 键收放。

- **看不见的东西，一个字都不会被吃掉**。这是上一条的前提，也是这一版真正的重活：
  以前老版本读一遍新数据再存回去，会**悄悄**吃掉三样东西——新版本新增的整块内容、
  删除记录上的新字段、以及「这份数据本来是第几版」这个事实本身。
  每同步一次、每彻底删一次就再吃一层，用户毫不知情。现在这三处都堵上了，
  改一条任务、跟另一台设备合并、导入导出走一圈，看不见的部分原样躺在那儿等你升级。

- **同步停摆不再是死局**。被服务器挡回来时它只是**暂停**：过几小时自己再试一次，
  重开一次橡果也会重试。侧栏那行字也从「同步已停，需升级」改成「同步暂停，升级后恢复」——
  前一句读着像判了死刑，其实升完级它自己就回来了。

- **数据格式没动**（仍是 schema 6）。这一版改的是「怎么读、怎么存回去」，没有新增任何字段，
  所以不会把任何设备踢出同步。

## v1.9.0 · 2026-09-01

> ⚠️ **这一版换了数据格式（升到 schema 6，一次装下「子任务完成时刻」和「放弃」两处改动）**。装上它并同步一次之后，
> 手机上那份旧 APK 会停止同步，提示「需要升级」——要等出一版新的手机端才能恢复。
> 电脑上的数据不受影响；手机上本来也没有电脑这边没有的东西。

- **打字这件事从头理了一遍：点走 = 存下，只有 Esc 才丢弃**。以前橡果里能打字的地方有十来处，
  规矩互相打架：侧栏新建清单、日历格里补记是**点走就白打**；清单改名、设置里的快捷键是自动存；
  任务卡里的需求方、标签、新子任务、整句改则悬在那儿不存也不丢。现在全应用一个规矩：
  - **点到别处 = 存下**。侧栏新建清单和日历格补记按「**空的就丢、有字就存**」办
  - **Esc 才是丢弃**。在哪个框里按就只丢那个框里的字，不会顺手把整张卡收了
  - 回车之后**框留在原地清空**，可以接着建下一张清单 / 下一条当天的事

- **存上了会告诉你一声**。以前打字类操作一句反馈都没有——存没存上全靠猜。
  现在提交那一下**输入框边框亮一下（0.2 秒），右边浮出一个「✓」，停 0.8 秒淡出**。
  任务标题、备注、子任务名、习惯名这几处本来就是边打边存的，**停手半秒**也会闪一下。
  不加确认按钮，也不用底部那条黑色提示——那条是留给「删了还能撤回来」用的

- **`Ctrl+Z` 撤的是「刚才那件事」，不再是「刚才那个字」**。以前标题打 20 个字就往撤销栈里
  塞 20 份快照，之前删掉的东西转眼就被挤没了。现在**同一个框里连着打的字合并成一份**
  （停手 0.8 秒才另起一份），撤销栈上限也从 50 降到 10 —— 能撤回去的事反而更多。
  两件事各改各的、同一件事的标题和备注，永远不会并成一份。
  **落盘照旧一个字都不少**：改的只是撤销的颗粒度，绝不会丢字

- **清单名改成了正经的输入框**。以前那是个「看不出能改」的大标题，回车不但不生效还会插一个换行，
  也没法反悔。现在鼠标移上去会露一圈淡边框，回车 / 点走都是存，**Esc 还原**，清空则还原显示

- **一张任务卡可以一路回车敲完**：标题上回车**跳到备注**（不再是收卡片），子任务那一栏回车
  接着建下一条，想收卡片按 **Shift+回车**。「整句改」那栏打到一半按 Esc 分两级：
  第一下只把这句**还原**，第二下才收卡片——手一抖不至于前功尽弃

- **界面不再一惊一乍**：点开一件事、收起一件事、勾掉一件事、换个视图、开合侧栏，
  东西都是长出来、收回去的，不再是啪一下换一张图。
  觉得动得多了想调轻或者干脆关掉，改 `src/styles/base.css` 里 `--dur-1` / `--dur-2` 两个值就行；
  系统里开了「减少动态效果」的，橡果自己会降下来（包括跳到「云账号」那一下的平滑滚动）。
  **换主题仍然是瞬间齐切，没做颜色渐变**：只渐几块大面的底色、字的颜色还是瞬切的话，
  浅↔深切换的中段会出现浅字压浅底，任务卡标题几乎看不见——半做比不做难看，所以这条撤回了。
  要做完整版，得把几十处显式写死前景色的地方一并纳入同长过渡。
  **「收起 / 展开子任务」那个总开关走硬切**（一次翻掉上百行，做高度动画正好在行最多时最卡），
  单条小三角照旧有收放动画

- **一件事除了做完，还可以「放弃」**。有些事就是不做了，但它没做成——以前只能勾掉（假装做完，
  完成率跟着虚高）或者删掉（连痕迹一起没了）。现在它有自己的去处：
  - **圆圈一点没动**，还是只管完成。放弃是标题旁边一个灰色小标签「已放弃」，标题划一道
  - 三个地方能标：任务卡右下角那个「⊘ 放弃」（跟 🗑 站一块儿，都是「按下去这行就不在了」的键）、
    右键菜单里的「放弃 / 取消放弃」、子任务行上的小按钮。**子任务也能单独放弃**
  - 标了之后它**跟做完的事一个待遇**：从所有待办视图里退出（今天 / 计划 / 四象限 / 日历 /
    随手记 / 清单 / 需求方 / 标签），侧栏和统计页上「还欠几件」的数字也都不再算它，
    收进**「已完成」**——那儿顶上新加了
    「**做完的 / 放弃的 / 全部**」三选一，默认「做完的」，选了会记住。**侧栏没多出新条目**
  - **随时反悔**：取消放弃就回到未完成。这一下也进撤销栈，`Ctrl+Z` 照样撤得回来
  - **统计里单独算一档**，一件都不并进完成数——不然完成率虚高，那个数字就废了。
    周报里多一节「本周放弃」，一件都没有时整节不出现
  - **循环任务放弃 = 这一轮不做了，下一轮照常来**（跟完成同一套推进逻辑）。
    想彻底不做，请用删除
  - 一件事不会既做完又放弃：勾完成会自动撤掉放弃标记，反过来也一样

- **「安排日期」的快捷预设换成了「今天 / 本周五 / 本周日 / 本月末」**，去掉「明天」。
  **凡是「安排日期」的地方全都换了**：任务卡上的日期弹层、子任务的日期小签、
  右键菜单里的「安排日期 ▸」（任务的和子任务的）、把任务拖到侧栏「计划」弹出的「安排到哪天？」——
  五处同一套预设，一处算一处用。几个讲究：
  - 算出来的日子**永远向后取最近的那一个**，过了就顺延到下一个，名字跟着变——
    周六点开时「本周五」会显示成「下周五」。周从周一算起
  - **跟「今天」是同一天的那个预设直接不显示**（比如周五点开就没有「本周五」），
    省得两个按钮干同一件事
  - `Ctrl+→` 推明天、逾期区那个「全部推到明天」**都没动**——那是顺延，不是安排日期

- **日期弹层不用再点「确定」了**。以前它有两套规矩：点「今天」立刻生效，自己选日期时间却要
  再点一下「✓ 确定」，不点就白填。现在只有一套：**点预设 = 设好并关掉；点日历里的某天 =
  立刻生效但弹层留着**（好接着设时间）；**时间点完鼠标一移开就生效**。
  那个「确定」按钮删掉了。翻月仍然只是翻着看，不会顺手把日期改了

- **「已完成」现在按子任务列**：一件事分几步做完，就在这儿占几行（「装修 › 量尺寸」），
  母任务勾掉了另占一行表示这件事收尾了。以前只有整件事做完才冒出来一条，
  中间那些「今天把这一步做完了」的记录一条都看不见。
  从现在起，**勾掉一条子任务会记下是哪天勾的**。这个字段之前就已经勾掉的老子任务没有日期，
  分两种处理：母任务也已经完成的，跟着母任务的完成日走；母任务还没完成的，
  **它到底哪天做完的没人知道**——这类条目照样列在「已完成」里（沉在最后一组的末尾），
  但**不写完成日期、也不进日历**。宁可不说，也不给它编一个日子

- **做完的事也进日历了**，落在**真正做完那天**——拖了三天才补上的事，落在补上的那天，
  不是原来那个截止日。日历头上多了「全部 / 计划 / 已完成」三选一，选了会记住。
  做完的那条画成划掉的浅色，也拖不动（拖一件做完的事去改截止日没有意义）。
  日格右上角那枚绿点数字照旧，还是「这天干成了几件」（同一件事的几条子任务同一天勾完只算一件）。
  一格放不下的会在日期右边标「+N」

- **数据文件比这台上的橡果新时，不再硬读**：会明说「这台设备上的橡果太老了」，
  并且**一个字都不写回磁盘**。以前这条路是静默降级读进来，用户随手改一下就把降级后的数据
  盖回去了——数据目录放在两台机器共用的移动硬盘上时真会遇到

> 注：侧栏和「今天」上的「完成 N/total」、统计页仍然按**件**算（一件事只算一次），
> 「已完成」页顶上的数字按**条**算（子任务各算一条），两个数对不上是正常的，不是漏算。

- **任务卡里做完的子任务会自己收起来**：攒到 3 条就折成一行「显示已完成 N」，点一下摊开、再点收回。
  一件事的子任务全做完时不收（不然在「已完成」里点开卡片一条都看不见）。
  另外「＋子任务」那一栏挪到了已完成上面——以前它压在一堆划线的字底下，加一条得先滚半天

- **专注（番茄钟）暂时收起了**，侧栏、右键菜单、任务卡上都不再出现；以前记下的专注时长没丢。
  设置的齿轮从侧栏左下角挪到了「橡果」这一行的右边

- **手机上也能给清单和需求方换顺序了**：按住某一行不放，它会浮起来，这时候拖到别处松手就换位置。
  v1.8.0 加的「拖着换顺序」在手机上其实用不了——手指拖动不触发拖拽，看着像坏了

- ⚠️ **登录过账号的话，「退出登录」现在会连这台机器上的数据一起清掉**。
  这跟 v1.5.0 那句「退出登录（本机数据一条不动）」不一样了，是有意改的：
  登了账号，数据的家就在云端，退出登录 = 这台机器上不留痕迹。
  几条一定要知道的：
  - **清之前会先当场同步一次，同步不成功（断网 / 登录过期 / 版本太老）就一条都不清**，
    并且给你一个「先导出一份 JSON 再说」的出口
  - **「只退出登录，保留本机」一直摆在旁边**，不是只在出错时才冒出来：想换个账号登、
    或者只是暂时不同步了，用它，这台设备上的东西一条不动
  - **清空会连你以前换过的那个数据文件夹里留下的旧账本一起清掉**。以前只清当前那个文件夹，
    清完一重启，「找到了你以前的数据」又把旧的那份端回来，等于白清
  - **清空之后那一次打开是干干净净的空白**，不会先给你造两条「工作」「生活」；
    重新登录，云端那份会把内容填回来
  - **每天自动存的那 30 份备份只在本机、云端没有**，清掉就是 30 天历史永久消失。确认框里会点名说这件事
  - **「注销账号」正好相反，本机那份一个字都不动**。云端连备份一起删干净之后，
    本机这一份就是你唯一剩下的了，提示里会讲清楚
  - **登录状态过期被踢下线（非自愿登出）不会清任何东西**——那个时刻恰恰同步不上去
  - 从没登录过账号的人完全不受影响：这条路对你不存在，界面上没有、底层也会拒绝

- **卸载橡果时不再留下令牌和浏览痕迹**：卸载会删掉登录令牌和 WebView 缓存。
  这两样都不是你的内容，删了一条待办都不会少。
  **你的任务数据，卸载时橡果一个字都不动**——删不删只跟卸载向导里那个
  「删除应用程序数据」勾选框走（默认不勾），你换到别的盘的那个数据文件夹更是碰都不碰：
  那是你自己挑的文件夹，里面可能还放着别的东西，不该由卸载程序替你做主。
  ⚠️ **想要「删掉软件、本机不留」，顺序是：先在软件里点「退出登录并清空本机」，再卸载。**
  只有软件里那条路有闸门——它会先同步一次，确认东西都在云端了才清；
  卸载程序判断不了你有没有改动还没传上去

- **安卓版关掉了系统自动备份**（`allowBackup=false`）。以前 data.json 和登录令牌会被
  Android 自动备份传到你的 Google 账号、换机时再复制过去，那样「卸载不留」只对这台手机成立。
  代价：换手机不能靠系统迁移带走橡果的数据了，用云账号登回来就是

- **新增「从云端覆盖到这台设备」**（设置 → 云账号，登录后可见）。
  换了新机器、这台上的数据清过或者对不上时，用它把云端那份**整份**取回来。
  这是单向覆盖不是合并——这台机器上有、云端没有的事会消失，所以覆盖前会自动在
  数据文件夹的 `backups` 里留一份 `pre-restore-*.json`，确认框里会告诉你在哪，
  覆盖完成的提示里也会写清这份退路叫什么名字。
  **这份备份是硬条件**：磁盘满了、文件夹写不进去导致备份没存成，就直接停下不覆盖，
  本机一个字节都不改。云端还没有数据、或者拉不下来时，同样一个字都不动

- **每天至少自动同步一次**：以前只有「本地改了东西」才会往云上传，一台设备光看不改就可能
  永远拉不到另一台的更新（桌面版常驻托盘还会好几天不重启）。现在应用回到眼前时，
  如果当天还没成功同步过就自己补一轮。没打开过软件当然不算，橡果不会为此在后台守着或定时唤醒；
  没网就悄悄跳过，不弹任何东西

- **电脑上也能自己更新了，而且每次打开就自己查一次**（手机上一直有，现在两边一样）。
  查到新版会弹个框，告诉你新版本号、包多大、这一版改了什么，你可以当场「下载并安装」，
  也可以「稍后再说」，或者「这一版不再提醒」（只记这一个版本号，下一版照样问你）。
  电脑上点了安装之后，橡果会先把没存的东西落盘、再自己退出，把位置让给安装程序——
  不退出的话新版根本装不进来，装完它会自己重新打开。
  几件让路的事：正在问你「找到了你以前的数据」时不弹更新框，「这台设备上的橡果太老了」也排在前面

- **没网的时候不再骗你说「已经是最新版了」**。查不到就明说「版本更新检测失败，请检查网络连接」，
  是屏幕下方一条几秒就散的小消息，不拦任何操作；查更新最多等 12 秒，超时自己断掉，
  绝不会把启动卡住

- **「用法」不再是一个页面，改成一个单独的窗口**。侧栏「更多」里那一项和命令面板里那条都撤掉了。
  记新计划时点「随手记」右边的 `?`，或者到设置 → 一句话记事 → 打开用法，开的是同一个窗口，
  可以一边看例子一边接着记。关掉只是收起来，下次点开还是它。手机上没有第二个窗口，
  点开的是应用内的全屏说明

- **全局文案过了一遍**：说明、提示、空状态和按钮上的话都改成直说这东西干什么，
  去掉了给软件安动作的说法和排比句。空状态里、以及每周回顾导出的 Markdown 标题里那些
  纯装饰的表情符号删掉了（优先级旗、清单色点这类有含义的照旧）。
  云账号那几处本该是粗体、却把 `**` 原样显示给人看的地方也一并修好

## v1.8.0 · 2026-08-28

侧栏重新排过；一件事现在可以用一句话改完。

- **「全部」改叫「计划」，「日志」改叫「已完成」**，两个都挪到侧栏一眼看得见的位置。原来那个按天铺开的「计划」去掉了——新「计划」里的「一周内」就是它
- **计划里的「接下来」分成 一周内 / 一个月内 / 半年内 / 更远**，不用再在一长条里找哪件事是这周要交的
- **「按重要性」变成真的按重要性分堆**：高 / 中 / 低 / 普通四段，每段里面按时间排。以前它只是换个排法，看上去跟没换一样
- **四象限并进「计划」**，成了它的一种看法，点右上角切换，不再单占一个侧栏位置
- **已完成里看得见重要性和完成日期**，还按 过去一周 / 过去一个月 / 更早 分好了段
- **子任务链可以收起来**：嫌一件事占太多行，点行首小三角只留「下一步」那条，行尾标 +N；右上角有个总开关一次收起全部。任务卡里做完的子任务自动沉到最下面
- **一整句话改一件事**：点开任务，底下那栏预先写好了这件事的一整句便捷语，改这句话就是改这件事——删掉「!高」就降级，删掉「@李哥」就把人摘了，旁边 ↺ 一键还原
- **新增「用法」页**：一页举例卡片，左边是你会打的那句，右边是橡果当场解析出来的结果，还能自己在上面试。随手记右边的 `?` 直达（v1.9.0 改成了独立窗口，侧栏里的入口已撤）
- **清单和需求方可以拖着换顺序**了
- **勾掉一件事会告诉你它去哪了**，并且能直接撤销——以前它就那么无声无息地消失了。多选一次勾掉好几件，撤销也是一次全撤回来
- 任务卡上的 🗑 从那排「改属性」的小胶囊里挪开了，隔了一段距离——它是唯一一个按下去东西会消失的键，不该跟没事的按钮挨着
- 「已完成」里攒得再多也翻得到，不会有一部分在软件里彻底够不着
- 手机上长标题不再被挤到下一行的最左边

## v1.7.0 · 2026-08-24

手机版可以自己更新了；版本对不上时不再闷头硬来。

- **手机版 App 内更新**：设置页多了「版本更新」一节，有新版就在这儿直接下、直接装，进度条看得见，下完自动拉起安装。不用再去浏览器翻下载目录（万一这条路在你的机型上走不通，会自动给出「改用浏览器下载」的备用按钮）
- 下下来的包会**校验完整性**再装——半截包装上去只会得到一句「解析包时出现问题」
- **版本对不上时说人话，不硬来**：桌面版会跑在手机版前面。手机上那份旧橡果如果遇到读不懂的新数据，**不会**按自己认识的老格式理解一遍再存回去（那会把新版本才有的东西悄悄抹掉），而是明确告诉你「这台设备的版本读不了云端的数据，先升级」，在升级前暂停同步——**本地照常用，一条都不会动**
- 导入一份比本机新的备份文件时，也会先把「新版本才有的东西会丢」讲清楚再问你要不要继续
- 服务器同样加了这道闸：旧客户端推不上来新格式数据的覆盖

## v1.6.0 · 2026-08-24

橡果多了「习惯」，也第一次有了安卓版。

- **新增「习惯」分类**。重复着做的事（喝水、背单词、健身…）不再和待办混在一起，它们有自己的一屏：一个大圈点一下就是打卡，旁边是**连续多少次**和本周七格。点开还能看整月的日历（哪天做了、哪天漏了一目了然）、最长连续、近 30 天完成率
- 习惯**不会逾期**。昨天没做就是没做，不会滚成一笔债堵在今天——那是待办的逻辑，不是习惯的逻辑。所以它也不出现在今天 / 计划 / 全部里
- 忘了打卡可以**补**：本周七格和月历上任意一天点一下就补上了，点错了再点一下取消
- 每周一三五这种也算得对：「连续 3 次」数的是**该做的日子**，不是自然日；工作日的习惯周末不打卡不算断
- 普通事和习惯可以互转
- **侧栏瘦身**：常驻只剩 随手记 / 今天 / 习惯 / 计划 / 全部；日志和日历、四象限、专注、统计、回收站收进「更多」；清单、需求方、标签各只列 3 个，多的点「还有 N 个」展开。你正看着的那一项如果被折起来了会自动露出来
- **安卓版**（APK，自己装着试用）：手机上侧栏收成抽屉，左上角 ☰ 唤出；登录同一个账号，电脑和手机就是同一份事

## v1.5.0 · 2026-08-21

橡果有账号了：手机和电脑上看到的可以是同一份事。

- **注册一个账号，多台设备同一份任务**。设置页「云账号」里用邮箱注册（会收到一封验证码确认是你本人），登录之后这台机器上的事自动传到云端，别的设备登同一个账号就看得到
- **登录不会覆盖你已有的事**：本机那份和云端那份是**合起来**的，两边各记各的都在；同一件事两边都改过，以改得晚的那次为准
- 同步是自动的：记完东西过几秒自己传，关窗前再传一次。断网、服务器抽风都不影响你继续用——**本机永远能用，数据永远在本机也留着一份**
- 忘记密码可以用邮箱找回；不想用了可以退出登录（本机数据一条不动）或注销账号（云端那份连备份一起删干净）

> 📌 上面这两条是 v1.5.0 当时的说法，**v1.9.0 改了口径**：登录过账号之后，「退出登录」会连
> 这台机器上的数据一起清掉（清之前必须同步成功，否则一条不清）；「本机永远留着一份」只在
> 没登录账号时成立。「注销账号」仍然一个字都不动本机。详见最上面那一节。
- 不登录的话跟以前完全一样，什么都没变

## v1.4.0 · 2026-08-21

一件事可以为好几个人做了；删掉的东西也终于在明面上。

- **一件事可以挂好几个需求方**：记的时候写「@李哥 @王姐 对账」就行，侧栏每个人名下都看得到这件事，统计里也各算一份；任务卡里点需求方那颗胶囊可以随时加人、摘人
- **回收站搬到侧栏**：不用再敲快捷键去找。每条写着还剩几天被清掉，可以单条恢复、单条彻底删除；任务直接拖到「回收站」就是删掉
- **子任务也能一句话记全**：加子任务时写「明天 15点 !高 画趋势图」，日期、时间、重要性一并记上（清单、标签、需求方归母任务管，在子任务里写就是普通文字，不会被吃掉）
- 子任务那两颗小签现在会显示**继承自母任务的日期和重要性**（淡一档表示是继承来的），不用点开就知道这条哪天做、多要紧

## v1.3.0 · 2026-08-19

有子任务的事，从这版起按「下一步具体要干什么」来排。

- 一件事还剩几个子任务没做，列表里就占几行（「写周报 › 画趋势图」），母任务那行先收起来；子任务全做完了它才回来收尾
- 子任务没单独设日期和重要性时就等于母任务的——母任务定在周五，它的子任务周五当天会自己出现在「今天」
- 想让某一条子任务单独排期就单独排：拖到侧栏「今天 / 计划」、右键推明天、任务卡里点日期，动的都只是这一条，母任务和其他子任务不受影响
- 今天 / 计划 / 全部三个视图口径一致；「全部」的按时间、按重要性两种排序也都排到子任务这一级

## v1.2.1 · 2026-08-17

一条硬承诺：**数据是你的，橡果不会把它弄丢，也不会让你以为它丢了。**

- 数据文件夹是空的时候，橡果会先**去别处找找有没有你以前的账本**，找到就列出来让你挑（多少条任务、在哪、什么时候改的），你不点它什么都不动
- 换文件夹时会记住用过的位置，指路条万一丢了也找得回来
- 导出的 JSON 换成带版本信息的标准格式，**老版本导出的文件照样能导入**；导出→导入→再导出内容完全一致
- 修复：升级后偶尔会新建一本空账本挡在真数据前面，看起来像「数据没了」

## v1.2.0 · 2026-08-17

六款主题各得了一幅自己的画；记东西也换了个更顺手的地方。

- 主题不再只是配色：森林的针叶林、海洋的浪、星空的银河与月亮、沙漠的落日沙丘、雪山的冰川、南极的极光与浮冰，淡淡地垫在任务下面
- 底纸与卡片加了纸的颗粒，窗口四角有极淡的同色系光晕，整体不再是一块平色
- 设置页的主题选择变成一排小风景，选之前先看见它长什么样
- 「收件箱」更名「随手记」，并成为统一的记录入口：**会打字的用一句话记全，不想背语法的用下面一排按钮点着选**（日期 / 清单 / 需求方 / 重要性 / 重复）
- 今天 / 计划 / 全部三个视图不再各带一个输入框，专心看事
- 应用图标重画：摆正、提亮，小尺寸下也认得出
- 数据默认存到本机应用数据区，装完开箱即用；想让数据随移动硬盘走，去设置换文件夹即可

## v1.1.0 · 2026-08-17

首轮真机验收反馈全量落地。

- 符号分工更清晰：`#` 只管标签，清单改用 `/清单名`（不存在自动新建），`@` 需求方——输入时都有已有项的自动补全提示
- 新增「全部」总览视图；「随时」并入收件箱，界面更简洁
- 列表排序可切换：按时间（同时间按重要性）/ 按重要性
- 自定义右键菜单：完成、专注、推明天、改日期、优先级、移清单、需求方、复制、删除
- 任务可拖拽到侧栏：拖到「今天」即改今天，拖到「计划」弹日期选择，拖到清单/需求方即归属
- 修改任务也能用快捷语法：任务卡里输一句「明天 15点 !高」即改
- 日期识别增强：十月底 / 月底 / 月初 / 月中 / 年底 /「之前」后缀；全角！！！识别优先级
- 日期选择改为草稿态：翻月不再立刻保存，点确定才生效
- 子任务可带自己的日期和优先级（默认继承母任务），到期的子任务会以「母任务 › 子任务」单独出现在今天/计划里
- 旧数据自动无损升级，本地数据永不上云

## v1.0.0 · 2026-08-17

首个版本。

- 快速添加：中文自然语言识别日期、时间、循环、清单、需求方、优先级
- 视图：收件箱 / 今天 / 计划 / 随时 / 日志 / 日历（拖拽改期）/ 四象限 / 专注 / 统计
- 需求方维度：记录每件事为谁做，按人聚合与统计
- 循环任务、子任务、到点提醒、顺延计数
- 托盘常驻 + Alt+Space 全局随手记
- 六款自然主题（森林 / 海洋 / 星空 / 沙漠 / 雪山 / 南极）× 深浅双模式
- 数据安全：原子写入、每日备份 30 份、回收站 30 天、撤销、导入导出
