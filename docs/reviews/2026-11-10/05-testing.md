# 05 测试与质量保证审查（QA 视角）

- 审查对象：`/Users/miaoyang/Documents/github/ppt-agent`（Tauri 2 + React 18 + TS，测试栈 vitest 4 + @testing-library/react + @vitest/coverage-v8 + jsdom）
- 审查基线：commit `4c202a2`（工作区无未提交改动，`git status --porcelain` 为空）
- 复现命令：`pnpm test`（全量，含 coverage）
- 审查者：qa-engineer（只读审查，未修改任何 src/、src-tauri/、.github/ 文件）

## 0. 实测基线（先纠正三处事实偏差）

任务书给出的基线有三处与实测不符，后续判断全部以实测为准：

| 项目 | 任务书基线 | 实测 | 证据 |
|---|---|---|---|
| 测试规模 | 104 文件 / 265+ 用例 | **104 文件 / 873 用例全绿** | `pnpm test` 输出：`Test Files 104 passed (104)`、`Tests 873 passed (873)` |
| 覆盖率阈值门禁 | 「coverage 跑但不卡，无门槛」 | **有门槛，且真的会卡**（75/65/77/78） | `vitest.config.ts:28-33` |
| CI job 数 | 5 个 job | **2 个 job**（`check` + `rust`），「五步」是 check 内的 5 个 step | `.github/workflows/ci.yml:12,45` |

覆盖率实测（`pnpm test`，默认配置）：

```
Statements   : 76.24% ( 5822/7636 )
Branches     : 66.20% ( 3513/5306 )
Functions    : 78.13% ( 1140/1459 )
Lines        : 78.39% ( 5324/6791 )
```

**关键发现（本次最重要的方法学问题）**：这个 76.24% 是**虚高**的。`vitest.config.ts:25-34` 的 `coverage` 块没有配置 `include`，vitest 4 的默认行为是「只统计被测试触及到的文件」（`node_modules/vitest/dist/chunks/cac.DdICfEr1.js:725`：「By default only files covered by tests are included」）。实测：`src/` 下 165 个非测试文件，其中 **36 个从未被任何测试 import，因此完全没有出现在覆盖率报告的分子分母里**——它们既不算 0%，也不算未覆盖，等于不存在。

用 `--coverage.include='src/**/*.{ts,tsx}'` 把全部源文件纳入统计后，真实覆盖率是：

```
Statements   : 72.82% ( 5822/7994 )   ← 比报告值低 3.42pp
Branches     : 63.04% ( 3513/5572 )   ← 低 3.16pp
Functions    : 71.74% ( 1140/1589 )   ← 低 6.39pp
Lines        : 74.85% ( 5324/7112 )   ← 低 3.54pp
ERROR: Coverage for lines (74.85%) does not meet global threshold (78%)
ERROR: Coverage for functions (71.74%) does not meet global threshold (77%)
ERROR: Coverage for statements (72.82%) does not meet global threshold (75%)
ERROR: Coverage for branches (63.04%) does not meet global threshold (65%)
```

**即：只要配置一补上 `include`，CI 立刻四项全红。** 门槛存在、但从一开始就被默认行为绕过了，是一道「永远绿灯的闸门」。

## (a) 覆盖率盲区表格

覆盖率数字取自 `--coverage.include='src/**/*.{ts,tsx}'` 生成的 `coverage-final.json`（已按文件精确计算）。「风险」列按**是否落在数据丢失 / 安全 / 静默降级路径**判定。

