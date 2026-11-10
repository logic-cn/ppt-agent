# 架构与模块边界审查（Architect 视角）

- 审查对象：`/Users/miaoyang/Documents/github/ppt-agent`（Tauri 2 + React 18 + TS + Zustand + PptxGenJS）
- 审查日期：2026-11-10
- 审查方式：只读取证（read / grep / glob / 只读 bash + 一次沙箱内临时探针测试，探针文件已删除，`git status` 干净）
- 基准文档：`README.md:150-169`（X1 架构）、`docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:98-122`（§3.2 依赖方向）、`docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:454-598`（§6 共享渲染 IR）
- 范围：分层与依赖方向、单一事实源、双渲染路径真相源、store 职责与状态机、巨型文件、Rust 后端职责边界

共 12 条发现，P0×1、P1×6、P2×5，按严重度排序。每条含证据、判断与可执行修法。

---

## P0-1 持久化加载链路按白名单重建 slide，**丢弃 `svg` / `svgStale`，并丢弃 deck 级 `transition` / `entranceAnimation`**

**严重级别**：P0（X1 架构的单一事实源在持久化边界上被切断）

**证据**

- `src/services/storage/deck-repair.ts:71-75`：`repairSlide` 从零构造 slide 对象，只写 `id` / `layout` / `title`，随后按字段逐个白名单回填（`subtitle`/`body`/`notes`/`metric`/`quote`/`bullets`/`items`/`elements`/`chart`/`image`/`sourceRefs`，见 `:77-117`），**全程没有 `svg`、`svgStale` 两个字段**。
- `src/services/storage/deck-repair.ts:20-32`：`repairDeck` 重建 deck 对象，只保留 `id`/`version`/`title`/`design`/`slides`/`createdAt`/`updatedAt`，**`:44-45` 只额外回填 `source`**；`Deck.transition`、`Deck.entranceAnimation`（定义见 `src/types/deck.ts:147-150`）同样丢失。
- `src/services/storage/deck-parse.ts:29`：`parseStoredDeck` → `repairDeck` 是**所有**加载路径的必经环节；`loadDeck`（`src/services/storage.ts:283-294`）与项目导入 `prepareImportedDeck`（`src/services/project-backup.ts:19-41`）都走它。
- `src/services/storage/deck-schema.ts:96-98` 声明了 `svg` / `svgStale` 可选，`deck-parse.ts:31` 的 zod 校验因此**不会报错**——数据在 repair 阶段静默消失，schema 只是漏过了它。
- 实证（一次性探针，已删除）：输入 `{svg:"<svg .../>", svgStale:true}` 的 slide，`repairDeck` 与 `parseStoredDeck` 输出均为 `{"id":"s1","layout":"cover","title":"封面"}`。
- 无回归测试覆盖：`src/services/storage/deck-repair.test.ts:31-108` 三个用例全部只断言 layout/metric/quote，`src/__tests__/storage.migration.test.ts:36-105` 无任何 `svg` 断言。

**影响**

1. 应用重启 / 重新打开项目 / 导入项目 JSON 后，全部页面的 SVG 设计真相被清空，退回 `render-ir` 旧链路（`src/engine/preview/index.tsx:207-215`、`src/engine/pptx-translator/index.ts:106-108`），预览观感与导出版式**整体降级**且用户不可感知——这正是 X1 要消灭的「预览/导出不一致」。
2. `transition` / `entranceAnimation`（D1 放映效果，`src/engine/pptx/exporter.ts:39-42` 注入 OOXML）在重载后失效，导出丢失转场。
3. 与 `docs/REVIEW_FINDINGS.md:40`「P0-1 已修复」记录的教训**同类**：问题不在于「白名单写漏一个字段」，而在于**用重建式白名单代替收窄式修复**，每加一个 slide 字段都会重演一次数据丢失。

**建议修法**（按顺序做，不要只补两个字段）

