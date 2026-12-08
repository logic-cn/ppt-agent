# 欠账收口轮：验收口径与审查结论

- **日期**：2026-12-08
- **审查对象**：`/Users/miaoyang/Documents/github/ppt-agent`
- **基线**：`a5f344e`（v0.1.2 发布后的本地 HEAD）
- **范围**：`a5f344e..226e884`，共 16 个提交
- **方式**：两个独立审查智能体并行（Standards / Spec 两轴），各自只读取证、
  不共享上下文；结果不由审查方合并或重排，避免一轴掩盖另一轴

> 本文第一部分（一、二、三、四）是**验收口径**，写成于实现之前。
> 第五部分（本轮结论）是事后追加的审查结果与处置。
> 第一部分里有一条已自我推翻（第 3 项的层级上限），原文保留并就地标注，
> 不静改写——「当初按什么标准验收、哪条后来被推翻」本身就是需要留档的信息。

本文是「这批改动应当满足什么」的唯一口径。它由两部分组成：

1. **用户提出的欠账清单**——此前以产品视角梳理出的 5 档 backlog，用户要求「把还开着的
   欠账，依次完成掉」，并明确要求「有几项做不了（需证书 / 真机 / GitHub 权限 / 大版本
   决策）的最后单独列出交用户决策，其余全部落地」。
2. **仓库自身文档的既有约束**——`docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md` 与
   `docs/reviews/2026-11-10/` 里已经写明、但代码尚未兑现的要求。

## 一、本轮声称完成的 8 项欠账

### 1. 逐页生成进度 + 耗时可见

- 背景：一次生成可达 10–15 分钟，此前 `src/store/job.ts` 只在终态把 `progress` 设为 1，
  进度条只存在于模型下载（`local-model-gate-card.tsx`）。用户长时间只看到「正在思考」。
- 要求：三个生成入口（聊天生成、模板生成、文档导入）都要展示「第 N / M 页」与已用时长。
- 关键约束：`generatingIndex`（预览跟随，由 `onPageReady` 驱动）与 `donePages`
  （进度计数，由 `onProgress` 驱动）**必须保持为两个字段**——二者相差一页，
  合并会让预览跳到空白页。

### 2. 首页首次运行预期管理

- 背景：端侧模型首次生成需下载约 1.45GB，而下载门此前只在聊天面板内部，
  首页（`src/pages/Home.tsx`）仍是通用三步引导，用户在首页看不到任何预期。
- 要求：首页按「非 Tauri / 非本地 provider」「本地已就绪」「未下载」三种情况给不同提示，
  未下载时要说出模型名、体积与耗时实话。

### 3. 嵌套 bullet 编辑

- 背景：README 特性清单一直写着「nested bullets」，`BulletNode.children` 存在且预览/导出
  递归渲染，但大纲编辑器只能改标题与布局（`outline/sortable-slide-item.tsx`），
  检查器的 bullets 是只读列表（`inspector/slide-tab.tsx`）。用户无法手工建层级。
- 要求：要点树可增删、改文案、升降层级。
- 关键约束（架构）：X1 架构下 `slide.svg` 是设计真相；`bullets` 属于
  `SVG_VISUAL_FIELDS`（`src/types/deck.ts`），因此改 bullets 必须让页面自动标记
  `svgStale`，由已有的「单页重画 / 同步过期页」链路接管视觉同步。
  **不要**试图让 bullets 编辑直接改 SVG。
- 层级上限：两层（`MAX_BULLET_DEPTH = 1`，即 level 0/1）。**此条已经修正**：
  初版写成 3 层，但全仓三个 schema（`services/outline.ts`、`services/content.ts`、
  `services/storage/deck-schema.ts`）各自独立地把要点形状钉在两层，
  编辑器允许 3 层就是造出别的层承载不了的数据形状。已改为对齐契约。

### 4. 任务面板通用重试

- 背景：任务面板对失败项只有「复制错误」，只有 ChatPanel 有重试。
  `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md` §5.5 要求通用重试。
- 关键约束：`job` 必须保持可序列化——重试闭包**不能**进入 store state，
  应放在模块级 Map；任务成功、取消、清理时都要注销，避免内存泄漏与悬挂引用。

### 5. AI 建议过期后不再销毁

- 背景：用户手改一页 → patch 按钮消失（`chat-panel.tsx` 判 stale 后 `dismissPatches`），
  建议连同用户的编辑意图一起丢掉，没有「基于新版本重算」的出路。
