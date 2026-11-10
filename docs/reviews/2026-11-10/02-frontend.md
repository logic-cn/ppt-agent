# 前端与交互审查（React / A11y / UX 视角）

- 仓库：`/Users/miaoyang/Documents/github/ppt-agent`
- 范围：`src/components/**`、`src/pages/**`、`src/hooks/**`、`src/store/deck.ts`、`src/styles.css`、`tailwind.config.ts`、`src/locales/**`
- 方法：只读取证（read / grep / node 只读脚本）。已先核对 `CHANGELOG.md` 未发布小节与最近 29 个提交，**不重复报告已修复项**。
- 结论：本轮共 12 条，其中 P1 5 条、P2 7 条。近期修复（弹窗焦点陷阱与 Escape、检查器字段草稿合并、IME 回车、语义色令牌、按钮组件统一）经复核**确实生效**，下列条目均为其**尚未覆盖到的分支**。

## 已复核确认"已修好"的部分（不作为发现）

- `src/hooks/use-dialog-focus.ts:17-59` 的焦点移入 / Tab 循环 / 关闭归还，在 ConfirmDialog、SettingsDialog、PresetPickerDialog、ImportDialog 四处均正确接入。
- `src/components/inspector/slide-tab.tsx:35-98` 的 `lastCommitted` 守卫 + 独立卸载清理，跨字段丢数据问题已修复且有针对性单测（`slide-tab.test.tsx:95-114,167-180`）。
- i18n 键集合已用 node 脚本比对：`zh.ts` 615 键、`en.ts` 615 键，**无缺失键、无 `{placeholder}` 不匹配**（历史差异已补齐）。
- IME 回车防误提交已在 `chat-panel.tsx:671-681`、`image-tab.tsx:96-104`、`preset/PresetPickerDialog.tsx:176-185` 三处到位。

---

## P1-1｜导入弹窗的拖放区不可键盘操作，键盘用户无法导入任何文件

- 证据：`src/components/import-dialog.tsx:555-573`（`<div onClick={...} onDragOver onDrop ...>`，无 `role`、无 `tabIndex`、无 `onKeyDown`）；`src/components/import-dialog.tsx:583-594`（真实 `<input type="file" className="hidden">`，`display:none` 无法聚焦）
- 问题：文件导入的唯一入口是一个"看起来像按钮"的 div。鼠标能点，键盘 Tab 跳不到；读屏只把它当作普通容器朗读，内部提示文案也没有关联到任何可操作控件。文件导入是产品三大入口之一（`src/pages/Home.tsx:192-208`），对纯键盘用户而言这条主链路完全断裂。
- 建议：把拖放区改为 `<button type="button">`（或加 `role="button" tabIndex={0}` + Enter/Space 处理），并用 `aria-describedby` 关联格式提示；文件 input 保留但不必可聚焦。
- 置信度：高（代码直证，无运行依赖）

## P1-2｜首页"项目列表加载失败"被静默吞掉，存储故障表现为"没有项目"

- 证据：`src/pages/Home.tsx:43-54`（`void loadRecent().catch(() => {})`，注释即写明"失败时保持空状态"）；`src/store/project.ts:14-21`（`loadRecent` 捕获后置 `loading:false` 再抛出）；`src/pages/Home.tsx:251-256`（渲染只区分 loading / `recent.length === 0` / 列表，**无错误分支**）
- 问题：磁盘不可读、索引 JSON 损坏、Tauri IPC 鉴权失败等情况下，用户看到的是熟悉的"快速开始"空状态——与"确实没有项目"完全无法区分。用户第一反应会是"我的项目丢了"，而实际可能只是读失败；且没有任何重试入口（`pageshow`/`focus` 重试是静默的，失败仍无声）。
- 说明：CHANGELOG 的"首页项目列表——加载与删除失败不再静默"只覆盖了**删除**（`Home.tsx:347-361` 有 toast），**加载**仍未覆盖。
- 建议：在 `useProjectStore` 增加 `error` 字段，首页为错误态单独渲染 banner + "重试"按钮（复用 Toast/Alert 风格）；空状态与错误态不得共用同一视觉。
- 置信度：高

