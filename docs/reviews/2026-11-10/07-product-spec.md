# 07 · 产品规格符合性与文档一致性审查（PM 视角）

- 审查人：product-pm
- 审查时间：2026-11-10
- 审查方式：只读（read / grep / glob / `git log` / `git show` / curl 只读探测），未运行构建、未执行任何 git 写操作
- **基线声明**：本报告以 `53e3f98`（v0.1.1 之后 29 个提交未发布）为基准取证。审查期间仓库被追加了两次未授权提交（`8fd29a4` 版本号 0.1.1→0.1.2、`4c202a2` .gitignore 加 coverage/），凡涉及版本号 / CHANGELOG / 未发布数量的结论均已按 `53e3f98` 口径标注，并注明该基线在审查过程中被动过。

---

## A. README 特性核对表

README 与 README.zh-CN.md 的特性清单一致（仅语言不同）。逐条核对如下。

| # | README 声称 | 状态 | 实现证据（file:line） |
|---|---|---|---|
| 1 | AI 生成：输入主题生成完整 PPT | ✅ 已实现 | `src/components/chat/chat-panel.tsx:434`（`buildDeckSvgs`）、`src/engine/svg/pipeline.ts:64`、`src/services/outline.ts:129` |
| 2 | 生成参数控制（场景/语气/密度/受众/图表倾向/页数） | ✅ 已实现 | `src/components/chat/generation-options-bar.tsx:70-190`（6 个字段全有控件）、`src/types/generation.ts:24-46`、`src/services/outline.ts:155` |
| 3 | 大纲编辑器：拖拽排序、**嵌套 bullet**、实时预览 | ⚠️ 部分实现 | 拖拽排序 ✅ `src/components/outline/outline-editor.tsx:110-137`（dnd-kit）；实时预览 ✅ `src/engine/preview/index.tsx:106`。**嵌套 bullet 的编辑入口未找到**：大纲项只可编辑 title/layout（`src/components/outline/sortable-slide-item.tsx:157,166`），检查器只**只读展示** bullets（`src/components/inspector/slide-tab.tsx:164-180`），`BulletNode.children` 无处可增删改。嵌套结构只能由 AI 生成或 Deck Patch 写入 |
| 4 | 设计系统：12 套色板 × 12 种风格 + 自定义色板 | ✅ 已实现（数字准确） | `src/design/palettes.ts:11-171`（12 个 id：`business-blue`…`sunset-warm`）、`src/design/visual-styles.ts:19-185`（12 个 id：`swiss-minimal`…`mono-luxury`）、自定义色板 `src/store/custom-palettes.ts:22-35` + `src/components/design/PalettePicker.tsx:41-50,158` |
| 5 | 原生图表：柱/折/饼可在 PowerPoint 编辑 | ✅ 已实现 | `src/engine/pptx-translator/chart.ts:21-25`（bar/bar3D/line/pie）、`src/engine/pptx-translator/elements.ts:330-343`（读 `data-chart-type` 走原生图表翻译，手绘子元素不逐个翻译） |
| 6 | 配图：Openverse 搜图 + URL / 本地上传，检查器一键应用 | ✅ 已实现 | `src/services/image-search.ts:37`（Openverse 端点）、`:132`（Pexels 可选源）、`src/components/inspector/image-tab.tsx:46`（搜图走 job），SVG 嵌入 `src/engine/svg/embed-image.ts` |
| 7 | 文档导入：Word / Markdown / PDF / URL | ✅ 已实现 | `src/services/importer/docx.ts:15`（mammoth）、`markdown.ts`、`pdf.ts:118`（pdfjs 文本层）、`url.ts:114`、`index.ts:2-5`。注意 PDF **仅文本层**，扫描件只给警告（`pdf.ts:140-142`） |
| 8 | 本地存储，数据不出本地 | ✅ 已实现 | `src/services/storage.ts:44-70`（Tauri fs 为主、localStorage 降级），路径约束在 Rust 侧 `src-tauri/src/commands/fs.rs:23-34` |
| 9 | 项目备份：导入/导出 JSON | ✅ 已实现 | `src/services/project-backup.ts`、首页 `src/pages/Home.tsx:120-146`、编辑器 `src/pages/Editor.tsx:383-409` |
| 10 | 多模型支持：**OpenAI / Claude / 通义千问 / 智谱 GLM** | ❌ **与描述不符** | 实际内置 provider 只有 `local` + `deepseek`：`src/types/llm.ts:78-95`（`PROVIDER_PRESETS` 仅两项）。Claude 适配器已在 `047abc0` 删除（`src/services/llm/providers/anthropic.ts` --diff-filter=D）；qwen/zhipu 被主动下线并在加载时清除其密钥，见 `src/services/storage.ts:171`「移除已下线的内置 provider（如 qwen/zhipu）」。README:82-87 的 provider 表格（含 4 组 BaseURL/模型名）整体失效 |
| 11 | 多语言：中英文即时切换并持久化 | ✅ 已实现 | `src/locales/{zh,en}.ts`、`src/hooks/use-page-t.ts`、`src/store/settings.ts:96`（`setLang`）。按 Lead 复核：zh/en 各 615 键完全对齐 |
| 12 | 深色模式：浅色/深色/跟随系统 | ✅ 已实现 | `src/hooks/use-theme.ts:5-19`（system → `prefers-color-scheme`，挂 `.dark`）、`src/store/settings.ts` 主题持久化 |