1. `repairSlide` 改为「以入参为基底 + 只覆盖确实非法的字段」：`const repaired = { ...slide }`，随后仅对 `id`/`layout`/`title` 做合法性修正，删除现值不存在时才补默认值。deck 级同理，`transition`/`entranceAnimation` 用 `isTransitionStyle()` 白名单校验后原样保留。
2. 在 `src/services/storage/deck-schema.ts` 旁新增一个**字段清单推导**的守卫：以 zod schema 的 `shape` key 集合为准，断言 repair 输出 key 集合 ⊇ schema key 集合（单测即可，不引入运行时开销），防止下次再漏字段。
3. 补三条回归测试：`svg`+`svgStale` roundtrip、`transition`/`entranceAnimation` roundtrip、导入含 SVG 的项目 JSON 后 `slides[i].svg` 非空。

**置信度**：高（有可复现探针输出，非推测）

---

## P1-2 流式生成按**索引**写回 store，不校验 deck 身份；切换项目/新建项目期间会把 SVG 写进错误的 deck

**严重级别**：P1（跨项目数据污染，静默发生）

**证据**

- `src/components/chat/chat-panel.tsx:449-456`：`onPlanReady` 用 `replaceSlides(pages.map(...))` 全量替换**当前** deck 的 slides。
- `src/components/chat/chat-panel.tsx:461-466`：`onPageReady` 调 `useDeckStore.getState().updateSlideSvgLive(i, svg)`——**只有索引，没有 deckId / slideId**。
- `src/store/deck.ts:254-268`：`updateSlideSvgLive` 直接 `s.deck.slides[index]`，索引越界才 no-op，**不校验 `deck.id`**。
- 同型写法在 `src/engine/svg/pipeline.ts:121-145`（按 `i` 对齐写回传入的 deck）与 `src/services/importer/pipeline.ts:300` 附近。
- `useJobStore` 的 Job 只有 `type`/`title`（`src/services/jobs/types.ts:19`），**没有 deckId/项目范围**；`runJob`（`src/store/job.ts:209-229`）也不绑定 deck。

**影响**：用户在生成过程中点「最近项目」切到另一个 deck（`src/pages/Editor.tsx:206-232` 的 load effect 只换 `deck`，不取消在跑的 job），后续页会写进新 deck 的同序号位置；旧 deck 任务结束后 `src/components/chat/chat-panel.tsx:495` 的 `useDeckStore.getState().deck!` 又对新 deck 跑首屏门与自动命名。用户看到的是「另一个项目被塞进了不相关的页面」。

**建议修法**

1. `updateSlideSvgLive(index, svg, deckId?)`：入口断言 `get().deck?.id === deckId`，不符则丢弃并 `console.warn`；调用方一律传 `targetDeck.id`。
2. `StartJobInput` 增加可选 `scope: { deckId?: string }`，`runJob` 在每次 `onPageReady` 前用 `job.scope.deckId` 与当前 deck 比对；`deck.load()` 中主动 `cancelJob` 掉属于旧 deck 的活动任务（`src/store/job.ts:171-185` 已有 `cancelJob`）。
3. 补一条测试：job 运行中 `load(otherId)`，断言 store 的 slides 不被写入。

**置信度**：高（代码路径完整可见；未跑端到端复现，但无任何反制检查）

---

## P1-3 `pptx-translator/chart.ts` 维护**自己私有的一份画布作用域**，从未被 `setCanvasScope` 更新 → 非 16:9 画布图表定位/尺寸全错

**严重级别**：P1（导出几何错误，且只在 3:4 / 1:1 画布暴露）

**证据**

- `src/engine/pptx-translator/chart.ts:32-35` 声明模块级 `let SVG_W = 1280; SVG_H = 720; SLIDE_W = 13.3333; SLIDE_H = 7.5;`，`:136-139` 用它算 `x/y/w/h`。
- `src/engine/pptx-translator/elements.ts:31-36` 的 `setCanvasScope()` 只赋值 **elements.ts 自己的**同名模块变量（`:24-27`）；`chart.ts:4` 只是 `import { setCanvasScope } from "./elements"`，`:66` 调用后 chart 的私有变量**保持不变**。
- `chart.ts:32-35` 的四个 `let` 在文件内**无任何赋值点**（grep 仅命中声明与 `:136-139` 读数），即恒为 1280×720 / 13.333×7.5。
- 测试缺口：`src/engine/pptx-translator/index.test.ts:921-937` 的「非 16:9」用例只覆盖**无 SVG 页走 render-ir 回退**，未覆盖「非 16:9 + SVG 原生图表」；`src/__tests__/export-fidelity.test.ts:72` 的 chart 断言不区分画布格式。