| 模块 | Stmts | Branch | 风险定性 | 是否必修 |
|---|---|---|---|---|
| `services/http-client.ts` | 9.1% | 16.0% | **P0 级盲区**：Tauri 环境唯一的 HTTP 出口（Rust proxy 的封装、AbortSignal→DOMException 转换、`followRedirects` 透传）**一行都没测**。SSRF 逐跳校验全靠它 | 必修 |
| `services/updater.ts` | 17.2% | 8.3% | 自动更新安装路径（`installUpdate` 的下载进度、失败回滚）零覆盖；只有「非 Tauri 返回 unsupported」一案 | 应修 |
| `store/custom-palettes.ts` | 26.3% | 0.0% | 用户自定义配色增删改查全链路零覆盖，且 `saveCustomPalette/deletCustomPalette` 写入 `palettes/` 无任何测试 | 必修 |
| `engine/pptx/exporter.ts` | 28.6% | 25.0% | **导出落盘路径**（`exportDeck` → `write_binary_file` IPC、导出中途取消）几乎零覆盖。唯一被广泛使用的 `exportDeckToBlob` 也只在「不抛错」层级被测 | 必修 |
| `services/llm/adapter.ts` | 30.1% | 27.2% | **真实传输层只测了 `chat` 的浏览器分支**；`chatStream`（Tauri 与浏览器两条分支、SSE 解析、120s 超时、4 次重试）整个函数零覆盖 | 必修 |
| `services/importer/url.ts` | 32.5% | 45.0% | `assertPublicHttpUrl` 测得很扎实（见 P0 守护表），但**承载逐跳重定向校验的 `importUrl`（第 118-248 行）零覆盖** | 必修 |
| `store/model.ts` | 49.4% | 42.6% | 只测了 `bootstrap` 的 5 个门控分支；`download` / `cancelDownload` / `load` / `unload` / `remove` / `ensureReady` / `setTier` 全部未测——模型下载-加载是端侧唯一的模型管理面 | 必修 |
| `services/secret-store.ts` | 52.4% | 70.0% | **P0-3 的安全核心**。只测了 Web 降级分支；`TauriSecretStore`（26-51 行，keychain 三方法）**完全未测** | 必修 |
| `store/settings.ts` | 52.9% | **21.4%** | branch 覆盖率是全局最低之一。`secretWarning` 上报路径（18-35 行 `flushSave` 的 keychainError 分支）、`beforeunload` 兜底落盘、`debouncedSave` 时序全部未测 | 必修 |
| `engine/pptx/render-slide.ts` | 54.4% | 42.2% | 无 svg 页的 RenderIR 回退渲染（导出兜底不丢页）覆盖率低 | 应修 |
| `store/deck.ts` | 66.9% | 53.1% | undo/redo/50 条截断**已测**（任务书此处假设不成立）；漏的是 `debouncedPersist` 2s 落盘、`pagehide` 兜底、`regenerateSlide` 的素材拼装分支 | 应修 |
| `store/quality.ts` | 66.7% | **0.0%** | 4 个 action 中 2 个未测，branch 归零；纯状态容器，风险低 | 可延后 |
| `services/storage/deck-repair.ts` | 75.0% | 68.9% | P0-1 的主战场。语义化布局保留**已测**（3 例），但 `ensureString` 数字转换、`source` 透传、warnings 文案等未测 | 应修 |

**36 个「从未被 import」的源文件**（真实 0% 覆盖，但不在报告里）中，最危险的是：

| 文件 | 行数 | 风险 |
|---|---|---|
| `components/settings/SettingsDialog.tsx` | 756 | **P0-3 的唯一用户可见面**（`secretWarning` 提示，第 110-117 行）**零覆盖**；密钥写失败用户能否看见，没有任何测试守护 |
| `components/settings/LocalModelSection.tsx` | 210 | 模型下载/删除/切换的唯一 UI |
| `components/design/DesignPanel.tsx` + `ModePicker` + `StylePicker` | 246 | 设计三要素变更入口 |
| `components/error-boundary.tsx` | 56 | 崩溃兜底 |
| `services/importer/docx.ts` + `markdown.ts` | 102 | 文档导入的两条主路径 |
| `engine/preview/mock-deck.ts` | 116 | 演示数据 |

`pages/home.test.tsx:25-26` 与 `pages/editor.test.tsx` 都直接 mock 掉了 `SettingsDialog`，`App.tsx` 整个不在测试内——所以「设置对话框里的密钥告警」这条链路上，**从产生到显示没有任何一环被测到**。

## (b) 发现清单

### T-1【P0】覆盖率闸门被 vitest 默认行为绕过，真实覆盖率 4 项全部低于门槛

- 证据：`vitest.config.ts:25-34` 只配了 `thresholds`，未配 `include`；`node_modules/vitest/dist/chunks/cac.DdICfEr1.js:725` 说明默认「only files covered by tests are included」。实测补 `include` 后 `ERROR: ... does not meet global threshold` × 4。
- 影响：CI 的 `pnpm test`（`.github/workflows/ci.yml:41`）永远绿。新增 500 行零测试的死代码不会触发任何告警；当前 36 个未 import 文件就是被静默放过的存量证据。
- 建议：`coverage.include: ["src/**/*.{ts,tsx}"]`，`exclude` 只留 `src/**/*.test.*`、`src/test/**`、`**/*.d.ts`。补上后先按实测值（72.82/63.04/71.74/74.85）下调门槛，再逐步抬，否则 PR 立刻全红。
- 置信度：**高**（有可复现的实测报错输出）