### A2. README 长段说明的核对

| README 声称 | 状态 | 证据 / 缺口 |
|---|---|---|
| 自动更新（Tauri updater，设置 → 通用 → 关于与更新） | ✅ 已实现 | `src/services/updater.ts:20-60`、`src/components/settings/SettingsDialog.tsx:286-410`（`AboutUpdateSection`）；端点实测 200，`latest.json` 可用（见 C-5 的版本漂移） |
| 仓库须保持公开（否则 updater 404） | ✅ 说明准确 | `src-tauri/tauri.conf.json:44-49` 的 endpoints 确为公开 URL、无凭据 |
| 「默认无需任何配置」，内置端侧小模型「首次生成时自动下载即可离线使用」 | ⚠️ 链路存在，但**首次体验不成立** | 链路：`src/store/model.ts:151-174`（`ensureReady`：refresh → download → load）、入口 `src/components/chat/chat-panel.tsx:392-400`、下载实现 `src-tauri/src/commands/model_manager.rs:237-359`（主备源切换、续传、sha256、磁盘预检）。实测两个源均可用（`modelscope resolve` 与 `hf-mirror` 的 Range GET 均返回 206 + 64 字节 `application/octet-stream`）。**但**失败/首次路径没有任何降级设计，详见 D-1/D-2 |
| 档位表（2B 1.45GB / 1B 0.64GB）、ModelScope 主源 + hf-mirror 备源、断点续传、sha256 | ✅ 与代码一致 | `src/services/model-manager.ts:26-47`（sizeBytes/sha256/urls/ctxSize）、`model_manager.rs:119-235`（Range 续传 + `Content-Range` 起点校验）、`:310-315`（sha256 校验后换源） |
| grammar 约束解码保证 JSON 100% 合法 | ✅ 已实现 | `src/services/llm/local-provider.ts:44-104`（schema→grammar，失败退回通用 JSON schema）、`src-tauri/src/commands/local_llm.rs:527-605`（多套 schema 转 grammar 测试） |
| 本地档软超时放宽到 5 分钟 | ✅ 一致 | `src/engine/svg/executor.ts:31`（`PAGE_TIME_LIMIT_LOCAL_MS = 300_000`），Rust 看门狗 360s `local_llm.rs:42-48` |
| 本地档非多模态，视觉自检自动跳过 | ✅ 一致 | `src/services/quality/visual-review.ts:60-66` 显式短路 |
| `PPT_LOCAL_THREADS` 调试旋钮 | ✅ 一致 | `src-tauri/src/commands/local_llm.rs:22-36` |
| 无头实跑 `scripts/local-e2e/` | ✅ 存在 | `scripts/local-e2e/{README.md,local-e2e.test.ts}` |
| 本土化分发可加自有 CDN endpoint | ✅ 说明准确 | 与 `tauri.conf.json:46-48` 一致 |
| 「发布状态（2026-11-10）：v0.1.1 已发布，26 个提交未进入发布」 | ⚠️ 审查期间已失真 | 基线 `53e3f98` 时点：v0.1.1 之后为 29 个未发布提交（`git log v0.1.1..53e3f98` = 29）。审查中仓库被提升到 0.1.2 并发 tag，`latest.json` 现已返回 `"version": "0.1.2"`，README 该段未同步 |