**影响**：`xhs-3-4`（1080×1440，`src/types/canvas.ts:18`）下，页面尺寸为 11.25×15 英寸，但图表按 13.333×7.5 换算，横向放大 1.185×、纵向压缩到 0.5×，图表会飞出画布或严重变形。预览走 SVG（正确），导出走这条错误换算——**又是一处预览/导出分裂**。

**建议修法**：删除 `chart.ts:32-35` 的私有副本，改为从 elements.ts 导出一组 getter（如 `getCanvasScope(): {svgW,svgH,slideW,slideH}`）或把这些量收进一个 `canvas-scope.ts` 单例（`setCanvasScope/getCanvasScope`），`chart.ts` 与 `elements.ts` 都读它。同时补一条 `xhs-3-4` + `data-chart-type` 的导出几何断言（期望 x≈图内 x/1080*11.25）。

**置信度**：高（纯静态可判定：chart 的 4 个变量无写点）

---

## P1-4 分层依赖方向被系统性打破（`engine → services/store/components/hooks`、`services → store`、`store → engine`），并存在 3 个真实模块级循环

**严重级别**：P1（§3.2 约束失效，导致测试难以隔离、初始化顺序脆弱）

**证据**（`engine/*` 按规定只允许 `→ types/*`、`→ themes/*`，见 `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:108-115`）

- `engine → services`：`src/engine/svg/executor.ts:1`（`@/services/llm`）、`:3`（`@/services/llm/prompts/svg-gen`）、`:28`（`@/services/i18n`）；`src/engine/svg/pipeline.ts:5`（`@/services/outline`）。
- `engine → store`（§3.2 明文禁止「`engine/*` 直接修改 Zustand store」）：`src/engine/svg/executor.ts:2` 引入并 `:141` **直接写** `useGenerationFollowStore.getState().setPartialText(...)`。
- `engine → components/hooks`：`src/engine/preview/index.tsx:2`、`:11`、`:12`、`:15`；`src/engine/preview/render-slide-viewer.tsx:10`；`src/engine/preview/svg-editor-canvas.tsx:2`。
- `services → store`（只允许 LLM/settings 场景）：`src/services/i18n.ts:4`（`useSettingsStore`）、`src/services/llm/index.ts:6`、`src/services/quality/visual-review.ts:10` 属允许的 settings 例外；但 `src/services/intent-parser.ts:1` 引入 `useDeckStore` 并在 `:9`、`:13-14` **直接读写 deck store 并执行删除/新增页**——这是「service 里藏了一个 UI 动作编排器」，违反 `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:119-122` 精神。
- `store → engine`：`src/store/deck.ts:8`（`clearRenderCache`）、`:10`（`generateSlideSvg`）——store 反向依赖引擎，使 `deck.ts` 单测必须 mock 引擎（`src/store/deck.test.ts` 即如此）。
- 循环依赖（Tarjan SCC，去测试文件后）：`services/llm/adapter.ts:6 ↔ services/llm/local-provider.ts:3`、`services/deck-patch/ai.ts:9 ↔ services/deck-patch/prompts.ts:1`、`engine/pptx-translator/chart.ts:4 ↔ engine/pptx-translator/elements.ts`。三者当前都是 `import type` 或函数级使用，尚未炸，但类型边界一旦改成值导出即成环。
- 层间耦合计（非测试文件）：`engine→services` 4 处、`engine→hooks` 3、`engine→components` 3、`services→store` 4、`store→engine` 2。

**建议修法**（按收益排序）

1. 把 `src/engine/preview/*` 整体移到 `src/components/preview/*`（它本来就是 React 组件目录：`index.tsx:1` 直接 import `react`），`engine/` 只留纯函数；这一步同时消掉 `engine→components/hooks` 全部 6 处。
2. `executor.ts:141` 的 store 写入改为**回调注入**：`GenerateSlideSvgOptions` 已有 `onPartial?: (t:string)=>void` 的位置，由 `chat-panel` 在调用点传入 `setPartialText`，engine 不再认识任何 store。
3. `intent-parser.ts` 改为纯函数：`parseUserIntent(text, deck): IntentAction[]`，由 `chat-panel.tsx:579` 执行动作；顺带可让 `src/__tests__/intent-parser.test.ts` 摆脱 store 全局态。
4. `store/deck.ts` 的 `clearRenderCache()`（`:56`）改为由 `render-ir` 缓存内部按 `deck.updatedAt` 做 key 版本化，store 不 import engine。
5. 在 CI 加一条 import 边界断言（`scripts/` 下 60 行脚本即可，按目录前缀扫描 import 图并 assert 禁止边），防止回潮——比文档约束可靠。