### T-2【P0】P0-7「单页失败隔离」是死代码路径，生产环境从未启用，测试守护的是不可达分支

- 证据：`src/engine/svg/pipeline.ts:34-35` 注释写明 `isolatePageFailures` 默认 `false`；三处生产调用方 `components/chat/chat-panel.tsx:434`、`components/preset/PresetPickerDialog.tsx:103`、`services/importer/pipeline.ts:310` **全都没有传这个 flag**（`grep -A15 "await buildDeckSvgs("` 无命中）。即 `pipeline.ts:80` 的隔离分支在真实产品中不可达。
- 测试侧：`engine/svg/pipeline.test.ts:196,233,262` 三个用例把 `isolatePageFailures: true` 写死，测的正是这条不可达路径。
- 影响：`docs/REVIEW_FINDINGS.md:104` 标记 P0-7「✅ 已修复」，但**用户实际体验仍是「单页失败即整份 deck 中断」**。这是「已修复」清单里最严重的一条名不副实：它有测试、测试是绿的、但功能没上线。
- 建议：确认产品意图后二选一——(a) 生成入口统一传 `isolatePageFailures: true` 并接 `onPageError` 到 UI 提示；(b) 若有意保持 fail-fast，则把 REVIEW_FINDINGS 的 P0-7 状态改回未修复，并删除/标注这三个测试以免误导。
- 置信度：**高**（调用方全部核实）

### T-3【P0】P0-3 密钥安全只测了「不落盘」，没测「失败要告警」，设置页告警因此零覆盖

- 证据：`services/storage.ts:240-281` 的 `saveSettings` 在 keychain 写失败时返回 `{ keychainError }`；`store/settings.ts:26-30` 消费它并 `setState({ secretWarning })`；`components/settings/SettingsDialog.tsx:110-117` 渲染这个告警。
- 测试侧：`grep -rn "keychainError\|secretWarning" src --include=*.test.*` **零命中**。`services/storage.test.ts` 只覆盖成功路径（落盘不含 apiKey、读回合并、清空删残留、旧版明文迁移），`store/settings.test.ts:3-6` 还把整个 `@/services/storage` mock 成 `saveSettings: vi.fn().mockResolvedValue(undefined)`——**返回类型被 mock 成了不符真实签名的 `undefined`**，`report.keychainError` 的解构分支永远不执行。
- 影响：`REVIEW_FINDINGS.md:63` 的 P0-3 修复（写入 keychain 失败时密钥会静默消失，用户重启后 API Key 不见）恰好落在这个未测分支上。当前没有任何测试能防止「告警逻辑被重构掉」。
- 建议：新增 3 例——(1) SecretStore.set 抛错 → `saveSettings` 返回非 null `keychainError`；(2) 同上场景下 settings store 的 `secretWarning` 被置位；(3) `SettingsDialog` 在 `secretWarning` 非空时渲染告警文案。同时修正 `store/settings.test.ts:5` 的 mock 返回值为 `{ keychainError: null }`。
- 置信度：**高**

### T-4【P1】`store/settings.ts` branch 覆盖率 21.42%，是全局最危险的低分支模块

- 证据：`store/settings.ts` 共 232 行，覆盖率 stmts 52.87% / branch **21.42%** / funcs 50%（`coverage-final.json` 精确计算）。仅 `store/settings.test.ts`（62 行）测了 `setLang`/`setTheme`/`addCustomProvider`/`removeCustomProvider` 四个 action。
- 未测的关键分支：
  - `settings.ts:18-35` `flushSave` 的 keychainError 分支（见 T-3）；
  - `settings.ts:37-44` `debouncedSave` 的 300ms 去抖与 `clearTimeout` —— 与 `store/deck.ts:95-100` 的 2s 去抖同款，都属于「数据是否落盘」的时序；
  - `settings.ts:47-54` `beforeunload` 兜底落盘——**页面关闭前最后一次保存**，无测试；
  - `settings.ts:114-122` `load` 中 `mergeBuiltinPresets` + `activeProvider` 失效回退（`settings.providers[active]` 不存在时回退 `"local"`）。