---

## B. Roadmap P0/P1 验收标准核对表

来源 `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md`（§0 已自述 §4–§13 均已落地或被取代）。逐条判定：

### §4 P0 Deck Patch AI 编辑协议（验收标准 line 298-308）

| 验收标准 | 判定 | 证据 |
|---|---|---|
| 能处理改标题/改布局/改 bullets/插入页/删除页/移动页 | ✅ 满足 | `src/services/deck-patch/types.ts:12-21`（8 种 op，含 split/merge）、`src/services/deck-patch/apply.ts:88-305` |
| AI 返回非法 JSON 时不修改 deck | ✅ 满足 | `src/services/deck-patch/schema.ts:90-127`（zod discriminatedUnion + response schema），`ai.ts` 内校验后再交给 apply |
| patch 引用不存在 slideId 时不修改 deck 并报错 | ✅ 满足 | `apply.ts:64-75`（`failSlideNotFound` 置 fatal）、`apply.ts:307-315`（存在 fatal 时返回**原 deck**，`applied` 置空） |
| 删除/替换/合并等高风险必须确认 | ✅ 满足 | `apply.ts:80-86`（destructive warning）+ `chat-panel.tsx:603-628`（`DESTRUCTIVE_OPS` 摘要 + 高风险提示）+ `:807-829`（应用/取消按钮） |
| 应用 patch 后 undo/redo 可回退 | ✅ 满足 | `chat-panel.tsx:178`（`replaceSlides`）→ `src/store/deck.ts:409-422`（记录 history） |
| 每种 op 有 apply 单测 + 「失败不修改原 deck」 | ✅ 满足 | `src/__tests__/deck-patch.apply.test.ts`、`src/__tests__/deck-patch-generation.test.ts`、`schema.test.ts` |
| 保留本地 intent-parser 作无 Key/AI 失败兜底 | ✅ 满足 | `chat-panel.tsx:576-585`（AI 失败 → `applyUserIntent`）、`src/services/intent-parser.ts:9-14` |

结论：**§4 全项满足（7/7）**。

### §5 P0 统一长任务系统（line 444-452）

| 验收标准 | 判定 | 证据 |
|---|---|---|
| 同一时间可追踪多个 job | ✅ 满足 | `src/store/job.ts:88-105`（`jobs[]` + `activeJobIds`），编辑器任务面板 `Editor.tsx:791-865` |
| AbortController 取消 AI / 导入 | ✅ 满足 | `job.ts:88-92`（每 job 一个 controller）、`job.ts:239-262`（`runJob` 透传 `job.signal`） |
| 失败错误保留在 job 中，不只 toast | ✅ 满足 | `job.ts:144-166`（`failJob` 写 `error` + `errorCategory`）、`Editor.tsx:851-860`（可复制错误） |
| ChatPanel / ImportDialog / Export / ImageGenerate 接入 jobStore | ✅ 满足 | `chat-panel.tsx:380`、`import-dialog.tsx:177`、`Editor.tsx:425`、`image-tab.tsx:46` |
| 长任务状态在组件卸载后不丢失 | ✅ 满足 | job 状态在 zustand 全局 store，不在组件 state |
| 取消后不再把异步结果写入 deck | ✅ 满足 | `job.ts:126-140`（终态保护：cancelled 不被 succeed/fail 覆盖）+ 各 loader 的 abort 检查（如 `Editor.tsx:329`） |
| 错误分类区分取消/网络/模型/解析/未知 | ✅ 满足 | `job.ts:29-79`（`classifyError` 五类正则） |
| **§5.5 UI：失败任务显示「重试」** | ⚠️ 部分满足 | 任务面板只有复制错误（`Editor.tsx:851-860`），**没有重试按钮**；重试只在 ChatPanel 的错误消息上（`chat-panel.tsx:832-840`，且只重放 `lastUserText`），导入/导出/配图失败无重试入口 |