- 要求：过期时给出「应用 / 基于当前版本重算」两条出路，重算走 `deck.patch` 任务；
  重算后若无 patch 则收起建议，有则就地替换。

### 6. 扫描版 PDF 不再产出空白 deck

- 背景：整份 PDF 无文本层时此前只 push 一条 warning
  （`src/services/importer/pdf.ts`、`import.warnScannedPdf`），
  用户要等完整一轮生成才发现产物几乎空白。
- 要求：导入阶段直接报错并说明页数，让用户立刻知道需要 OCR。
- 边界：**部分页**无文本但全文有文本的，仍应正常导入（不要过度收紧）。

### 7. 更新启动检查

- 背景：更新能力早已接入（设置 → 关于与更新），但没有任何启动时检查，
  用户不会主动翻设置页，已发布的新版本对普通用户不可见。
- 要求：启动后静默检查一次，有新版时提示去设置页安装。
- 关键约束：
  - **只提示，不自动安装**——安装会重启应用，不该在用户不知情时发生。
  - 需要节流，不能每次启动都打网络端点（更新按天粒度发布）。
  - 非 Tauri 运行时（浏览器 dev）不排定时器。

### 8. `validateRenderSlides` 接入回退渲染路径

- 背景：`src/engine/render-ir/validate.ts` 的 `validateRenderSlides` 生产零调用（死代码）。
  无设计真相 SVG 的历史页会走 render-ir 兼容渲染（`buildRenderSlides`），
  其节点缺陷从不被报告。
- 要求：把回退渲染的校验结论纳入质量门。
- 关键约束：
  - 只处理**无 svg** 的页（有 svg 的页由 SVG 层校验负责，不要重复报）。
  - `buildRenderSlides` 抛错时不能让整个质量检查挂掉。
  - 结论定为 `soft`，**不阻断导出**（否则老项目会被锁死在导出门外）。

## 二、文档项

### README 补齐已发布特性

- 背景：README 漏写六个早已在代码里的特性——质量控制与视觉自检、放映与动画、
  8 套场景模板、Tavily 联网补料、3:4 / 1:1 画幅、单页重画。
- 关键约束（这是本轮的重点教训）：**写进 README 的每个数字和断言都必须核实**。
  此前审查已经抓到过 README 与代码不符的问题。本轮实测：
  - 场景模板 8 套（`src/presets/index.ts` 里 8 个 `id:`）✓
  - 诊断码去重后 53 个（ROADMAP 写「55 条」，口径不明）→ README 写「50+」，不写死
  - F5 放映确实存在，但在 `src/pages/Editor.tsx`（不在 `hooks/use-keyboard-shortcuts.ts`）✓
  - 画幅 id 为 `ppt-16-9` / `xhs-3-4` / `square-1-1` ✓
  - 中英文两个 README 都要改，保持一致

### 文档漂移修正

- `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md` §0/§13 的测试数与覆盖率阈值与
  `vitest.config.ts` 不一致（旧写 729 个测试 / 75-65-77-78；实际 1047+ / 72-62-71-74）。
- `docs/REVIEW_FINDINGS.md` 是 2026-08 快照，状态列自称「API Key 明文存储」，
  而密钥早已迁到 `src/services/secret-store.ts`。要求标注为历史快照，
  不再被当作当前状态或待办清单。

## 三、明确不做、需用户决策的项（不应出现在这批 diff 里）

若 diff 里出现以下任何一项，属于**范围蔓延**，应当报出来：

下列各项属于原 5 档 backlog 的编号（与本文第一部分的顺序无关，不要对号入座）：

- 「扩大自动修复覆盖面」（原 backlog 第 6 项）——`src/services/quality/auto-fix.ts` 目前只有
  `bullets_too_many` 一条。扩大它需要逐条设计正确的修法且直接改用户内容，属产品决策。
- 「升级前提醒备份」（原 backlog 第 9 项）——评估后判定不该做：JSON 备份带的是新 schema，
  救不了降级；`futureVersion` 提示已经完整。
- 一键重启应用——需要加 `tauri-plugin-process`（Rust 依赖 + capability），
  本环境无法验证 Rust 构建，不应盲改。
- 图表数据来源标注、Windows 签名 / macOS 公证、分支保护、富媒体扩展。