- 影响：`settings.ts` 决定了 API Key、当前模型、语言、主题的持久化。branch 21% 意味着「旧配置兼容 / provider 下线 / 关闭页面保存」这些最容易出数据问题的分支基本靠运气。
- 建议：优先补 `load` 的兼容分支（用真实 `loadSettings` 而非 mock）与 `beforeunload`（用 `vi.stubGlobal` 捕获 addEventListener 后手动触发）。
- 置信度：高

### T-5【P1】SSRF 防护的「逐跳重定向校验」主体函数零覆盖

- 证据：`services/importer/url.ts:93-112` 的 `assertPublicHttpUrl` 测得很扎实——`url.test.ts` 用 `it.each` 列了 22 个拒绝样本（`localhost`、`0x7f000001`、`2130706433`、`0177.0.0.1`、`[::ffff:127.0.0.1]`、`169.254.169.254`、CGNAT、ULA 等）和 5 个放行样本，覆盖十六进制/八进制/无点十进制/IPv4-mapped 等编码绕过。
- 但：`grep -rn "importUrl" src --include=*.test.ts` **零命中**。真正把逐跳校验串起来的 `importUrl`（`url.ts:114-248`，含 `MAX_REDIRECT_HOPS=5` 循环、`new URL(location, currentUrl)` 相对路径解析、超 5 跳行为、反爬中转页识别）**完全没有测试**。`services/http-client.ts`（9.1%，负责 Tauri 分支 `followRedirects` 透传与非 Tauri 分支）也**没有测试文件**，而 `isTauriEnv()` 直接决定走哪条校验链。
- 影响：一个公网 URL 302 到 `http://127.0.0.1:8080/admin` 的绕过，只能靠 `assertPublicHttpUrl` 单点拦截 + 人工审查。若有人重构 `importUrl` 的循环（例如改成 `redirect: "follow"`），测试不会变红。
- 建议：补 `importUrl` 的 3 例——(1) 首跳公网 → 302 到内网 → 抛 `warnPrivateAddress`；(2) 302 到相对 Location `"/next"` 正确解析后再校验；(3) 超过 5 跳停止。Tauri/Web 两条分支用 `vi.stubGlobal("window", { __TAURI_INTERNALS__: {} })` 切换。另建议为 `http-client.ts` 单独建 `http-client.test.ts`。
- 置信度：高

### T-6【P1】Rust 侧 18 个 `#[test]` 全部集中在 4 个非安全关键文件，`http.rs` 0 个、`llm_headless.rs` 0 个

- 证据（逐文件实测）：

  | 文件 | 行数 | `#[test]` | 内容 |
  |---|---|---|---|
  | `commands/local_llm.rs` | 694 | 10 | grammar 转换、JSON 顶层闭合、think 剥离（其中 2 个 `#[ignore]`：`local_llm.rs:607`、`:650`，需真实模型） |
  | `commands/secret.rs` | 90 | 4 | keychain 读写删 roundtrip（用 `keyring::mock`） |
  | `commands/fs.rs` | 135 | 2 | `normalize_path` 与 `starts_with` 前缀检查（路径穿越） |
  | `commands/model_manager.rs` | 460 | 2 | `sanitize_rejects_traversal_and_separators`、`encode_hex` |
  | **`commands/http.rs`** | **137** | **0** | 20MB 响应体封顶（Content-Length 预拒绝 + 流式累计中止）、重定向关闭回传 Location、默认 UA/Accept 头合并、请求头覆盖 |
  | **`bin/llm_headless.rs`** | **135** | **0** | 端侧模型 headless 实跑入口 |
  | `lib.rs` / `main.rs` / `commands/mod.rs` | 55 | 0 | 命令注册 |

- 真正有效的 18 个里还要扣掉 2 个 `#[ignore]`，CI 的 `cargo test`（`.github/workflows/ci.yml:86`）实际只跑 16 个。
- 影响：`http.rs` 是唯一有安全语义的 Rust 命令（响应体上限防 OOM、逐跳重定向的 Rust 侧配合），**0 测试**。`fs.rs` 的路径穿越测试是词法级 `starts_with`，而 `write_text_file`/`write_binary_file`（`fs.rs:46-71`）明确**不做目录约束**（注释称路径来自用户保存对话框）——这条「不约束」的边界没有任何测试说明它安全。
- 建议：为 `http.rs` 补被测函数的纯逻辑抽取（如把「Content-Length 超限判定」抽成 `fn too_large(len) -> bool` 并单测），至少覆盖 20MB 边界与超限中止；`fs.rs` 补一条「write 到 app_data 外部的路径确实被允许」的显式断言，把安全边界写进测试而不是注释（对应 `fs.rs:46,59` 两个 `write_*` 入口）。
- 置信度：高

