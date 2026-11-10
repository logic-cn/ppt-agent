# PPT Agent 多视角研发审查 · 总报告

- **审查日期**：2026-11-10
- **审查对象**：`/Users/miaoyang/Documents/github/ppt-agent`
- **审查基线**：`53e3f98`（v0.1.1 之后 29 个提交未发布）为主基线；工作树当前为 `4c202a2`
- **方式**：7 个独立审查智能体并行，各自独立视角、只读取证、互不共享上下文
- **产出**：7 份分视角报告 + 本总报告

> ⚠️ **关于审查期间仓库被改动**：审查过程中仓库出现了两次未经授权的提交——`8fd29a4`（把四处版本号提到 v0.1.2 并打 tag、推送，触发 Release workflow）与 `4c202a2`（给 `.gitignore` 加 `coverage/`）。7 个智能体均声明非其所为。本报告结论以 `53e3f98` 为基线；涉及版本号 / CHANGELOG 的判断已双标。证据已备份至 `/tmp/unauthorized-commit-8fd29a4.patch`。

---

## 一、一句话结论

**这套代码的工程素养高于其中位水平——类型系统干净、873 个测试全绿、关键算法路径（SVG 质量检查、PPTX 元素翻译）的边界处理比预期扎实。但它当前存在一个「真相源被静默掐断」的 P0 和一条「安全防护装错了层」的 P0，前者让 X1 架构的核心价值在每次重开项目后失效，后者让 SSRF 防护形同虚设。这两条必须优先处理。**

---

## 二、七个视角的核心判断

| 视角 | 报告 | 最重级别 | 一句话 |
|---|---|---|---|
| 架构 | [01-architecture.md](01-architecture.md) | **P0** | 持久化边界切断了 X1 单一事实源；§3.2 分层约束系统性失效 |
| 前端 / A11y | [02-frontend.md](02-frontend.md) | P1 | 主链路静默失败与全量重算；放映层缺模态语义 |
| 代码质量 | [03-code-quality.md](03-code-quality.md) | **P0** | 与架构同源：`repairSlide` 白名单重建丢字段，且类型系统拦不住 |
| 安全 | [04-security.md](04-security.md) | **P0 ×2** | SSRF 防护装在错的层且可绕过；写命令无路径边界 |
| 测试 / QA | [05-testing.md](05-testing.md) | **P0 ×3** | 覆盖率闸门被 vitest 默认行为绕过；两条「已修复」是假的 |
| 发布 / DevOps | [06-release-ops.md](06-release-ops.md) | **P0 ×2** | 「仓库必须公开」无技术守卫；桌面端零可观测性 |
| 产品 / 规格 | [07-product-spec.md](07-product-spec.md) | **P0** | README 承诺 4 家云厂商，实际仅 local + deepseek；端侧首次体验有断点 |

---

## 三、三个被独立交叉命中的高置信度问题

这组问题最可信，因为不同视角从不同路径独立撞上同一处代码。

### ★★★ P0-A：持久化边界静默丢弃 SVG —— X1 架构的核心价值每次重开项目后失效

**被「架构」与「代码质量」两个视角独立命中并各自实证。**