**置信度**：高（逐条 grep 命中具体行）

---

## P1-5 图表类型枚举三处独立定义且**已经漂移**：质量门放行检查器不认识的类型

**严重级别**：P1（校验/生成/导出三方契约不一致，质量门会误报或漏报）

**证据**

- `src/types/deck.ts:6`：`ChartType = "bar" | "pie" | "line" | "doughnut"`（唯一被持久化 schema 接受的集合）。
- `src/types/page-plan.ts:56`：`PlanChartType` 又手写一遍同样四个字面量。
- `src/engine/svg/quality/checker.ts:236-245`：第三份 `VALID_CHART_TYPES` = `area|bar|bar3D|doughnut|line|pie|radar`（注释自认「与 pptx-translator/chart.ts 保持一致」，靠人肉同步）。
- `src/engine/pptx-translator/chart.ts:19-27`：第四份，类型是 `PptxGenJS.CHART_NAME[]`。
- 漂移后果已具体化：LLM 若产出 `data-chart-type="radar"`，`checker.ts:272` 判定**合法**并放行整页，但该 slide 的 `chart.type` 无法写入 `ChartType`（`deck.ts:6`），而 `deck-schema.ts` 又不校验 SVG 内部属性，最终由 `chart.ts:76` 决定是否真的画——三处判断标准不同，等于质量门对这一类错误**没有约束力**。

**建议修法**：在 `src/types/chart.ts` 建单一事实源 `CHART_TYPES = ["bar","pie","line","doughnut"] as const` + `ChartType`，同时导出 `PPTX_ONLY_CHART_TYPES`（area/bar3D/radar，仅允许出现在 SVG 标记、不可持久化）。`checker.ts:237` 与 `chart.ts:19` 都从它派生（`chart.ts` 用 `satisfies PptxGenJS.CHART_NAME[]` 保类型）；`page-plan.ts:56` 改 `PlanChartType = ChartType`。补一条测试：对每种合法类型跑 `checkChartData` 与 `translateChart`，断言两者对类型的接受集合完全相等。

**置信度**：高

---

## P1-6 语义角色集合与「layout→role」映射第二处手写，与 `page-plan.ts` 的显式映射表并存

**严重级别**：P1（与 P0-2 同类风险复发：`REVIEW_FINDINGS.md:42-53` 明确要求「禁止在 pipeline 中直接类型断言，必须经映射表」）

**证据**

- 权威定义：`src/types/page-plan.ts:21-31`（`SEMANTIC_ROLES`）、`:38-48`（`ROLE_TO_LAYOUT`）、`:51-53`（`semanticRoleToLayout`，含「未知一律 content」兜底）。
- 第二份手写：`src/store/deck.ts:117-127` 的 `SEMANTIC_ROLE_SET`，`src/store/deck.ts:129-133` 的 `toSemanticRole()` 用 `layout as PagePlanItem["role"]` **类型断言**把 `layout` 强转成 role——`timeline`/`metrics` 恰好同名才没错，而 `two-column`/`cols-2..6`/`chart`/`image` 全部落回 `content`，于是「重画一个 chart 页」会以 `content` 角色重新规划（`src/store/deck.ts:437`），图表页的结构锚点丢失。
- 两份集合不是同一语义空间：`SEMANTIC_ROLE_SET` 里混入了只存在于 layout 空间的 `comparison`/`process` 与 layout 值 `metrics`/`quote`/`timeline`。

**建议修法**：在 `page-plan.ts` 增加反查表 `LAYOUT_TO_ROLE: Record<SlideLayout, SemanticRole>`（`chart/image/cols-*→content`、`two-column→comparison` 等显式列出），`deck.ts:129-133` 改为调用它并删除 `SEMANTIC_ROLE_SET`。这样新增 layout 时 `Record<SlideLayout, ...>` 会**编译报错**强制补齐，而不是静默降级。