### T-7【P1】`chatStream` 与 `importUrl`/`http-client` 构成「零覆盖的 I/O 层三角」

- 证据：`services/llm/adapter.ts` 的 `chatStream`（`adapter.ts:133-302`，约 170 行）覆盖率贡献为 0——`adapter.test.ts`（163 行）的 6 个用例全部打 `chat`，`grep -n chatStream src/services/llm/adapter.test.ts` 零命中。`local-provider.test.ts:171,216` 测的是**本地模型 provider** 的 `chatStream`，与 `OpenAICompatProvider` 无关。
- 与 T-5 合看：`http-client.ts`(9.1%) → `adapter.chatStream`(0) → `importer/url.importUrl`(0) 三者是同一类「跨环境 I/O 分支（Tauri/浏览器）」，恰好整段没测。而 `adapter.ts` 里 Tauri 分支的注释写得很清楚「Tauri 环境：走 Rust proxy，不支持流式，退化为非流式」——**桌面端真实使用的正是这条未测分支**。
- 建议：`chatStream` 按分支补 4 例（Tauri 非流式退化、浏览器 SSE 正常增量、`[DONE]` 提前返回、4xx 不重试），用 mock `httpRequest` 与 mock `fetch` 各一套。
- 置信度：高

### T-8【P1】回归测试与「已修 P0」的对应关系存在系统性缺口（详见 (c) 表）

- 证据：见 (c) 逐条表。7 个 P0 中 **4 条有真守护**（P0-1 部分、P0-4、P0-5、P0-6）、**1 条守护的是不可达路径**（P0-7，见 T-2）、**2 条无回归守护**（P0-2 的映射表本体、P0-3 的告警分支）。
- 特别说明 P0-1：`types/layouts.ts` 是单一事实源，`deck-repair.ts:3,62-64`、`deck-schema.ts:3,81`、`deck-patch/schema.ts:2,45`、`outline.ts:12,103` 都正确 import 了它，`deck-repair.test.ts` 有 3 个语义化布局保留用例。**但没有任何测试遍历 `SLIDE_LAYOUTS` 去断言「每个布局都能通过 schema 且都能被 repair 原样保留」**（`grep -rn "SLIDE_LAYOUTS" src --include=*.test.ts` 零命中）。将来新增第 16 个布局、漏改某处消费方时，测试仍全绿——这正是 P0-1 原始 bug 的复发形态。
- 建议：加一个参数化测试：`it.each(SLIDE_LAYOUTS)` 断言 `slideSchema.safeParse({layout})` 成功 且 `repairDeck` 后 `layout` 不变。这一条测试能永久封死 P0-1 的复发。
- 置信度：高

### T-9【P2】测试质量本身健康，但存在 3 处「测不到真实逻辑」的过度 mock

先说好的：`grep -rn "toMatchSnapshot"` **0 命中**（无快照滥用）；`it.skip`/`describe.skip`/`it.todo`/`.only` **0 命中**（无跳过）；`not.toThrow()` 仅 4 处、`rejects.toThrow()` 6 处，弱断言占比很低；`src/test/setup.ts` 手写了完整的 localStorage/matchMedia/createObjectURL 兜底，jest-dom 不如但能跑。这两项常见 QA 病在本仓库不存在，值得肯定。

问题集中在 mock 边界：

- **T-9a**：`store/settings.test.ts:5` 把 `saveSettings` mock 成 `mockResolvedValue(undefined)`，与真实签名 `Promise<SaveSettingsReport>` 不符（`storage.ts:240-242`）。真实代码 `settings.ts:22-31` 要读 `report.keychainError`，在 mock 下这一步要么跳过要么抛错，是 T-3 的直接成因。
- **T-9b**：`pages/home.test.tsx:25-26` 与 `pages/editor.test.tsx:38` 都把 `@/services/storage` 整包 mock；`SettingsDialog` 在 home 里还用 `() => null` 替身。导致 756 行的设置对话框（含密钥告警 UI）与真实存储层从未在同一个测试里同框。
- **T-9c**：`services/llm/adapter.test.ts:21` 用 `vi.stubGlobal("setTimeout", (fn) => fn())` 把定时器改成同步立即执行以「消除重试退避」。副作用是**重试的退避时间与次数上限再也测不出来**——`adapter.ts` 里 `Math.min(1000 * 2 ** transport, 8000)` 的封顶逻辑永远不被验证。建议改用 `vi.useFakeTimers()` + `advanceTimersByTimeAsync`，显式断言退避序列。
- 置信度：高