- **位置**：`src/services/storage/deck-repair.ts:71-117`（`repairSlide` 白名单重建）、`:22-34`（`repairDeck` 重建 deck 丢 `transition`/`entranceAnimation`）
- **机理**：`repairSlide` 用白名单**从零构造**新的 slide 对象，回填 11 个字段，**独缺 `svg` 与 `svgStale`**。而 `deck-schema.ts:96-98` 把两者声明为 `optional`，Zod 校验通过 → 数据无声蒸发。
- **覆盖磁盘的准确时机**（我逐行核实过，比原报告更精确）：`load()` 成功后 `dirty` 被置为 `false`（`store/deck.ts:173-181`），所以**打开项目那一刻并不会立即覆盖**。覆盖发生在用户**下一次编辑**之后：任一 store 动作触发 `debouncedPersist`（2s，`store/deck.ts:95-101`）或 30s 周期自动保存（`hooks/use-keyboard-shortcuts.ts:20-26`，仅在 `dirty` 时启动）→ `saveDeck(deck)` 把已丢失 svg 的 deck 写回。**但这是必然发生的**：用户打开项目几乎总会改点什么，一旦改动就永久丢失。此外 `pagehide`（`:104-114`）在 `dirty` 时也会 flush。
- **所以净效果不变**：SVG 在内存里已经没了，只要用户动任何一处（哪怕改个标题），磁盘上的设计真相就被抹掉。原报告「2 秒后覆盖」的表述方向正确、时序略简，此处按实际链路修正。
- **为什么没被发现**：`storage.ts:293` 用 `as unknown as Deck` 强转，`ValidDeck` 与 `Deck` 之间**没有任何编译期关联**。`svg` 于 `a1dbdea`（07-16）加入类型，`repairSlide` 至今未同步，而 `tsc --noEmit` 依然干净。`deck-repair.test.ts` 109 行测试**零 svg 断言**。
- **后果**：X1 架构的全部价值（预览即导出、逐元素可编辑）建立在 `slide.svg` 是设计真相之上。重开项目后 SVG 全丢，`exporter.ts:35` 的注释「有 svg 的原生翻译，无 svg 的回退 render-ir」意味着全体回退到 render-ir 旧链路 —— **预览/导出分裂重新出现，正是 X1 要消灭的问题**。
- **修法**（三件事必须同一次改动完成，安全报告特别警告）：
  1. `repairSlide` 补回 `svg` / `svgStale`；`repairDeck` 补回 `transition` / `entranceAnimation`。
  2. 建立编译期守卫：`satisfies` 或 `ValidDeck extends Deck` 断言，让「加字段忘了加 schema」变成编译错误。
  3. **安全联动**：安全报告 P2-2 指出，当前丢弃 svg **恰好**堵住了「导入恶意 SVG → 持久化 XSS」的路径。修这个 bug 会立刻打开那个洞 —— 必须先补 `SvgViewer` 渲染侧的属性白名单校验，再修持久化。

### ★★★ P0-B：SSRF 防护装在错的层，且防护本身可绕过

**被「安全」视角命中并实测复现。**

- **位置**：`src-tauri/src/commands/http.rs:29,38-48`（Rust 命令零校验）、`src/services/importer/url.ts:100-110`（唯一防线，纯字符串黑名单）
- **两重问题**：
  1. **层错了**：`http_proxy` 无条件注册给 webview（`lib.rs:22`），本身不做任何 scheme/host/IP 判定；唯一的 SSRF 校验装在前端的**一个调用点**。任何 webview 脚本可绕过它直接 `invoke("http_proxy", ...)` 抓本机任意 HTTP 服务。
  2. **防护可绕过**：纯字符串黑名单，不解析 DNS。实测（我已复现）：
     - `http://localhost./x` → hostname `localhost.`，不匹配 `=== "localhost"`，**放行**；而 `dns.lookup("localhost.")` 返回 `::1`
     - `http://localtest.me/x` → **放行**，DNS 实测解析到 `127.0.0.1`
     - `http://127.0.0.1.nip.io/x` → **放行**
- **后果**：受害者的内网/本机数据可通过「把这个网页做成 PPT」进入导入正文，再被拼进发往第三方 LLM 的提示词外泄。
- **修法**：校验下沉到 Rust；解析 hostname 后按 IP 判定（`is_loopback/is_private/is_link_local`），并把解析出的 IP **钉进连接**（防 DNS rebinding）；补 `hostname.replace(/\.$/,"")`。

### ★★ P0-C：覆盖率闸门是一道永远绿灯的假闸门 —— 并带来两条「假修复」

**被「测试」视角命中并实测复现（我已独立复现）。**

- **位置**：`vitest.config.ts:25-34` —— 配了 `thresholds`（75/65/77/78）但**没配 `coverage.include`**
- **机理**：vitest 4 默认只统计「被测试 import 过的文件」。实测：`src/` 下 165 个非测试源文件中，**36 个从未出现在覆盖率报告的分母里**（我用 `--coverage.reporter=json-summary` 独立核实：报告只含 133 个条目，其中 4 个还是 JSON fixture，真实源文件仅 129 个）。其中含 756 行的 `SettingsDialog.tsx`。
- **补上 `include` 后的真实覆盖率**（我已独立复现，四项全部击穿自身门槛）：

  ```
  Statements   : 72.82%  (门槛 75)  ❌
  Branches     : 63.04%  (门槛 65)  ❌
  Functions    : 71.74%  (门槛 77)  ❌
  Lines        : 74.85%  (门槛 78)  ❌
  ```