## P1-3｜放映模式是模态层，但没有模态语义与焦点管理

- 证据：`src/components/presentation-mode.tsx:108-112`（`<div className="fixed inset-0 z-50 ... bg-black">`，无 `role="dialog"`、无 `aria-modal`、无 `aria-label`）；全组件无 `ref`/`.focus()`/焦点陷阱；键盘依赖 `window.addEventListener("keydown", onKey, true)`（`:83-84`）
- 问题：放映期间编辑器 DOM 仍在文档流中（只是被覆盖），焦点停留在被遮挡的按钮上。读屏用户按下 F5 后没有任何"已进入放映"的通知，Tab 会在看不见的编辑器控件之间游走，可能误触删除/导出等操作；屏幕阅读器也不会把放映层当作新上下文。
- 说明：CHANGELOG「弹窗与提示——焦点管理、Escape 关闭」修的是 4 个 dialog 组件，放映层不在其列；其键盘修复（捕获阶段独占方向键）只解决按键丢失，未解决焦点。
- 建议：容器加 `role="dialog" aria-modal="true" aria-label={t("present.title")}`；挂载时把焦点移到容器（`tabIndex={-1}`）并做焦点陷阱；退出时归还焦点给"放映"按钮；幻灯片变化时用 `aria-live="polite"` 播报页码。
- 置信度：高

## P1-4｜每次 deck 变更都全量重跑质量检查，流式生成下是 O(n²)

- 证据：`src/pages/Editor.tsx:110-119`（`liveFindings = useMemo(() => checkDeckQuality(deck, {...}), [deck, pendingRules, relaxedStructure])`）；`src/services/quality/deck-quality.ts:474-497` → `checkSvgFindings`（`:384-426`）对 `deck.slides` 逐页调用 SVG 契约/几何/美学/对比度检查；`checker.ts:94-113` 对每页 svg 字符串做多轮正则扫描
- 问题：`deck` 对象在每次 300ms 防抖落盘、每次 `updateSlideSvgLive`（流式生成逐页上屏）都会换新引用，于是整本 deck 重算一遍。生成过程中 `onPageReady` 每页触发一次 → 20 页 deck 合计约 20+19+…+1 次全量页扫描；检查器里连续打字时每 300ms 也是全量。大 deck（页数多 + SVG 体积大）下表现为输入延迟与预览掉帧。
- 建议：按页缓存检查结果（key 用 `slide.id + slide.updatedAt/引用`），只重算变更页；或把 `liveFindings` 改为仅在空闲时（`requestIdleCallback`）+ 导出前同步计算，并用 `skipSvgChecks` 做非导出场景的降级。
- 置信度：高（结构性证据；具体卡顿幅度需在 20 页真实 deck 上实测）

## P1-5｜AI 对话区与生成状态没有 live region，读屏用户得不到回复

- 证据：`src/components/chat/chat-panel.tsx:747-851`（消息列表是普通 `div`，无 `role="log"`/`aria-live`）；`src/components/chat/chat-panel.tsx:843-848`（"思考中"只有 `Loader2` + 文本，无 `role="status"`）；质量报告与首屏门横幅（`:749-781`）同理
- 问题：用户发出请求后，助手回复、失败提示、质量报告都是"静默插入 DOM"。读屏用户既不会被告知"正在生成"，也不会被告知"已生成 N 页"或"生成失败"。全应用目前仅 Toast（`ui/toast-container.tsx:21-25`）与过期角标（`engine/preview/index.tsx:219-221`）两处 live region。
- 建议：消息容器加 `role="log" aria-live="polite" aria-relevant="additions"`；loading 行加 `role="status"`；生成失败走 `role="alert"`。
- 置信度：高

## P2-6｜备注 tab 未跟进 slide-tab 的草稿守卫，AI patch / 撤销会冲掉正在输入的备注