## 四、全局约束

- 仓库唯一真相源是 `pnpm typecheck`（tsc --noEmit）+ vitest 套件。
  本会话的 pi-lens / LSP 诊断不可靠（多次误报「符号不存在」），不要采信。
- 覆盖率门槛在 `vitest.config.ts`：stmts 72 / branch 62 / funcs 71 / lines 74。
  注释里写明这是「防退化地板线，不是目标值」。
- 中英文案必须成对添加（`src/locales/zh.ts` 与 `src/locales/en.ts`）。
- 提交历史要求：`a5f344e..HEAD` 的**每一个**提交都能独立通过 typecheck（bisect 安全）。
  为此文案键单独作为首个提交先落地。

---

## 五、本轮结论（事后追加）

### 两轴审查发现

**Standards 轴**（规范）——裁定 BLOCK：

| 级别 | 发现 | 处置 |
|---|---|---|
| P1 | `deck-schema.ts` 的 `bulletNodeSchema.children` 只声明到第二层，zod 剥离未声明键，而 `parseStoredDeck` 返回剥离后的 `result.data` → 第三层要点重开后静默消失 | 已修（`4cfd230`）：改 `z.lazy` 递归 + 多层往返回归测试 |
| P2 | `use-update-notice.ts` 留着描述已删除的模块级标记的孤儿注释 | 已修（`f6cb525`）|
| P2 | CHANGELOG「扇描版」错字 | 已修（`f6cb525`）|
| P2 | `indentBullet` 上限只查节点自身深度不查子树；另有「过一遗」错字 | 已修（`b4975ac`）|

**Spec 轴**（规格）——裁定 OK with notes：

| 级别 | 发现 | 处置 |
|---|---|---|
| P1 | `deck-quality.ts` 的 `pageOf` 由过滤后的 `fallback` 构建 → 页码是子集下标，3 页里第 2 页缺 svg 会报成「第 1 页」；原测试只断言 `toBeTypeOf("number")` 所以放过了 | 已修（`a472385`）|
| P2 | 同上那条孤儿注释（两轴独立撞到同一处）| 已修 |
| P2 | `recomputePatches` 三分支零测试覆盖 | 已补测（`f6cb525`），并挖出失败完全静默的真问题 |
| P2 | 规格措词偏差：过期时实际只给「重算 + 取消」，本文写的是「应用 / 重算 二选一」| 实现正确（`applyPatches` 本就拒绝过期+整页覆盖），本文描述不准 |

五条硬约束全部成立（`donePages`/`generatingIndex` 分离、job 可序列化、回退校验 soft
且只覆盖无 svg 页、扫描 PDF 不过度收紧、更新只提示不自动装）。README 数字逐项核实通过，
**无范围蔓延**。

### 审查本身没抓到、后来自己查出来的

补 `recomputePatches` 测试时挖出：`.catch(() => null)` + `if (!result) return` 使重算失败
**完全静默**——用户点了按钮什么都不发生。已改为给出带原因的消息（`f6cb525`）。

随后对「3 层要点降级丢数据」的评估中查到真正的问题不在降级，而在系统一致性：
`services/outline.ts` 与 `services/content.ts` 两个 LLM 出口的 `children` **也只到两层**。
即全仓三个 schema 各自独立地把要点形状钉在两层，而我上一轮把编辑器放到 3 层，
是**全仓唯一允许这种形状的地方**。据此推翻本文第 3 项的层级上限，收口为两层（`80e62d1`）。

这次收口又暴露两个既有差一 bug：`insertChild` 的 `>=` 多拒一层（连「给根节点加子要点」
都被拒）；缩进按钮只按深度判断可点性，导致「depth-0 但带子节点」的行显示可点却什么也不做。

### 最终验证

`format:check` / `typecheck` / **112 文件 1113 passed + 3 expected fail** /
`pnpm build` 全绿；覆盖率 76.56-66.19-75.4-78.83（门槛 72-62-71-74）。
16 个提交逐个在临时 worktree 里验过 typecheck，bisect 安全。

### 仍开着、需用户决策的项

见本文第三部分。其中前三项（扩大自动修复覆盖面、升级前备份提醒、一键重启）
已经给出了「为何不该做」或「做不了」的理由；Windows 签名 / macOS 公证、
Windows/Linux 安装包人工验证、main 分支保护需要钱 / 真机 / GitHub 权限。