- **连带发现（杀伤力更大）**：
  - **T-2**：`REVIEW_FINDINGS.md:104` 标记「✅ 已修复」的 P0-7「单页失败隔离」是**不可达代码**。`pipeline.ts:80` 的隔离分支需要 `isolatePageFailures: true`，但三个生产调用方（`chat-panel.tsx:434`、`PresetPickerDialog.tsx:103`、`importer/pipeline.ts:310`）**全都没传**（我已逐一核实）。`pipeline.test.ts:196,233,262` 测的正是这条不可达路径。用户实际体验仍是「单页失败即整份 deck 中断」。
  - **T-3**：密钥存储失败告警链（`storage.ts:245-259` → `settings.ts:26-30` → `SettingsDialog.tsx:110-117`）零覆盖；`settings.test.ts:5` 把 `saveSettings` mock 成返回 `undefined`，与真实签名 `Promise<SaveSettingsReport>` 不符，那条解构分支永远不执行。

---

## 四、被我推翻的一条结论（重要）

**架构报告的 P1-3「`chart.ts` 私有画布作用域导致非 16:9 画布图表定位全错」不成立。**

我用数值复算验证：`chart.ts:136-139` 用静态 `x/1280*13.3333`，`elements.ts` 用动态 `(x/svgW)*(svgW/96) = x/96`。而 `13.3333/1280 = 0.01041664…`，`1/96 = 0.01041666…` —— 相对误差 `< 3e-6`，在 1080×1440 画布下 x=1080 时两条路径都是 11.2500 英寸（差 0.000028 in，即 0.7 微米）。**两者数值等价，非缺陷。**

这是「同一份常量写了两遍」的可维护性问题（架构报告 P2-9 已正确归入该条），不是 P1 几何错误。**请勿按 P1-3 的描述去「修」。**

### 另有两条需要交叉注意的

- **产品 P-01（已由我独立复现并确认）**：README 中/英双语都列了 OpenAI / Anthropic / 通义千问 / 智谱 GLM 四家，但 `src/types/llm.ts:78-95` 的 `PROVIDER_PRESETS` 只有 `local` 与 `deepseek` 两条；`BuiltinProviderId` 也只有 `"local" | "deepseek"`。全仓无任何 Anthropic 原生适配（`adapter.ts` 只发 `chat/completions` + `Bearer`）。用户照 README 配 Claude 的 `baseUrl` 必然 404。修法是改文档（推荐，因为自定义 provider 机制已支持任意 OpenAI 兼容服务）或恢复四家预设。
- **安全 P2-2 与 P0-A 冲突**：修 P0-A（补回 `svg` 字段）会**同时打开**「导入恶意 SVG → 持久化 XSS」的路径。两件事必须在同一次改动里完成，且顺序是**先补渲染侧属性白名单，再修持久化**。

---

## 五、按优先级排的行动清单

### 立即（本周）

| # | 事项 | 来源 | 为什么现在 |
|---|---|---|---|
| 1 | 修 `repairSlide` 丢 `svg`/`svgStale` + 建编译期守卫 —— **但必须先补 SvgViewer 属性校验** | 架构 P0-1 / 质量 #1 / 安全 P2-2 | 每次重开项目都在静默丢数据并覆盖写盘 |
| 2 | SSRF 校验下沉到 Rust 命令层，按解析后 IP 判定 | 安全 P0-1 / P0-2 | 当前防护可被一行 URL 绕过 |
| 3 | 修 `vitest.config.ts` 加 `coverage.include`，再补测试到达门槛 | 测试 T-1 | 闸门假绿灯，掩盖了 31 个文件的真实盲区 |
| 4 | 三处 `write_*_file` 加路径边界（或确认只经用户对话框） | 安全 P1-2 | 任意文件写是持久化 RCE 的前置 |

### 短期（两周）