结论：**§5 满足 7/8，缺口是「通用重试」。**

### §6 P0 预览/导出共享渲染 IR（line 591-598）

**明确结论：§6 不是「未完成」，而是已被 X1 架构取代（废弃），仅保留一条「无 SVG 页回退渲染」的残值用途。**

- Roadmap §0 自述（`docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:16`）：「⚠️ 已被 X1 取代……**不要再推进 Preview/Exporter 全面迁移到 RenderIR**」。
- 代码事实：
  - 渲染器 feature flag 已塌缩为单一模式，旧渲染器被移除：`src/engine/renderer-config.ts:1-23`（`RendererMode = "render-ir"`，注释明说旧渲染器已移除）。
  - 预览：有 svg 的页走 `SvgViewer`，仅无 svg 的页回退 `RenderSlideViewer` —— `src/engine/preview/index.tsx:196-215`。
  - 导出：有 svg 的页走 `translateSvgToSlide`，仅无 svg 的页回退 render-ir —— `src/engine/pptx-translator/index.ts:104-141`。
- 逐条判定：

| 验收标准（§6.6） | 判定 | 说明 |
|---|---|---|
| 同一 deck 在预览和导出使用同一份 RenderIR | ❌ 已废弃 | 现代码的「同一份真相」是 **slide.svg**，不是 RenderIR。预览与导出一致性由 SVG 保证 |
| 支持 cover/section/content/two-column/chart/image/closing/cols-2~6 | ❌ 已不适用 | 这些旧 layout 只对无 svg 的历史页生效；`buildRenderSlides` 仍在 `render-ir/build.ts` |
| RenderIR validate 能发现缺 layout/越界/图片 URL 缺失 | ⚠️ **形式满足、生产未接入** | `src/engine/render-ir/validate.ts:14-58` 实现了 `missing_image_url` / `node_out_of_bounds`（无 `missing_layout` 代码分支）；但 `validateRenderSlides` 在**生产代码中零调用点**，仅测试引用（`src/__tests__/render-ir.build.test.ts:147`）。这是真债务：回退渲染路径的坏页不会被任何校验拦住 |
| 至少一个 golden deck 测试验证节点数与关键 rect 稳定 | ⚠️ 部分 | 存在 golden 测试 `src/__tests__/golden-deck.test.ts`、`src/__tests__/export-fidelity.test.ts`，但针对的是旧 layout deck 与 SVG 预览/导出一致性，不是 RenderIR rect 稳定性 |
| RenderIR builder 是纯函数 | ✅ 满足 | `src/engine/render-ir/build.ts` 无 store/localStorage/DOM 依赖 |
| 允许 feature flag 临时切回旧渲染器 | ❌ 已废弃 | `renderer-config.ts` 只剩一种模式，flag 形同虚设（`setRendererMode` 无其他可选值） |

结论：**§6 判定「已被取代」，其中 1 条（validate 未接入）应作为债务单独跟踪，不要按 roadmap 原意继续迁移。**

### §7 P0 生成质量控制（line 704-711）

| 验收标准 | 判定 | 证据 |
|---|---|---|
| 检查空标题 | ❌ **未找到** | `deck-quality.ts` 全部 check 函数（line 72/93/114/144/162/182/214/271/307/333/349/384/474）中无 empty-title 规则；空标题只在 SVG 内容必现性间接兜底 |
| 检查重复标题 | ✅ | `deck-quality.ts:114`（`checkDuplicateTitles`） |
| 检查过多 bullets | ✅ | `deck-quality.ts:144`（`checkTooManyBullets`） |
| 检查图表无数据 | ✅ | `deck-quality.ts:162`（`checkEmptyChart`）、`:307`（`checkChartSampleData`） |
| 检查布局与内容不匹配 | ✅ | `deck-quality.ts:182`（`checkLayoutContentMismatch`） |
| 质量检查是纯函数、不依赖 LLM | ✅ | `checkDeckQuality` 纯函数（`deck-quality.ts:474-532`），视觉自检是**另一个**可选入口 |
| AI 生成完成后自动跑一次 | ✅ | `chat-panel.tsx:494`（流式路径）、`:525`（非流式路径） |
| 报告不阻塞继续编辑 | ✅ | 报告在 AI 面板内展示（`chat-panel.tsx:749-758`），不锁编辑器 |
| 基于 `GenerationOptions.pageCount` 检查页数偏差 | ✅ | `deck-quality.ts:349-372`（`deck.pagesMismatch`），调用点传 `genOptions.pageCount`（`chat-panel.tsx:494`） |
| 自动修复必须通过 Deck Patch 或 deck store action | ✅ 形式满足，但覆盖面极窄 | `chat-panel.tsx:313-318` 走 `replaceSlides`；`auto-fix.ts:15-22` 注释自承「仅 soft 且 autoFixable……目前已知只有 bullets_too_many」，hard 一律不修（`deck-quality.ts` 中 15 处 `autoFixable: false`） |