**置信度**：高

---

## P1-7 `store/deck.ts` 同时承担 LLM 编排、历史、持久化三种职责；`persist()` 存在 dirty 标志竞态

**严重级别**：P1（状态机正确性 + 职责越界，直接导致 §3.2 的 `store→engine` 反向依赖）

**证据**

- `src/store/deck.ts:425-491` `regenerateSlide`：在 store 内组装 pagePlan、拼 contentBrief、调 LLM（`:478-487`）、再 `updateSlide` 写回。这条 67 行逻辑属于 service 层（对比 `src/engine/svg/pipeline.ts` 才是生成编排的正位）。
- `src/store/deck.ts:54-58`：`snapshot()` 名为「取历史快照」，却在里面调 `clearRenderCache()`（缓存副作用混入纯历史辅助函数），使 `pushHistory` 路径难以推理。
- `src/store/deck.ts:536-541` `persist()`：`await saveDeck(deck)` 之后无条件 `set({ dirty: false })`。若 `await` 期间用户继续编辑（`debouncedPersist` 的 2s 窗口与 30s 自动保存都可能重叠，见 `:93-101`），新改动会被标记成「已保存」。**同一 deck 的两次 `persist` 并发时写盘顺序也不保证**（`src/services/storage.ts:296-306` 无串行化，只有索引有锁 `:313-320`）。
- `src/store/deck.ts:64-67`：`lastCoalesce` 是模块级全局，虽然 `load/createDeck` 里重置（`:172`、`:197`），但多窗口/多 store 实例场景不稳。
- `src/store/deck.ts:508`：undo 时 `future` **无上限**（`past` 有 50 条截断 `:90`），长会话反复 undo/redo 会持续增长（每个 entry 是 `structuredClone` 全 deck，含 SVG 字符串）。

**建议修法**

1. `regenerateSlide` 整体搬到 `src/services/generation/regenerate-slide.ts`（纯函数：入参 deck+slideId+signal，返回新 svg），store 只保留 3 行调用。顺带消掉 `deck.ts:10 → engine/svg/executor` 反向依赖。
2. `snapshot()` 去掉 `clearRenderCache()`，改为在调用点显式调用；或让 render-ir 缓存自带版本号（见 P1-4 建议 4）。
3. `persist()` 用「写入序号」守卫：`const seq = ++persistSeq; const saved = structuredClone(get().deck); await saveDeck(saved); if (seq === persistSeq && get().deck === ???)`——更简单可靠的写法是在 `saveDeck` 内部按 deck.id 串行化（复用 `withIndexLock` 的模式），并在 `set({dirty:false})` 前比对 `deck.updatedAt` 是否仍等于快照值。
4. `future` 同样截断到 50（与 `past` 对称）。

**置信度**：中高（逻辑竞态可从代码判定；未构造时序复现）

---

## P2-8 孤儿模块与「同名不同实现」的重复模块（含一处常量分叉）

**严重级别**：P2（腐化，且会诱导后来者改错文件）

**证据**

- `src/engine/shared/layout.ts:3-25` 整文件**无任何引用**（grep `engine/shared` 零命中），而它与 `src/engine/render-ir/layout.ts:3-22` 是同一组函数的两份实现，且**列间距常量不同**：`shared/layout.ts:13` 用 `gap = 0.025`，`render-ir/layout.ts:4` 用 `gap = 0.02`。改错文件会静默改变版式。
- `src/engine/preview/utils.ts:1-36`（`rectToStyle`/`spacingPadding`/`truncate`）无引用；`rectToStyle` 的同名实现又在 `src/engine/preview/render-slide-viewer.tsx:18-27` 重复了一遍。
- `src/engine/pptx/layouts/` 是**空目录**（0 文件），`src/engine/shared/` 只剩死文件。
- `src/engine/svg/spec-contract.ts:22-27` 的 `SVG_CONTRACT`（含硬编码 `width:1280,height:720`）**仅测试引用**（`spec-contract.test.ts:2,79,102-105`），生产代码只用 `validateSvgContract`——一个「导出给外部看」的假接口，且与 `types/canvas.ts` 的画布注册表重复。
- `src/services/jobs/index.ts`、`src/services/quality/index.ts` 作为 barrel 存在，但 `src/services/storage` 同时是**文件 `storage.ts`（655 行）与目录**——`import "@/services/storage"` 解析到文件、`import "./storage/deck-parse"` 解析到目录，两套入口并存，新人极易改错。