- 证据：`src/components/inspector/notes-tab.tsx:12-17`（`useEffect(() => setDraft(slide.notes ?? ""), [slide.id, slide.notes])`，无 `lastCommitted` 比对）；`:24-30`（防抖 300ms，但**没有卸载/切页清理 effect**）
- 问题：两条用户可见路径。①正在输入备注时应用 AI patch 或按 Cmd+Z，`slide.notes` 变化直接重置 `draft`，未落盘的输入被清掉（`slide-tab.tsx:47-67` 已用"自身落盘回显不打断输入"修掉同类问题，备注 tab 没同步）。②输入后 300ms 内切到别的 tab，组件卸载但定时器仍会触发 `onUpdate`，写入的是旧页闭包——若该页已被删除则静默丢弃。
- 建议：照搬 `slide-tab` 的 `lastCommitted` 守卫；把定时器清理放进 `useEffect(() => () => clearTimeout(timer.current), [slide.id])`。
- 置信度：高

## P2-7｜焦点环与 hover 态文字没达到对比度门槛

- 证据：`src/styles.css:94-96`（`:focus-visible { ring-2 ring-accent/60 }`）；`src/styles.css:20`（light `--accent: 59 87 232`）、`:49`（dark `--accent: 110 136 255`）；`src/components/chat/chat-panel.tsx:791-795`（复制按钮 `text-text-muted hover:bg-bg-hover`，hover 后文字仍是 muted）
- 实测（sRGB 相对亮度公式，脚本计算）：焦点环 accent/60 对 `--bg-base` 为 **2.57:1（浅色）/ 2.88:1（深色）**，低于 WCAG 1.4.11 对非文本 UI 组件要求的 3:1；`--text-muted` 在 `--bg-hover` 上为 **4.42:1（浅色）/ 4.36:1（深色）**，低于 4.5:1。
- 问题：键盘用户在浅色主题下几乎看不出焦点框（尤其落在浅底容器上的图标按钮）；hover 到聊天复制按钮时文字反而略微更难读。令牌本体已达标的（secondary 7.7、muted on elevated 5.18）说明是**透明度修饰**这一步把对比度拉下去了。
- 建议：焦点环改用满不透明 `ring-accent` 或新增 `--focus-ring` 专用令牌；hover 态文字统一提升到 `text-text-secondary` 以上（`IconButton` 的 `ghost` 变体已这样做，聊天里的手写按钮未统一）。
- 置信度：高（数值可复算）

## P2-8｜面板分隔条的 aria-label 硬编码英文

- 证据：`src/pages/Editor.tsx:1087-1089`（`aria-label={side === "left" ? "outline panel width" : "inspector panel width"}`）
- 问题：中文界面下读屏播报英文串（而同一控件族的其他文案 `editor.expandOutline` 等都走了 `t()`）。这是本轮 i18n 键**已全对齐**的前提下，唯一剩下的硬编码用户可听文案。
- 建议：新增 `editor.outlineWidth` / `editor.inspectorWidth` 两个键，`aria-valuetext` 一并给出"280 / 220–420 像素"的本地化描述。
- 置信度：高

## P2-9｜从溢出菜单打开的弹窗，关闭后焦点丢到 body

- 证据：`src/hooks/use-dialog-focus.ts:23`（`previouslyFocused = document.activeElement`）、`:57`（`previouslyFocused?.focus?.()`）；`src/pages/Editor.tsx:684-694`（菜单项 `onClick` 里先 `setOverflowOpen(false)` 再 `setImportOpen(true)`）
- 问题：菜单卸载后其菜单项节点已脱离文档，关闭导入弹窗时 `focus()` 落在游离节点上，浏览器把焦点交给 `<body>`。键盘用户从"更多 → 导入"进入、按 Esc 关闭后，Tab 会从页面顶部重新开始，丢失原位置（同类路径还有 `Editor.tsx:707-717` 的删除项目）。
- 建议：`useDialogFocus` 记录触发元素改为 `event` 无关的稳定锚点——调用方可选传 `returnFocusRef`；或关闭时若 `previouslyFocused.isConnected === false`，则回退到菜单触发按钮。
- 置信度：中高（依赖 `isConnected` 语义，未在 WebView 实测）