结论：**§7 满足 9/10，缺口是「空标题」规则缺失。**

### P1 四项（简表）

| 章节 | 判定 | 关键证据 / 缺口 |
|---|---|---|
| §8 文档导入增强 §8.6 | ✅ 基本满足 | 统一 `DocumentSource + sections + chunks`（`src/services/importer/pipeline.ts`）、长文档分策略不全量塞（`getDocumentStrategy`）、`sourceRefs` 回填（`pipeline.ts:333`、`src/types/deck.ts:98`）、取消不替换 deck（`import-dialog.tsx:211-216`）、解析警告可展示（`import.warnScannedPdf` 等）。弱项：扫描件 PDF 无文本时仍会走到生成，仅以 warning 提示 |
| §9 页面属性检查器 §9.5 | ✅ 满足 | 5 tab（`src/components/inspector/inspector-panel.tsx`）、notes 写入 speaker notes（`pptx-translator/index.ts:132`）、编辑进 undo/redo 并按 2s 窗口合并（`src/store/deck.ts:60-91`） |
| §10 Deck Schema 迁移 §10.5 | ✅ 满足 | 不裸 parse：`src/services/storage/deck-parse.ts:6-40`（migrate → repair → zod）；未知未来版本拒绝并提示升级（`deck-parse.ts:21-27`、`deck-migrations.ts:83-85`）；坏文件不崩溃（JSON 解析失败返回 error 对象） |
| §11 安全密钥存储 §11.4 | ✅ 满足 | `src/services/secret-store.ts`（keychain）、`storage.ts:78-` 的 `stripApiKeys`（落盘剥除 provider/pexels/tavily 密钥）、keychain 写失败上浮 `settings.secretWarning`（`src/store/settings.ts:22-33`） |

---

## C. 产品一致性缺口

### C1. 功能存在但文档没写（README 只字未提）

| 功能 | 证据 | 影响 |
|---|---|---|
| 质量报告 + 一键自动修复 + 视觉自检（栅格化→视觉模型评分→定向重画） | `src/components/quality-report.tsx`、`src/services/quality/{auto-fix,visual-review}.ts`、`chat-panel.tsx:221-343` | 这是产品最强卖点之一，却完全不上 README；新用户不知道存在 |
| 放映模式（F5）+ 转场 + 入场动画并注入 PPTX OOXML | `Editor.tsx:194-204,722-730,964-971`、`src/components/presentation-mode.tsx`、`src/engine/pptx/ooxml.ts`（`applyEffects`） | 文档零提及；用户不知道能直接放映 |
| 联网补料（Tavily 研究 → 生成上下文） | `src/services/research.ts`、`chat-panel.tsx:401-433`、`SettingsDialog.tsx`（research 区块） | 项级功能无说明 |
| 8 套场景模板（含角色顺序 + 质量规则 + 模板专属提示词） | `src/presets/index.ts:51-245`（quarterly-review / product-launch / market-analysis / training-material / business-plan / competitor-analysis / project-proposal / annual-plan） | Roadmap §12 说已落地，README 无 |
| 单页重画 / 批量同步过期页 | `src/components/slide-redraw.tsx`、`Editor.tsx:310-381` | 只在「近期优化」一行被含糊提到（README.zh-CN.md:119） |
| 画布格式 3:4 / 1:1 | `src/types/canvas.ts`、`getCanvasFormat` 全链路 | README 只提 16:9 观感 |
| 项目 JSON 导入的「迁移 + 修复」警告链 | `project-backup.ts` + `Home.tsx:98-106` | 有「修复了 N 处」提示，文档未写 |