**建议修法**：删除 `engine/shared/layout.ts`、`engine/preview/utils.ts`、空目录 `engine/pptx/layouts/`；`SVG_CONTRACT` 改为由 `getCanvasFormat(DEFAULT_CANVAS_FORMAT_ID)` 派生（保留导出供文档/测试用）；`services/storage` 拆分落地——把 `storage.ts` 里的 deck 部分移到 `storage/deck-store.ts`、palette 部分移到 `storage/palette-store.ts`，文件与目录同名歧义一并消失。

**置信度**：高（grep 零引用为硬证据）

---

## P2-9 1280×720 画布常量散布 8+ 处，`types/canvas.ts` 注册表不是事实源

**严重级别**：P2（改画布默认值必然漏改）

**证据**：权威注册表在 `src/types/canvas.ts:16-20`（`CANVAS_FORMATS`）与 `:25`（`PX_PER_INCH = 96`），但以下位置各自硬编码：

- `src/engine/svg/spec-contract.ts:23-24`、`:29`（`DEFAULT_CANVAS`）
- `src/engine/svg/embed-image.ts:15-17`（解析失败兜底 1280/720）
- `src/engine/svg/rasterize.ts:11`
- `src/engine/pptx-translator/elements.ts:24-27`、`src/engine/pptx-translator/chart.ts:32-35`（见 P1-3）
- `src/engine/preview/svg-editor-canvas.tsx:96-97`
- `src/engine/preview/render-slide-viewer.tsx:51,54,100,136,200-201,214,238`（7 处 `px * width / 1280` 缩放）
- `src/services/quality/visual-review.ts:82`（提示词里写死「画布 1280×720」，非 16:9 时直接对模型说错话）

**建议修法**：`types/canvas.ts` 增 `DEFAULT_CANVAS_W/H`、`baseScale(width)` 两个导出；`spec-contract.ts` 的 `DEFAULT_CANVAS` 与 `SVG_CONTRACT` 都从它派生；`visual-review.ts:82` 改用 `getCanvasFormat(design.canvasFormat)` 拼提示。`render-slide-viewer.tsx` 的 `width/1280` 可统一为一个 `scale(px)` 闭包（其 `:238` 已经有这种写法，推广即可）。

**置信度**：高

---

## P2-10 巨型文件：`svg/quality/checker.ts`(1567) 与 `pptx-translator/elements.ts`(1458) 是「七个模块塞进一个文件」

**严重级别**：P2（可维护性 + 审查/测试粒度）

**证据**

- `src/engine/svg/quality/checker.ts` 内含至少 7 个互不依赖的关注点：SVG 正则扫描工具（`:36-92`）、几何越界（`:94-224`）、图表校验（`:265-352`）、内容必现（`:385-441`）、字号锚点（`:498-544`）、cohort 一致性（`:552-620`）、预设/图标词表校验（`:624-670`）、颜色合法性（`:692-718`）、文本几何（`:721-938`）、美学/对比度（`:941-1121`）、图表几何（`:1121-1222`）、版式平衡（`:1223-1284`）、视觉节奏（`:1335-1438`）、原子修复 `autoPatchSvg`（`:1439-1530`）、色板对比（`:1531-`）。对应测试 `checker.test.ts` 已 1027 行——单文件测试规模已接近上限。
- `src/engine/pptx-translator/elements.ts` 同时是：坐标换算与画布作用域（`:24-60`）、字体/OOXML 归一（`:67-71`）、transform 数学（`:73-195`）、颜色与透明度（`:196-296`）、主编排 `translateSvgToSlide`（`:304-418`）、各形状翻译（`:419-640`）、文本流模型（`:640-851`）、path 语法解析与分类（`:852-1193`）、polygon/polyline/image（`:1346-1457`）。

**建议修法**（机械切分，不改行为，靠现有测试兜底）