### T-10【P2】flaky 风险：整体可控，两处需关注

正面证据：所有用到 fake timers 的文件都成对调用了 `vi.useRealTimers()`（`notes-tab.test.tsx:51,66`、`chart-tab.test.tsx:97,144`、`slide-tab.test.tsx:59,77,91,112,178`、`executor.test.ts:167`、`store/toast.test.ts`），没有「忘记恢复」的污染；`vitest.config.ts` 未改并行配置，走默认 `threads` + 文件级 `isolate`，全局 mutable state（zustand store）不会跨文件泄漏。

需要关注的两点：

- **T-10a**：`store/deck.test.ts` 没有 mock `@/services/storage`（只有 1 处 `vi.mock`，是 executor）。`deck.ts:95-100` 的 `debouncedPersist` 用真实 `setTimeout(2000)`，测试里 `updateSlide` 会排一个 2 秒定时器，而测试通常在此之前结束 → 定时器在下一个测试/下一个文件里才触发 `persist()` → 真实 `saveDeck`。目前不红（jsdom 下写 localStorage 无害），但这是「测试之间共享可变状态」的典型隐患：一旦有人给 `saveDeck` 加断言或改成真实 IPC，就会变成跨用例串扰。
- **T-10b**：`engine/svg/executor.test.ts:143,172` 用了 fake timers + `await vi.advanceTimersByTimeAsync(90_000)` 来触发单页软超时。这类「虚拟时间推进 + 真实 Promise 链」的组合是 vitest 里最容易 flaky 的写法（取决于微任务 drain 时机）。当前 873 例全绿、耗时 6.81s，未见 red，但建议给这两个用例加 `vi.useRealTimers()` 的 `finally` 保障（已有，见上）并避免在其中插入 `await new Promise(setImmediate)`。

- 置信度：中（未能观测到真实 flaky，判断基于代码模式）

### T-11【P2】CI 缺口：无 ESLint、无 clippy、无依赖审计、无覆盖率报告留存

| 缺口 | 证据 | 影响 |
|---|---|---|
| 无 ESLint | 仓库根无 `eslint.config.*`/`.eslintrc*`（`ls -a \| grep -i eslint` 空），`package.json` devDeps 与 scripts 无 eslint | 仅 prettier 管格式；`no-floating-promises`、`no-unused-vars`、`react-hooks/exhaustive-deps` 这类**直接对应真实 bug**（如未 await 的 `void debouncedSave`）的规则全缺 |
| 无 Rust clippy | `.github/workflows/ci.yml:80-86` 只有 `cargo fmt --check` + `cargo test`，`grep clippy` 零命中 | Rust 侧 `unwrap()`/`expect()` 泛滥无法被静态拦截（`secret.rs:5-9` 等） |
| 无依赖审计 | `grep audit` 空、无 `.github/dependabot.yml` | `mammoth`/`pdfjs-dist`/`jszip` 等解析不可信输入的依赖，漏洞不可见 |
| 覆盖率产物不入 CI | `coverage.reporter: ["text","text-summary"]`（`vitest.config.ts:27`） | 只有日志里的文本，没有 lcov/html 上传，无法看趋势、无法做 PR 增量覆盖率卡口 |
| release 验证薄 | `.github/workflows/release.yml:113-115` 只在 **ubuntu** 跑 `pnpm test`（`if: matrix.platform == 'ubuntu-22.04'`） | macOS/Windows 两个真实交付平台打包前不跑测试；`cargo test` 在 release 里完全没跑 |
| `test:file` 脚本坏了 | `package.json:21`: `"test:file": "vitest run \"$1\""` | pnpm script 不接位置参数（需 `--`），`pnpm test:file foo.test.ts` 传不进去，是失效的开发体验脚本 |

- 置信度：高

## (c)「已修 P0 是否有回归测试守护」逐条核对

对照 `docs/REVIEW_FINDINGS.md` 的 ✅ 标记逐条到代码里找守护测试。「有守护」的标准：**存在一个测试，若把该修复回退/改坏，它会变红**（只断言「不抛错」不算）。