### C2. 文档写了但只做了半截

| 文档承诺 | 半截在哪 |
|---|---|
| 「大纲编辑器：嵌套 bullet 编辑」 | 结构存在（`BulletNode.children`、预览会递归渲染 `src/engine/preview/bullet-list.tsx:52-55`），但**没有任何增删改 UI**（见 A 表 #3） |
| 「首次生成时自动下载模型即可离线使用」 | 下载/加载/离线推理链路齐全，但**首次失败无降级、无面板内进度**（见 D-1/D-2） |
| 「多模型支持 4 家」 | 只剩 local + deepseek（见 A 表 #10） |
| 「AI 建议可用性与真实交互闭环」 | 生成 → 摘要 → 应用 → 撤销闭环完整；但**建议过期时直接销毁按钮**（`chat-panel.tsx:156-167` → `dismissPatches`），用户必须重新描述需求，无「基于新版本重算」的路径 |
| 「自动修复」 | 只有 `bullets_too_many` 一条 soft 规则 + 少量结构补全（空图表改布局、补结尾页），hard 全不可修（`auto-fix.ts:15-22`）。用户看到红报告后仍要逐页手改 |
| README「发布状态（2026-11-10）」 | 审查期间已被 0.1.2 打 tag 并 push、`latest.json` 已变 0.1.2，README 未同步（基线被动过，见报告头） |

### C3. 未完成标记（TODO/FIXME/HACK/XXX）

全仓 `grep` 结果：**0 条真 TODO/FIXME/HACK**。命中的都是正常注释里的「临时文件」「后续 tspan」等词。因此债务不在标记，而在**「注释/文档声称存在、代码实际没有」的两处**：

1. `src/components/chat/chat-panel.tsx:391` 注释：「本地模型：确保已下载并加载（**进度与操作入口见输入框上方门控卡片**）」——该门控卡片组件不存在；对应文案 `model.gateTitle` / `model.gateDesc` / `model.gateSwitch` 在 `src/locales/zh.ts:87-90` 有定义但**全仓无引用**。这是「文案已写好、UI 没接」的硬证据。
2. `src/engine/render-ir/validate.ts:14` 的 `validateRenderSlides` 生产零调用（仅测试）。

---

## D. 主链路断点清单（新建项目 → 输入主题 → 生成 → 编辑 → 导出）

主链路代码路径：`Home.tsx:56-67` 建项 → `Editor.tsx:206-234` 载入 → `chat-panel.tsx:355-669` 生成 → `outline-editor/inspector` 编辑 → `Editor.tsx:411-483` 导出 → `exporter.ts` → `pptx-translator/index.ts`。