1. `checker.ts` → `quality/scan.ts`（`:36-92` 工具）、`quality/rules/{bounds,chart,content,typography,cohort,palette,aesthetics,geometry,balance,rhythm}.ts`，`checker.ts` 只留 `checkSvg()` 编排（≈50 行）。
2. `elements.ts` → `translator/{coords,transform,color,text-flow,path,shapes}.ts`，`elements.ts` 只留 `translateSvgToSlide` 编排 + `ooxmlFontFace`（后者建议提到 `pptx/ooxml-font.ts`，因为 `pptx/theme.ts:17` 也在用它）。
3. 切分前先跑一次 `pnpm test --coverage` 存基线，切分后要求 `checker.test.ts`/`index.test.ts` **不改一行**仍全绿——这是切分安全性的判据。

**置信度**：高

---

## P2-11 Rust 后端：整体仍薄，但 `commands/` 已承载业务逻辑，且下载取消是**全局开关**

**严重级别**：P2（`src-tauri/src` 仅 1706 行，未见失控；但边界已开始模糊）

**证据**

- 薄的部分做得不错：`src-tauri/src/lib.rs:12-38` 只是注册；`commands/secret.rs:1-37` 纯 keyring 转发；`commands/fs.rs:30-45` 有 `ensure_within_app_data` 路径约束。
- 业务逻辑泄漏：`commands/model_manager.rs`（460 行）内含断点续传、sha256 校验、许可文件写入（`:93-117`）、磁盘预检、多源切换——这是产品策略而不只是 IPC 转发；`commands/local_llm.rs`（694 行）内含 JSON→GBNF grammar 编译器（`:473-525`）与生成 watchdog（`:42-48`）。
- **具体缺陷**：`commands/model_manager.rs:17` 的 `static DOWNLOAD_CANCEL: AtomicBool` 是**进程级单例**，`model_download_cancel()`（`:364`）无参数——取消任一模型下载会置位全局标志，`try_download_one`（`:119`）若检查该标志则**所有**并发下载一起中断。与 `:20` 的 `DOWNLOAD_LOCK`（互斥，本意是防并发）语义冲突：既然只允许一个下载，用全局标志勉强成立，但一旦放开并发就是 bug。
- `commands/local_llm.rs:651` 的 `#[test] fn local_llm_chat_repl_for_bench` 把交互式 REPL 留在生产 crate 的测试里（`:608` 另有一个依赖真实模型的用例），`cargo test` 体验受污染。

**建议修法**：`DOWNLOAD_CANCEL` 改为 `Mutex<HashMap<String, Arc<AtomicBool>>>`（按 `file_name` 或 jobId 维度），`model_download_cancel(file_name)` 带参；把「多源下载+校验+许可」抽成 `src/models/download.rs` 纯模块，`commands/model_manager.rs` 只做参数转换与错误映射；REPL 用例移到 `#[ignore]` 或 `src-tauri/examples/`。

**置信度**：中高（全局标志的并发后果依赖 `try_download_one` 内部检查点，未能逐行确认所有检查位置）

---

## P2-12 双渲染路径现状：`render-ir` 不是「共享 IR」，而是**只服务无 SVG 页的回退分支**；同时出现了第三份版式几何权威

**严重级别**：P2（架构承诺与实现存在差距，且正是 P0-1 让这条回退路径变成事实主干）

**证据**

- `render-ir` 的实际消费方：`src/engine/pptx-translator/index.ts:118-123`（**仅当** `slides.some(s => !s.svg)` 才构建）、`:133-135` 回退渲染；`src/engine/preview/index.tsx:207-215`（当前页无 svg 时）；`src/components/presentation-mode.tsx:38-42,126-127`；`src/components/outline/sortable-slide-item.tsx:9` 的缩略图（`index.tsx:292-303` 同为 svg 优先）。
- 因此 `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:454-469`（§6「预览/导出共享渲染 IR」）在 X1 之后**只剩兜底意义**：真正的真相源是 `slide.svg` 字符串。这个结论本身没错（X1 就是这样设计的），但**`render-ir` 因此成了不会被诚实评估的死代码温床**：`render-ir/build.ts` 仍 651 行、`engine/layout-geometry.ts:4-66` 仍维护 13 种 layout 的百分比矩形、`pptx/render-slide.ts` 298 行，全部只在回退分支被调用；`renderer-config.ts:10` 的 `RendererMode` 已只剩一个取值 `"render-ir"`（`:12-14` 的 env flag 是空转的 feature flag）。
- 第三份几何权威：SVG 生成端的版式由 `src/engine/svg/layout-skeleton.ts:409` `buildLayoutSkeleton`（程序算骨架）与 `src/services/llm/prompts/svg-gen.ts:51-57`（提示词里手写的 1280 基准像素对照）共同定义，而回退路径用 `layout-geometry.ts` 的百分比矩形——三套几何描述同一批 layout，无一致性测试。
- 尾风险：只要 P0-1 未修，用户重载后就会掉进这条几乎无人回归的路径（`docs/REVIEW_FINDINGS.md:132-137` 声明的「预览 vs 导出像素对比」golden 测试也优先覆盖 SVG 链路）。