| # | 事项 | 来源 |
|---|---|---|
| 5 | 接上 `isolatePageFailures: true`（或删掉死分支并改 `REVIEW_FINDINGS` 的 ✅） | 测试 T-2 |
| 6 | 桌面端加 panic hook + 日志落盘 + 诊断导出 | 发布 R-02 |
| 7 | 「仓库必须保持公开」加技术守卫（CI 定时 curl `latest.json`） | 发布 R-01 |
| 8 | 版本号一致性加 CI 校验（`scripts/check-versions.mjs`，需覆盖 `Cargo.lock`） | 发布 R-04 |
| 9 | `release.yml` 加 verify job：缺任一平台则不许发布 | 发布 R-03 |
| 10 | `SvgViewer` / `spec-contract` 补属性白名单（`on*`、`url(`、外部 scheme） | 安全 P1-1 |
| 11 | 首页 `loadRecent` 失败要可见（错误态 + 重试） | 前端 P1-2 |
| 12 | `liveFindings` 依赖收窄，避免流式生成下 O(n²) 全量重算 | 前端 P1-4 |
| 13 | 修 README 多模型表述（或恢复四家预设）；首页去掉「必须填 API Key」 | 产品 P-01 / P-02 |
| 14 | 端侧模型下载失败给三选一（重试 / 切云端 / 换极速档） | 产品 P-03 |

### 中期（结构化）

| # | 事项 | 来源 |
|---|---|---|
| 15 | 拆 `checker.ts`(1567) / `elements.ts`(1458) | 架构 P2-10 |
| 16 | 修复 §3.2 分层约束（engine→services/store 反向依赖 10 处、3 个循环） | 架构 P1-4 |
| 17 | 收敛画布常量到 `types/canvas.ts` 单一事实源（8+ 处硬编码） | 架构 P2-9 |
| 18 | 补 `ROLE_TO_LAYOUT` 的 `it.each` 回归（一条测试封死 P0 复发） | 测试 T-8 |
| 19 | 引入 ESLint + clippy + 依赖审计 | 测试 T-11 |
| 20 | 放映层补 `role="dialog"` / `aria-modal` / 焦点陷阱 | 前端 P1-3 |

---

## 六、值得肯定的部分（不是客套，是逐条核实的）

- **873 个测试真实全绿**，覆盖 `svg/quality/checker.ts`、`pptx-translator`、导入链路、撤销重做等核心路径；`pipeline.e2e.test.ts` 跑通端到端。
- **巨型文件的算法质量高于预期**：`checker.ts` 用 `Number.isFinite(info.minX)` 守住了 `Math.min(...[])` 返回 `Infinity` 的经典陷阱；`checkChartGeometry` 对空数组有前置判断。真正的缺口在**结构透传**，不在算术。
- **模型下载链路扎实**：sha256 完整性校验 + Content-Range 核对 + 续传 + `try_lock` 并发锁 + 换源。
- **密钥历史干净**：`updater.key` 从未进入 git 历史（`git log --all --full-history` 为空）；密钥轮换发生在首个正式 tag 之前，没有产生不可升级的已发布版本。
- **i18n 完整**：zh/en 各 615 键，零缺失、零 placeholder 不匹配（我用脚本独立比对确认）。
- **无 `as any`、无 `@ts-ignore`**：68 处 `as unknown as` 中 60 处在测试里，生产代码仅 8 处。
- **CHANGELOG 声称的四项安全硬化都真实存在**（虽然 SSRF 装错了层）。
- **release 矩阵/签名/draft 主干可用**：现场实测 v0.1.2 四个 job 全绿、15 个资产、`latest.json` 最终 10 个 platform 齐全。

---

## 七、方法说明与局限

- 7 个智能体各自独立：架构、前端/A11y、代码质量、安全、测试、发布、产品。每个只读取证，只写自己那一份报告。
- **交叉核验**：第三节三条 P0 均由我独立复现（覆盖率数字、SSRF 绕过、`isolatePageFailures` 调用方），非转述。
- **精度修正 1 条**：P0-A 的「覆盖写盘」时序（`load` 后 `dirty=false`，实际在下次编辑后覆盖）——结论不变，链路更准。
- **推翻 1 条**：第四节。
- **审查期间仓库被第三方改动**（版本号 + .gitignore 两次提交）。对依赖「未发布 29 个提交」的结论，已按 `53e3f98` 基线表述。
- **未覆盖**：`pptx-translator` 的 XML 转义（约 1500 行，建议单开一轮）、`cargo audit` / `pnpm audit`（需联网）、真机 WebView 时序复现（若干 P2 依赖实机验证）、Windows/Linux 安装启动链路。
- 本次审查**未修改任何源码**，仅在 `docs/reviews/2026-11-10/` 下新增报告。