| # | 断点 | 级别 | 证据 | 用户实际感受 |
|---|---|---|---|---|
| **D-1** | **首次使用无 Key 的引导与产品定位自相矛盾**：README 说「默认无需任何配置」，但首页提示「先去设置页填写你的 API Key，才能使用 AI 生成功能」 | **P0** | `Home.tsx:290-292` → `home.apiKeyHint`（`src/locales/zh.ts:121`） vs README.zh-CN.md:80 | 全新用户被告知必须配 Key，与「开箱即用」直接冲突，很可能在第一步就流失；而默认 provider 其实是 `local`（`src/store/settings.ts:64`） |
| **D-2** | **端侧模型下载失败后没有可用的降级路径**：`ensureReady` 任一环节失败即整体抛错，不做 provider 降级，也不引导「改用外部模型」；失败提示固定为「请检查设置页的 API Key 是否正确配置」——对本地模型场景是误导 | **P0** | `src/store/model.ts:151-174`（无 fallback）；`chat-panel.tsx:472-485` 与 `:641-651` 的 `chat.errorWithApiKey`（`zh.ts:276`）；降级文案 `model.gateSwitch` 已写好但无引用（`zh.ts:90`） | 用户等 1.45GB 下载失败 → 只看到一句和 API Key 有关的错误 → 不知道该怎么办。唯一的补救是编辑器顶栏的 chip 重试（`Editor.tsx:1154-1184`），而该 chip 外层是 `hidden lg:block`（`Editor.tsx:559`）→ **窄窗口/默认小窗下连重试按钮都看不到** |
| **D-3** | **生成中途失败会留下半成品 deck，且无回滚引导**：流式路径先 `onPlanReady` 写入占位页，默认 `isolatePageFailures=false`，任一页失败整体抛错，占位页（无 svg）留在 deck 里 | **P1** | `chat-panel.tsx:449-468`（占位页上屏）；`src/engine/svg/pipeline.ts:31-36`（默认不开隔离）+ `:120-140`（无隔离时整份失败）；`chat-panel.tsx:472-485` 只加消息不回滚 | 用户看到一叠空白页 + 一条错误；需要自己按下撤销才回到生成前（history 里有记录，但没有提示） |
| **D-4** | **导出被 hard 质量门硬锁，且无强制导出/明细直达**：`disabled={… || hasHard}`，hard 项几乎全 `autoFixable:false`，自动修复明确「绝不触碰 hard」 | **P1** | `Editor.tsx:121-125,750-763`；`deck-quality.ts` 15 处 `autoFixable: false`；`auto-fix.ts:15-22` | 用户想「先导出看看」也不行；质量 chip 能跳 AI 面板（`Editor.tsx:776-787`），但没有「仍然导出（已知风险）」逃生门，也没有逐条跳到对应页的联动 |
| **D-5** | PDF 扫描件导入会产出空内容 deck | **P2** | `src/services/importer/pdf.ts:140-142,151-153`（仅 warning，不阻断） | 无文本层 PDF 导入后得到几乎是空白的 deck，靠 warning 自解释 |
| **D-6** | AI 编辑建议过期后按钮被销毁 | **P2** | `chat-panel.tsx:156-167`（stale && overwriting → 提示后 `dismissPatches`） | 用户在等 AI 时手改了一页，建议就作废，必须重述需求 |
| D-7（非断点，复核通过） | 导出在非 Tauri 环境回退浏览器下载；用户取消保存对话框不误报失败 | — | `Editor.tsx:434-451`、`:472-479` | 该分支处理是正确的 |

### D-x. 关于「内置端侧小模型首次生成自动下载」这条关键路径的结论

- **链路是真的**：首次生成前 `ensureReady` 会 refresh → 下载（主备源 + 续传 + sha256 + 磁盘预检）→ 加载 → 推理；两个下载源实测可用（Range GET 均 206）。README 的性能/许可/调试旋钮/无头实跑描述与代码一致。
- **但产品体验有 P0 级缺口**：下载失败或模型不可用时，**用户没有可用的降级路径**——没有「自动切到外部模型/提示去配置」的分支，没有面板内的下载进度与取消入口（门控卡片未实现），错误文案还把用户导向「API Key」，而窄窗口下连顶栏重试 chip 都被隐藏。这条路径满足「功能存在」，不满足「首次体验可走通」。

---

## E. 发现清单（编号 / 级别 / 建议 / 置信度）