**建议修法**

1. **先做决策，别继续两头维护**。二选一：(a) 保留回退——则为 `render-ir` 明确「legacy 只读」定位，在文件头标注弃用，并限制 `layout-geometry.ts` 只供 `render-ir` 内部使用；(b) X1 已成熟则删除回退——`pptx-translator/index.ts:133-135` 改为「无 svg 页导出占位提示页 + job 警告」，`render-ir` 整体移入 `src/legacy/`（约 1000 行可下线，覆盖率分母也随之下降）。
2. 无论哪种，补一条**跨链路一致性测试**：同一 `SlideLayout` 分别经 `buildLayoutSkeleton` 与 `layout-geometry` 计算，断言标题/正文区中心点偏差 < 5%——防止三套几何继续各自漂移。
3. `renderer-config.ts` 既然只有一种模式，删掉 `setRendererMode` 与 env flag（无调用点），避免「看起来可切换、实际不可切」的假抽象。

**置信度**：高（消费方 grep 完整）

---

## 总体架构判断

1. **X1 的方向是对的，但「SVG 是设计真相」这一命题目前只在内存里成立，在磁盘上不成立。** P0-1 让每次加载都回退到 `render-ir`，等于把 §6 的回退路径变成了默认路径。这是本次审查唯一的 P0，也是「预览=导出」承诺的根因；修复成本极低（收窄式 repair + 3 条 roundtrip 测试），优先级应高于任何新功能。

2. **§3.2 的依赖方向已在事实上失效**：`engine→services/components/hooks` 10 处、`services→store` 4 处、`store→engine` 2 处，另有 3 个模块级循环。根因不是纪律松懈，而是**边界划错了**——`engine/preview/` 里放的是 React 组件、`store/deck.ts` 里放的是 LLM 编排。把 `engine/preview/*` → `components/preview/*`、`regenerateSlide` → `services/generation/*`，可以一次消掉一半违规且不改变任何行为。

3. **「单一事实源」在本项目里已经是一个被反复验证的模式**（`types/layouts.ts` 修好了 P0-1，`IMAGE_SOURCES` 也照此办理），但同一模式没有推广到**所有**枚举与常量：图表类型（4 份）、语义角色（2 份）、画布尺寸（8+ 处）、版式几何（3 套）、列间距算法（2 份且参数不同）。这些都是「复制一次、漂移一次、静默错一次」的同构风险，用 `Record<Union, X>` + 编译期穷尽检查即可根治，不需要新框架。

4. **状态机的真实风险不在 undo/redo（那部分写得相当细致），而在「异步任务 × 项目切换」这个交叉点**：job 没有项目作用域、SVG 回写只认索引、`persist` 的 dirty 标志无写入序号守卫（P1-2 / P1-7）。三条都是「单项目单人正常使用不会触发、一旦触发就是数据错乱」的类型，建议作为下一轮 P1 集中处理，并用「任务运行中切换项目」这一条 e2e 场景兜住。

5. **可维护性成本正在从「文件大」转向「测试不准」**：`checker.ts` 1567 行配 1027 行测试，单条规则失败时很难定位是哪一层；`render-ir` 近 1000 行代码没有明确的生产责任人（只跑回退）。建议把「机械切分大文件」和「给 `render-ir` 定生死」放在同一个迭代里做，因为切分需要靠现有测试当安全网，而 `render-ir` 的去留会直接改变覆盖率分母与 CI 门禁的松紧。