| # | 修复内容 | 守护测试 | 判定 | 说明 |
|---|---|---|---|---|
| **P0-1** | 布局枚举单一事实源（`types/layouts.ts`），repair/patch schema 补齐 metrics/quote/timeline | `services/storage/deck-repair.test.ts:33-101`（3 例：metrics/quote/timeline 保留 layout+载荷） | ⚠️ **部分守护** | 该文件 3 例能守住「repair 不再丢语义化布局」这一具体症状。**但没有遍历 `SLIDE_LAYOUTS` 的元测试**：新增布局漏改 `deck-patch/schema.ts:45` 或 `outline.ts:103` 时无一例变红。P0-1 的根因是「每加新布局必然漏改某处」，而防复发的测试恰恰缺失 |
| **P0-2** | role→layout 显式映射 `ROLE_TO_LAYOUT`，禁类型断言 | 无。`grep -rn "semanticRoleToLayout" src --include=*.test.*` **零命中**；`grep -rn "ROLE_TO_LAYOUT"` 零命中 | ❌ **无回归守护** | `types/page-plan.ts:38-53` 的映射表与 `pipeline.ts:144,156`、`chat-panel.tsx:455` 的调用点没有任何断言。若有人把 `semanticRoleToLayout` 改回 `role as SlideLayout`（原始 bug 形态），873 例仍全绿——因为 `pipeline.test.ts` 用的 role 全是 `cover`/`content`/`closing`，这三种在旧断言下也合法。**`comparison`/`process` 这两个真正的 bug 触发值在 pipeline 测试里从未作为 role 出现** |
| **P0-3** | API Key 与 settings.json 拆分，走 SecretStore/keychain | `services/storage.test.ts:53,73,79,91,106,122,150,172,262,281,291,303`（12 例：不落盘/读回合并/清空删残留/旧版明文迁移+custom-legacy+qwen-zhipu 下线） | ⚠️ **部分守护** | 「密钥不落盘」守得很扎实（含迁移后立即重写剥离明文）。**缺失两环**：(1) `TauriSecretStore`（`secret-store.ts:26-51`）三方法零覆盖，桌面端真实路径无守护；(2) 写失败告警链 `storage.ts:245-259` → `settings.ts:26-30` → `SettingsDialog.tsx:110-117` 完全无测试（见 T-3）。即「安全存储」的**成功案例**有守护，**失败要让人知道**这一半没有 |
| **P0-4** | AbortSignal 贯穿逐页 SVG 生成 | `engine/svg/executor.test.ts:171`（取消保持 AbortError）、`:226`（已中止不发请求）、`:235`（逐页期间中止中断后续页）；`executor.ts:397,420,448` 三处逐页检查 | ✅ **有守护** | 3 例覆盖了「未开始就取消」「取消中」「逐页之间」三个时点，断言是 `rejects.toMatchObject({name:"AbortError"})` 而非仅不抛错。质量合格 |
| **P0-5** | 文本溢出检测（CJK 1.0 估宽、下越界、多行、transform） | `quality/checker.test.ts:122`（CJK 1.0，注释直指「旧 0.6 系数会漏检」）、`:133`（紧贴边界不误报）、`:144`（多行 tspan 累加下越界）、`:154`（translate 参与检测）；`checker.ts:84,171,198` | ✅ **有守护** | 任务书要求的三组（中文长句/多行/translate）全部到位，且每个用例都带「回归意图」注释。这是全仓库写得最好的一组回归测试 |
| **P0-6** | 内容必现性校验 `checkContentPresence` | `quality/checker.test.ts:215-282`（5 例：标题报错/标题命中/容忍改写/任一要点缺失/tspan 嵌套提取）；接线处 `executor.ts:10,221` | ✅ **有守护** | 单测覆盖了校验函数本体与「容忍改写」的正向边界。**接线处的守护偏弱**：`executor.test.ts` 里没有一例「标题未出现在 SVG 中 → 触发重画」的端到端用例（现有 `:81` 是几何越界、`:102`/`:124` 是图表缺失）。`executor.test.ts:22-32` 的 helper 注释虽写明「内容必现性校验要求标题出现在文本中」，但没有反向用例证明它真的会拦 |
| **P0-7** | `isolatePageFailures` 单页失败不中断 | `engine/svg/pipeline.test.ts:196,233,262`（3 例：保留旧 svg / 无旧 svg / 空 deck 占位） | ❌ **守护的是死代码**（见 T-2） | 测试写得很细，但 `pipeline.ts:80` 的隔离分支**在三个生产调用方全部未启用**（`chat-panel.tsx:434`、`PresetPickerDialog.tsx:103`、`importer/pipeline.ts:310` 均未传 `isolatePageFailures`）。守护存在、功能未上线——这是最需要 lead 决策的一条 |
| **P1-4** | 预览 vs 导出元素级差分 + golden fixture | `__tests__/export-fidelity.test.ts`（3 例）、`__tests__/golden-deck.test.ts`（10 例） | ✅ **有守护** | `export-fidelity.test.ts:83-130` 断言全部导出元素不越界 + 主要元素类型覆盖 + translate 后坐标语义正确（`toBeCloseTo(600,0)`/`(380,0)`），深度合格。`golden-deck.test.ts:21-50` 断言 RenderIR 节点数/标题内容/chart 类型，`:62`/`:108` 真跑 `exportDeckToBlob` 断言 `size>1000`。**唯一遗憾**：`.pptx` 产物只在 `pptx-translator/index.test.ts:920-931` 与 `pptx/theme.test.ts` 里被 JSZip 打开校验过 XML 片段，golden-deck 的导出仍只断言 blob 大小——「打开文件肉眼看得见吗」没有自动化验收 |
| **P2-1** | 关键 UI 路径有测试、undo/redo/history、vitest 门槛 | `pages/editor.test.tsx`(19)、`components/chat/chat-panel.test.tsx`(7)、`store/deck.test.ts:211-290`(undo/redo/future 清空/50 条截断/时间窗合并) | ✅ **有守护** | 任务书假设的「deck store 仅测一处 action、undo/redo 无测试」**不成立**，实际已有 6 例专门覆盖历史栈（含 55 次编辑验证 50 条截断后 undo 到底的精确状态）。UI 侧 ChatPanel 7 例、Editor 19 例。**但阈值门禁形同虚设**（T-1） |