| 编号 | 级别 | 发现 | 证据 | 影响 | 建议 | 置信度 |
|---|---|---|---|---|---|---|
| P-01 | **P0** | README 宣称支持 OpenAI / Claude / 通义千问 / 智谱 GLM，实际仅 local + deepseek | `src/types/llm.ts:78-95`；`storage.ts:171`；`047abc0` 删除 anthropic | 用户按 README 配置 Claude/Qwen/GLM 必然失败，信任崩塌 | 改 README 为「内置本地模型 + 任意 OpenAI 兼容服务（自定义 provider）」，或恢复 4 家预设 | 高 |
| P-02 | **P0** | 无 Key 首次使用引导与「开箱即用」定位冲突 | `Home.tsx:291`、`zh.ts:121` vs README:80 | 第一步流失 | 首页提示改为按 provider 分支：本地模型分支给「首次生成将下载 1.45GB，点此开始」 | 高 |
| P-03 | **P0** | 端侧模型下载失败无降级、无面板内进度、错误文案误导 | `store/model.ts:151-174`、`chat-panel.tsx:391,472-485`、`zh.ts:87-90`（未引用的 gate 文案）、`Editor.tsx:559,1154-1184` | 关键路径失败的恢复成本极高 | 实现已设计好的门控卡片（下载/取消/换档位/改用外部模型四个动作），失败时提供「重试 / 切云端 / 换极速档」三选一 | 高 |
| P-04 | P1 | 「嵌套 bullet 编辑」未实现 | `sortable-slide-item.tsx:157,166`；`inspector/slide-tab.tsx:164-180`；`bullet-list.tsx:52-55` | README 特性名不副实，用户无法调整层级 | 在检查器 bullets 区加可编辑 + 缩进层级控件 | 中高 |
| P-05 | P1 | 生成失败残留占位页，无回滚引导 | `chat-panel.tsx:449-468`；`pipeline.ts:31-36` | 半成品 deck 需用户手动撤销 | 失败时提供「回滚到生成前」按钮（history 已有快照） | 中高 |
| P-06 | P1 | 导出 hard 门无逃生门/无逐条跳转 | `Editor.tsx:121-125,750-763`；`auto-fix.ts:15-22` | 用户拿不到可用 pptx | 加「仍然导出」二次确认 + 报告条目点击跳转对应页 | 中高 |
| P-07 | P1 | 质量检查缺「空标题」规则（roadmap §7.6 明确要求） | `deck-quality.ts:474-532`（无 empty-title check） | 空标题页可能带病导出 | 补 `checkEmptyTitle`，空标题定为 soft+autoFixable 或 hard（视流程） | 高 |
| P-08 | P1 | Roadmap §6 的 RenderIR 验收标准应按「已废弃」处理，但 `validateRenderSlides` 生产未接入 | `renderer-config.ts:1-23`；`render-ir/validate.ts:14`；仅测试引用 | 文档误导后续开发；回退渲染坏页无人校验 | 文档标注 §6 为 Obsolete；把 validate 接入回退渲染路径或删除死代码 | 高 |
| P-09 | P2 | 强功能零文档：质量报告/自动修复/视觉自检/放映+转场/联网研究/8 套模板/3:4 与 1:1 画布 | 见 C1 表 | 卖点不可见 | README 增「质量控制」「放映与动画」「模板」三节 | 高 |
| P-10 | P2 | 任务面板无通用「重试」（roadmap §5.5 要求） | `Editor.tsx:851-860`（仅复制错误） | 导入/导出/配图失败只能重走流程 | job 记录发起参数，失败项提供重试 | 中高 |
| P-11 | P2 | 中文/英文 README 与 CHANGELOG、版本号漂移（审查期间被动过） | `package.json` 0.1.2、`latest.json` 0.1.2 vs README:56 | 发布说明不可信 | 下个版本发布时统一 README「发布状态」段 | 高（已注明基线被动过） |
| P-12 | P2 | PDF 扫描件导入产出空 deck 仅给 warning | `importer/pdf.ts:140-142,151-153` | 一次无效生成 | 无文本层时直接阻断并提示改用图片/OCR | 中 |

---

## F. 结论

1. **README 的 12 条特性里，9 条完全落地、2 条部分（大纲嵌套 bullet、端侧模型首次体验）、1 条与描述不符（多模型支持）**。12×12 设计系统数字属实。
2. **Roadmap §4 全满足；§5 缺通用重试；§6 已被 X1 取代（不是未完成），仅遗留 validate 未接入的债务；§7 缺「空标题」规则**；P1 四项基本满足。
3. **主链路是通的**，但「首次无 Key 启动」和「端侧模型不可用」这两条最影响第一印象的路径缺少降级设计，是本仓库最高优先级的产品问题（P-01/P-02/P-03）。
4. 未完成标记（TODO/FIXME）为零，真债务集中在「注释与文档声称存在、代码没接」的门控卡片与 RenderIR validate 两处。

**置信度自评**：README/Roadmap 对照表与主链路断点证据均为直接读码定位，置信度高（85–95%）；端侧模型「首次体验」的判定基于代码路径与文案引用关系（未实机跑通 1.45GB 下载），可行性判定置信度中高（80%），但源可用性已实测验证。