## P2-10｜重画 prompt 里内嵌中文标签，英文界面下输出语言漂移

- 证据：`src/store/deck.ts:452-475`（`briefParts.push(\`副标题：${slide.subtitle}\`)`、`正文：`、`核心指标：`、`引言：`、`要点列表：`、`图表（` 等中文字面量直接拼进 `contentBrief`）
- 问题：界面语言为 en 时，用户在英文 deck 上点"重画同步"，送给 LLM 的内容简报是中英混杂（`副标题：Q3 revenue`），提示词语言不一致会诱导模型把该页文字改回中文——用户看到的是"重画之后整页变中文了"。同类中文字面量还出现在 `src/services/deck-patch/prompts.ts` 之外的单页重画路径 `Editor.tsx:270`（`仅修改以下指定元素…修改要求：`）。
- 建议：把 briefing 标签抽成本地化键（或在 `t()` 之上做 `lang` 分支），让 prompt 语言与 `settings.lang` 对齐；至少对英文界面改用英文标签。
- 置信度：中高（影响依赖模型行为，未做 A/B 实测）

## P2-11｜图表 tab 的文本字段受控值取自 props 而非草稿，防抖窗口内会被回退

- 证据：`src/components/inspector/chart-tab.tsx:165-172`（`<input value={chart.title ?? ""} onChange={... updateChartText(...)}>`，其中 `chart = slide.chart` 来自 props）；`:188-203`（行标签/数值同理 `value={row.label}` / `value={row.value}`）；草稿实际存在 `pendingChart.current`（`:34,78-89`）却**没有**喂给 `value`
- 问题：`scheduleChart` 不 `setState`，300ms 内输入完全依赖"浏览器保留 DOM 值"这一副作用。只要期间发生任何无关重渲染（job 进度、Toast、质量报告、生成跟随、其它 store 订阅），输入框就被重置成 300ms 前的旧值，用户正在打的图表标题/数据行会跳回。相比 `slide-tab`（草稿驱动 `value`）这是同类问题的回潮。
- 建议：新增 `chartDraft` state（或 `useSyncExternalStore` 读 `pendingChart`），`value` 走 `pendingChart.current ?? chart`；落盘后清空草稿。
- 置信度：中高（时序相关，稳定复现需构造外部重渲染）

## P2-12｜两处静默失败：聊天复制、Cmd+S 保存

- 证据：`src/components/chat/chat-panel.tsx:89-97`（`catch { /* clipboard 不可用时静默失败 */ }`，`copiedId` 不置位，图标永远不变成 ✓）；`src/hooks/use-keyboard-shortcuts.ts:42-51`（`void persist().then(() => toast("已保存"))`，**无 `.catch`**）；`src/store/deck.ts:95-101`（`debouncedPersist` 里 `get().persist()` 同样无 catch），`deck.ts:536-541`（`saveDeck` 抛错会向上传播）
- 问题：①复制失败时按钮毫无反应，用户以为复制成功，粘出来是旧内容——聊天里的 patch 摘要属于会被用户直接粘贴的文本。②磁盘写失败（权限、磁盘满、IPC 异常）时 Cmd+S 既不给"已保存"、也不报错，而是产生未处理的 Promise rejection；2s 自动保存同样静默。用户会持续以为已落盘，直到重开发现改动丢失。
- 建议：复制加 catch → `warning` toast（`common.copyFailed`）；保存路径 `catch` → `error` toast（"保存失败：<原因>"），并把 `dirty` 保持在 true 以便重试。
- 置信度：中高（`saveDeck` 失败条件未在真机触发）

---

## 附：建议的修复优先级

1. 先修 P1-2、P1-1（数据可信度 + 主链路可达性，改动小、收益直接）。
2. P1-3、P1-5 是同一主题（模态与播报），可一次补齐 `role`/`aria-modal`/live region。
3. P1-4 属性能架构，建议单独立项（页级检查缓存），避免和其它修复相互阻塞。
4. P2-6、P2-11 属"检查器草稿同步"的同一遗漏模式，建议抽一个 `useDebouncedDraft` 统一，避免第三个 tab 再犯。