**汇总**：7 个 P0 中 3 条真守护（P0-4/5/6）、3 条部分守护（P0-1/3 有症状级守护无根因级守护）、1 条守护死代码（P0-7）、1 条完全无守护（P0-2）。

## 优先级建议（给 lead）

1. **T-1**（覆盖率闸门失效）—— 修配置一行，立刻暴露真实缺口，是其他所有判断的地基。
2. **T-2**（P0-7 死代码）—— 需要产品决策，且 REVIEW_FINDINGS 的「已修复」状态可能失实，影响对外可信度。
3. **T-3**（P0-3 告警链零覆盖）—— 安全承诺里「用户能知道密钥存失败」这一半没有守护。
4. **T-8/P0-2**（`ROLE_TO_LAYOUT` 零守护）—— 一条 `it.each` 就能永久封死 P0-1 复发 + 补 P0-2 回归，投入产出比最高。
5. **T-5/T-7**（SSRF 逐跳 + chatStream + http-client 三角）—— 安全与桌面端主链路，都是「单点函数测了、串联逻辑没测」。
6. **T-6**（Rust http.rs 0 测试）—— 唯一带安全语义的 Rust 命令。
7. **T-11**（ESLint/clippy/audit）—— 工程基建，成本低但见效慢。

## 附：本次审查执行的操作（只读声明）

- 读取：`docs/REVIEW_FINDINGS.md`、`vitest.config.ts`、`vitest.local.config.ts`、`package.json`、`.github/workflows/{ci,release}.yml`、以及报告中引用的全部 src / src-tauri / test 文件。
- 执行：`pnpm test`（含 coverage，多次）、`npx vitest run --coverage --coverage.include=...`（仅写 `/tmp/covjson`、`/tmp/covjson2`、`/tmp/cov.txt`）、`git status --porcelain`、`git log -2`。
- **未执行**：任何 git 写操作（add/commit/tag/push/checkout/reset/stash/restore）、`pnpm install`、`pnpm tauri:build`、任何对 `src/`/`src-tauri/`/`.github/`/`.gitignore`/`package.json` 的写入。
- **本次唯一写入**：本文件 `docs/reviews/2026-11-10/05-testing.md`。
- 关于 lead 通报的两次未授权提交（`8fd29a4`、`4c202a2`）：二者均**不是本 agent 所为**；我在 11:44-12:05 期间的全部命令均在上述只读清单内，`git status --porcelain` 输出为空（无未提交改动）。
