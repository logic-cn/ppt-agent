# 发布与工程可运维性审查（Release / DevOps 视角）

- 审查人：release-ops（产品工程 / 交付负责人视角）
- 审查日期：2026-11-10（Asia/Shanghai）
- 审查基线：`53e3f98`（v0.1.1 之后第 29 个提交）
- 取证时工作树：`4c202a2`（期间仓库被外部提交推进了两次：`8fd29a4` v0.1.2 版本号同步 + tag push、`4c202a2` .gitignore 加 `coverage/`。**两笔均非本次审查所为**，本次审查全程只读）
- 方法：只读 `read/grep/glob`、只读 `git log/show/diff/ls-remote/check-ignore`、只读 `gh api/view/release download`、本地 `curl`
- 结论：**发布链路的主干（矩阵 / 签名 / draft）是能产出可用更新的**，已用 v0.1.2 的实跑 run 验证；真正的风险集中在「约束只写在文档里」「失败时静默」「线上出事后无法取证」三个方向。

---

## 摘要

| 编号 | 级别 | 主题 | 一句话 |
|---|---|---|---|
| R-01 | P0 | 「仓库必须公开」只是文字约定 | 转私有即静默断更，且无任何守卫 |
| R-02 | P0 | 桌面端零可观测性 | 无 panic hook / 日志落盘 / 诊断导出，Windows 连 stdout 都没有 |
| R-03 | P1 | 缺平台或失败仍产出 draft，无发布后断言 | `fail-fast: false` + 无 verify job，缺平台的 `latest.json` 可被直接发布 |
| R-04 | P1 | 三处版本号只有 tag 时校验，CI 无守卫 | 本地 / PR 阶段完全裸奔，现给出可落地脚本 |
| R-05 | P1 | 密钥轮换与备份路径未被 gitignore 覆盖 | 精确名白名单 + 无 secret 扫描，历史无泄漏但易复发 |
| R-06 | P1 | 更新 UX 缺口：无启动检查、不自动重启、无回滚 | 更新失败与「无更新」对用户不可区分 |
| R-07 | P1 | 跨版本数据兼容只有单向门 | deck `futureVersion` 只报错，无降级/备份路径 |
| R-08 | P1 | 无代码签名/公证，只有一句 README 提醒 | Win SmartScreen + macOS Gatekeeper 首启阻断 |
| R-09 | P2 | draft → 发布全人工，无 SLA | v0.1.1 draft 停留 11 天 12 小时 |
| R-10 | P2 | 更新说明是占位文案 | `latest.json.notes` 直接复用硬编码 releaseBody |
| R-11 | P2 | 文档与代码现状不符（多处） | OpenAI SDK / themes JSON / pages/Settings / ROADMAP 自相矛盾 |
| R-12 | P2 | main 与 tag 无保护 | 任何有写权限者推 `v*` 即可消耗签名密钥发版 |

---

## R-01 · P0 · 「仓库必须保持公开」是纯文字约定，没有任何技术守卫

**证据**

- 约束只在文档里：`README.md:58`、`README.zh-CN.md:58` 的引用块「**⚠️ 仓库必须保持公开**」。
- 端点匿名请求：`src-tauri/tauri.conf.json:45-48`
  ```json
  "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDJEMTEw..." ,
  "endpoints": ["https://github.com/logic-cn/ppt-agent/releases/latest/download/latest.json"]
  ```
  该 URL 不带凭据；仓库一旦转私有，GitHub 直接返回 404。
- 全仓库无守卫：`.github/workflows/` 只有 `ci.yml` / `release.yml` 两个文件（`ls .github/workflows/`），无定时任务、无可见性检测。
  ```
  $ grep -rn "schedule\|cron" .github/workflows/   → NO SCHEDULE
  ```
- 前端把失败折成字符串、不区分「网络失败」与「仓库 404」：`src/services/updater.ts:28-33` 捕获后 `return { status: "error", message }`；`src/services/updater.ts:37-38`（`installUpdate` 同样）。用户侧只看到 `settings.updateFailed`（`src/locales/zh.ts:106`「检查更新失败：{message}」）。
- 检查更新是**纯手动**且只在设置弹窗：全仓库 `checkForUpdate` 调用点仅 `src/components/settings/SettingsDialog.tsx:302`；无启动时检查。
- 现场证据：`gh api repos/logic-cn/ppt-agent --jq .visibility` → `public`（当前正常），所以这条是「防复发」而非「当前故障」。

**风险场景**：仓库因任何原因（合规、客户要求、误操作）转私有 → 所有已安装客户端永久停更，且**不会报错**（v0.1.0 已真实发生，CHANGELOG.md:52-55 有记录）。没有人会在 CI 里发现，因为 CI 与 release 都不验证「匿名 GET latest.json 是否 200」。

**建议（可直接落地）**

1. 新增 `.github/workflows/release-health.yml`，`on: schedule: cron: "0 2 * * *"`：
   ```bash
   code=$(curl -s -o /dev/null -w '%{http_code}' -H 'Accept: application/vnd.github+json' \
     https://github.com/logic-cn/ppt-agent/releases/latest/download/latest.json)
   [ "$code" = "200" ] || { echo "::error::updater endpoint not anonymously reachable ($code)"; exit 1; }
   ```
   失败即邮件/Issue 告警，把「文字约定」变成「每日技术巡检」。
2. 在 `release.yml` 的 publish 之后加一个 `verify` job（见 R-03），同样做匿名 GET。
3. 产品侧兜底：设置页「检查更新」失败时，把 `status: "error"` 的文案从「检查失败」改为区分「无法访问更新服务器」并给出 `endpoints` 域名，避免再次出现「静默失效 11 天无人知」。

**置信度**：高（端点、文档、调用点均直接读到；历史故障有 CHANGELOG 记录）。

---

## R-02 · P0 · 桌面端零可观测性：无 panic hook、无日志落盘、无诊断导出

**证据**

- `src-tauri/src/lib.rs` 全文 43 行，`run()` 里只有 plugin 注册、`invoke_handler`、`setup`（仅 debug 下开 devtools）和最后一行：
  ```rust
  43:        .expect("error while running tauri application");
  ```
  **没有** `std::panic::set_hook`、没有日志初始化、没有崩溃上报。
- `src-tauri/src/main.rs:2` `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]` —— release 版 Windows 是 GUI 子系统，**stderr 无处可去**；`eprintln!` 只出现在 `src-tauri/src/bin/llm_headless.rs`（无头 CLI，不在 GUI 进程内）。
- 依赖里没有日志 crate：`grep -rn "plugin-log\|tauri-plugin-log" src-tauri/Cargo.toml package.json` → `NONE`；`src-tauri/Cargo.toml:19-32` 依赖清单无 `log` / `tracing` / `env_logger`。
- 前端兜底只到 `console.error`：`src/components/error-boundary.tsx:25-27`
  ```tsx
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled render error:", error, info.componentStack);
  }
  ```
  release 下 WebView 控制台用户不可见、团队也拿不到。
- 全仓库无「诊断 / 导出日志 / 反馈包」能力：`grep -rn "diagnos\|诊断" src/` 命中项全是质量检查（`src/services/quality/message-i18n.ts`、`quality-report.test.tsx`），与运行时诊断无关。
- 错误建议表只覆盖 5 类且只接在导入链路：`src/services/error-suggest.ts:8-12`（apiKey / rateLimit / timeout / network / model），唯一调用点是 `src/components/import-dialog.tsx:224`。

**风险场景**：用户报「更新后打不开 / 白屏 / 模型加载失败」，团队手上没有任何日志、没有版本+系统信息快照，只能靠复现猜。v0.1.2 是安全硬化版（改了 FS 边界、SSRF、密钥存储），这类版本最需要现场日志。

**建议**

1. 接 `tauri-plugin-log`：`Target::LogDir` 落盘 + 滚动（建议 `max_file_size: 5MB`、`RotationStrategy::KeepAll`），保留最近 3 个文件；release 级别 `Info`，`Error` 单独高亮。
2. `lib.rs` 首行装 panic hook，写盘并保证 flush：
   ```rust
   std::panic::set_hook(Box::new(|info| {
       log::error!("panic: {info}");
       // 触发前端 toast / 写入 crashes/panic-<ts>.log
   }));
   ```
   同时把 `.expect("error while running tauri application")`（`lib.rs:43`）改成先 `log::error!` 再退出。
3. 设置页「关于与更新」加「导出诊断信息」按钮：打包 `app 版本 + tauri 版本 + OS/arch + 最近日志 + settings.json（已剥离密钥，`src/services/storage.ts:75-82` 的 `stripApiKeys` 可直接复用）+ latest.json 请求结果`。
4. `error-suggest.ts` 扩到覆盖「更新相关」（404 / 签名校验失败 / 磁盘权限）与「密钥存储」错误，并在设置页与导出链路接上。

**置信度**：高（`lib.rs` 全文 43 行已逐行读完；依赖与 grep 均为空）。

---

## R-03 · P1 · 任一平台失败仍产出 draft，且没有发布后断言

**证据**

- `release.yml:18` `fail-fast: false`；`release.yml:129` `releaseDraft: true`。四个 job 互相独立，**任何一个失败都不会阻断 draft 生成**。
- `release.yml` 共 134 行，**没有** `verify` / `smoke` / `assert` 类 job；最后一个 step 就是上传（`release.yml:115-134`）。
- `latest.json` 由每个 job 各自读旧文件中其余平台、再合并上传（tauri-action `upload-version-json.ts` 中 `versionContent.platforms = JSON.parse(旧 assets)`, 见 `.github/…/tauri-action@84b9d35` 源码 `versionContent.platforms = JSON.parse(...)` 分支），因此**平台覆盖度取决于 job 完成顺序与成功数**。
- 现场实测（v0.1.2 draft，run 42751358488）：`03:50:44Z` 的 `latest.json` 只有 **7 个** platform key（缺 windows 三项），`03:55:55Z` Windows job 上传后才变成 **10 个**：
  ```
  $ gh api repos/logic-cn/ppt-agent/releases/439923924 --jq '.assets[]|select(.name=="latest.json")|{size,created_at}'
  {"created_at":"2026-11-10T03:55:55Z","size":6187}   # 二次覆盖
  $ python3 -c "..." /tmp/draftdl/latest.json        # 03:50 那版
  platform keys: ['darwin-aarch64','darwin-aarch64-app','darwin-x86_64','darwin-x86_64-app','linux-x86_64','linux-x86_64-appimage','linux-x86_64-deb']
  ```

**风险场景**：Windows 构建偶发失败（本次真实耗时 12 分 19 秒，最长的一个）→ draft 里 `latest.json` 缺 `windows-x86_64*` → 人工只看到「4 个 job 有 1 个红、draft 里有 exe、有 latest.json」→ 直接点 Publish → **所有 Windows 用户静默永久停在旧版本**，且没有任何报错。这正是 v0.1.0 那次事故的同构复发，只是从「仓库私有」换成「平台缺失」。

**建议**

1. `release.yml` 末尾加 `verify` job，`needs: publish`，`if: always()`：
   ```yaml
   - name: Verify latest.json coverage
     shell: bash
     run: |
       curl -sSL -o latest.json "${{ github.event.repository.html_url }}/releases/download/${{ github.ref_name }}/latest.json"
       node -e '
         const d=require("./latest.json");
         const need=["darwin-aarch64","darwin-x86_64","linux-x86_64","linux-x86_64-deb","linux-x86_64-appimage","windows-x86_64","windows-x86_64-nsis","windows-x86_64-msi"];
         const miss=need.filter(k=>!d.platforms[k]);
         if(miss.length){console.error("missing platforms:",miss);process.exit(1);}
         require("fs").writeFileSync("ok.txt","ok");
       '
   - name: Verify every asset is anonymously downloadable
     run: node -e '...对 d.platforms[*].url 逐个 HEAD，非 200 即失败...'
   ```
   draft 阶段资产需用 draft asset 的 `browser_download_url`，可先用 `gh api releases/tags/<tag>` 取 id 下载（本地已验证 `gh release download v0.1.2 --pattern latest.json` 可拿到 draft 资产）。
2. 更省事的替代：`fail-fast: true` + 把 draft 生成挪到独立 job（先 build artifacts → 全部成功后再 create release），从结构上消除「缺平台的 draft」。
3. 把这一条写进 README「检查 draft release」清单：**先看 verify job 是绿的**再点 Publish。

**置信度**：高（工作流逐 step 读完；draft 两次 `latest.json` 的 platform 差异有实测输出）。

---

## R-04 · P1 · 三处版本号一致性只有 tag 时校验，CI 与本地完全无守卫

**证据**

- 唯一的校验在 `release.yml:45-56`，且只在 `push: tags: v*` 时运行：
  ```yaml
  45:      - name: Verify tag matches app version
  48:          package_version="$(node -p "require('./package.json').version")"
  49:          tauri_version="$(node -p "require('./src-tauri/tauri.conf.json').version")"
  50:          cargo_version="$(sed -n 's/^version = "\(.*\)"/\1/p' src-tauri/Cargo.toml | head -n1)"
  51:          if [ "v${package_version}" != "${GITHUB_REF_NAME}" ] ...
  ```
- `ci.yml`（86 行，push main + PR）**没有任何版本号检查**：只有 `format:check / typecheck / test / build`（`ci.yml:34-44`）与 `cargo fmt --check / cargo test`（`ci.yml:80-86`）。
- `package.json` 的 scripts 无版本相关脚本：`dev/build/preview/tauri/tauri:dev/tauri:build/format/format:check/typecheck/test/test:watch/test:file`。
- `scripts/` 下只有 `generate_icon.py` 与 `local-e2e/`，无版本同步脚本。
- 还有一个易漏点：`Cargo.lock` 里的 `ppt-agent` 版本也需同步（`src-tauri/Cargo.lock:2602-2603` `name = "ppt-agent"` / `version = "0.1.2"`），`release.yml:45-56` 的校验**不覆盖它**；`8fd29a4` 的提交里确实手工改了 `Cargo.lock`（`git show --stat 8fd29a4` 含 `src-tauri/Cargo.lock | 2 +-`）。

**风险场景**：改版本号时漏掉 `Cargo.toml` → 一路绿灯推到 tag → release 第 1 个 step 才红，四平台 0 产物（白等 20 分钟）；或者 `Cargo.lock` 忘了同步，导致 `tauri.conf.json` 与实际编译产物版本不一致（`Cargo.lock` 版本影响的是 crate 元数据，但对「版本四处同步」这条人肉约定是持续的认知负担）。

**建议**（可直接加）

1. 新增 `scripts/check-versions.mjs`（约 30 行，无依赖）：
   ```js
   import { readFileSync } from "node:fs";
   const pkg = JSON.parse(readFileSync("package.json", "utf8")).version;
   const tauri = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")).version;
   const cargo = readFileSync("src-tauri/Cargo.toml", "utf8").match(/^version = "(.*)"/m)?.[1];
   const lock = readFileSync("src-tauri/Cargo.lock", "utf8")
     .match(/\[\[package\]\]\nname = "ppt-agent"\nversion = "([^"]+)"/)?.[1];
   const tag = process.argv[2]?.replace(/^v/, "");
   const pairs = { "package.json": pkg, "tauri.conf.json": tauri, "Cargo.toml": cargo, "Cargo.lock": lock };
   const bad = Object.entries(pairs).filter(([, v]) => v !== pkg);
   if (bad.length) { console.error("版本不一致:", pairs); process.exit(1); }
   if (tag && tag !== pkg) { console.error(`tag v${tag} != package.json ${pkg}`); process.exit(1); }
   console.log(`版本一致: ${pkg}`);
   ```
   注意 `Cargo.lock` 的正则需要容忍字段顺序，实现时用 `[[package]]` 分段解析更稳。
2. `package.json` 加 `"version:check": "node scripts/check-versions.mjs"`，并在 `ci.yml` 的 `check` job 里 `pnpm version:check`（10 行内，秒级）。
3. `release.yml:45` 那个 step 改成直接调 `node scripts/check-versions.mjs "${GITHUB_REF_NAME}"`，避免两套逻辑漂移。
4. 可选：加 `scripts/set-version.mjs`（一条命令写四处），把「四处人工同步」降为「一条命令 + CI 兜底」。

**置信度**：高（工作流与脚本目录均已确认；`Cargo.lock` 未覆盖是与 `release.yml` 逐行比对得出的）。

---

## R-05 · P1 · 签名私钥历史无泄漏，但 gitignore 是精确名白名单，且无 secret 扫描

**证据（先给结论：历史干净）**

```
$ git log --all --full-history --oneline -- src-tauri/updater.key
(空)
$ git ls-files | grep -iE "updater|\.key|\.env|\.pem"
src-tauri/src/commands/secret.rs
src-tauri/updater.key.pub        ← 只有公钥
$ git log --all --diff-filter=A --name-only --pretty=format: | sort -u | grep -iE "\.key|\.env|\.pem|password"
src-tauri/updater.key.pub
$ git log --all -S"minisign encrypted secret key" --oneline
(空)
$ git grep -l "PRIVATE KEY" $(git rev-list --all | head -50)
(空)
```
本地私钥存在且权限正确、未入版本库：`-rw------- 348 src-tauri/updater.key`；公钥与配置一致（脚本校验 `match: true len 152 152`）。

**但守卫很薄**

- `.gitignore:16-19` 只列了三个**精确文件名**：`src-tauri/updater.key`、`src-tauri/updater.key.bak`、`src-tauri/updater.key.password`。
- 实测未覆盖的同义路径全部可提交：
  ```
  src-tauri/updater.key.bak2     TRACKABLE
  src-tauri/.updater.key         TRACKABLE
  updater.key                    TRACKABLE
  .env.production                TRACKABLE
  src-tauri/updater.key.old      TRACKABLE
  src-tauri/id_ed25519           TRACKABLE
  .env.prod / .env.development   TRACKABLE
  ```
- 无 secret 扫描、无提交钩子：`ls -a | grep -E "husky|pre-commit|gitleaks|lefthook|commitlint"` → 无；`.git/hooks/post-commit` 只有 `#!/bin/sh`（空壳）。
- GitHub 侧未见 push protection（本审查未做需要额外权限的探测，故此项标为待确认）。
- 密钥轮换历史可追溯（正面）：`4eef200`「chore: 补齐 CI 与发布自动化，轮换 updater 签名密钥」，`git show 4eef200 -- src-tauri/tauri.conf.json` 显示公钥从 `…MzRGRTJEUzBG…` 换到当前 `…MkQxMTBEQ0Yx…`，且**在 v0.1.0 打 tag 之前**（轮换 12:45:11，v0.1.0 tag 13:05:34），所以没有出现「已发布版本用旧密钥签名」的不可升级问题。

**风险场景**：某天为「先备份再轮换」复制成 `updater.key.old` / `updater.key.bak2` / `.updater.key` → 一条 `git add -A` 直接进公开仓库 → 任何人都能签发被客户端信任的更新包（私钥 + 公钥配对在 `tauri.conf.json:45` 公开）。

**建议**

1. `.gitignore` 从白名单切到黑名单模式（放行公钥）：
   ```gitignore
   src-tauri/*.key
   src-tauri/*.key.*
   !src-tauri/updater.key.pub
   *.pem
   .env*
   !.env.example
   ```
2. CI 加 secret 扫描（`gitleaks/gitleaks-action` 或 `pnpm dlx secretlint`），PR 必跑；GitHub 开启 Secret scanning + Push protection。
3. 加 `.git/hooks/pre-commit`（或用 lefthook/husky 团队化）拦 `*.key`、`*.env`、`-----BEGIN`。
4. 私钥本身再加一层：把 `src-tauri/updater.key` 挪到仓库目录**之外**（如 `~/.config/ppt-agent/`），README 里的 `TAURI_SIGNING_PRIVATE_KEY_PATH=src-tauri/updater.key`（`README.zh-CN.md:63`）同步改，从物理上杜绝误提交。

**置信度**：高（历史查询命令与输出均为实测）；「GitHub push protection」一项为中，因未做 API 探测。

---

## R-06 · P1 · 更新 UX 缺口：无启动检查、装完不重启、无回滚

**证据**

- 只有手动入口：`SettingsDialog.tsx:300-322`（`onCheck`），全仓库无启动时 `checkForUpdate`（`grep -rn "checkForUpdate" src/ --include=*.tsx` 仅命中设置弹窗）。
- 安装完成后**不 relaunch**，只提示重启：`src/locales/zh.ts:104`「更新已安装，重启应用后生效」/ `en.ts:103`；`SettingsDialog.tsx:324-336` 安装成功后只 `setState({kind:"installed"})`；全仓库搜 `relaunch|restart` 无任何 `@tauri-apps/plugin-process` 调用（`grep -rn "relaunch\|restart" src/` 只命中 `engine/pptx/ooxml.ts:104` 的 OOXML 字符串）。
- 无回滚：`tauri.conf.json:30-31` 只有 `"targets": "all"` / `"createUpdaterArtifacts": true`，无「保留上一版本安装包」的策略；`latest.json` 只有单调 `version`，无「撤回某个版本」的机制（撤回只能手动替换 release 资产，而 `releases/latest/download/` 会随 latest release 变化，操作有风险）。
- 错误与「无更新」在 UI 上不可区分：`updater.ts:28-33` 把一切异常折成 `{status:"error"}`；`SettingsDialog.tsx:318-320` 统一显示「检查更新失败：{message}」。

**风险场景**：v0.1.2 是安全硬化版，若引入 FS 边界回归（改了 `src-tauri/src/commands/fs.rs` 相关路径），已经自动升级的用户既无法回滚，也没有任何渠道上报；且「更新已安装，重启应用后生效」这句在用户不重启时形同虚设——用户会认为更新没生效而反复点检查。

**建议**

1. 启动时静默检查（仅查询、不下载），有新版本在顶栏/设置角标提示；失败时**不在启动路径弹错**（避免网络不通时打扰），但写入诊断日志（见 R-02）。
2. 安装成功后调 `@tauri-apps/plugin-process` 的 `relaunch()`，把「重启生效」变成自动完成；保留「稍后重启」选项。
3. 建立回滚预案文档化 + 可执行：在 release 资产里额外保留上一版本的 `latest.json`（如 `latest-v0.1.1.json`），并写清「紧急撤回步骤」（示例：把 `endpoints` 临时指向 pinned tag 的 `latest.json`，需发版一次）。此项建议进 `docs/` 而非只留 README 一句话。
4. `updater.ts` 的错误分段：`error.code` 区分为 `network` / `signature` / `disk` / `http-404`，UI 文案分档（配合 R-01、R-02）。

**置信度**：中高（代码事实高；「用户不重启就以为没更新」属推断，标中高）。

---

## R-07 · P1 · 跨版本数据兼容只有单向门：能升级、不能降级、无备份

**证据**

- 迁移有版本号、有未来版本检测：`src/services/storage/deck-migrations.ts:71-104`（`migrateToCurrentDeck`），`CURRENT_DECK_VERSION = 2`（`deck-schema.ts:6`），`migrations` 只注册了 `1: migrateV1ToV2`（`deck-migrations.ts:5-7`）。
- 未来版本直接失败：`deck-migrations.ts:84-86` 返回 `futureVersion: true`；`deck-parse.ts:21-27` 转成错误串「未知的 Deck 版本（高于当前版本 2），请升级应用后再打开」。
- 但错误在调用链上被降级吃掉：`src/services/storage.ts:283-295`
  ```ts
  const result = parseStoredDeck(raw);
  if (!result.success || !result.data) {
    console.error("loadDeck failed:", result.error);   // ← 只有 console
    return null;                                        // ← 返回 null
  }
  ```
  `src/store/deck.ts:169-175` 拿到 `null` 后 `set({ deck: null })`；`src/pages/Home.tsx:122` 拿到 `null` 后抛 `projectNotFound`。用户看到的是「项目不存在」，**不是**「版本过高，请升级」——这条专门写出来的提示永远到不了用户。
- 迁移前不备份：`grep -rn "\.bak\|backup" src/services/storage.ts` → 无；`saveDeck` 直接覆盖写（`storage.ts:296-304`）。一旦迁移写坏，原文件已不存在。
- 项目备份导入复用同一链路：`src/services/project-backup.ts:19-41` → `parseStoredDeck`，因此降级同样被拒，且导入旧备份会**静默迁移**（`migrated` 标记有，但只在返回结构里，`Home.tsx` 的导入 toast 是否展示未在本次核实）。

**风险场景**：用户 A 用 v0.1.2 的项目 JSON 发给用户 B（v0.1.1）→ B 看到「项目不存在」而不是「请升级」；或者用户降级回旧版（因为新版崩了）→ 所有项目「消失」。叠加 R-06 无回滚，这是数据层的单向门。

**建议**

1. `loadDeck` 区分错误类型返回（`notFound` / `futureVersion` / `corrupt`），`Home.tsx` 与 `deck store` 分别提示；至少把 `futureVersion` 的三段文案（`deck-parse.ts:24`）真正渲染出来。
2. 迁移写回前留一份 `decks/<id>.json.v<n>.bak`（或写到 `decks/backup/`，保留最近 1 份），迁移失败可回退。
3. 迁移是纯函数这一点已经是优势：补一个「迁移幂等 + 降级可读」的单测（现有 `src/__tests__/storage.migration.test.ts` 覆盖了 `futureVersion` 判定，未覆盖 UI 提示链路）。
4. 在「导出项目」的 JSON 里显式带上 `version` 与 `minAppVersion`，导入时先行校验，给出可行动的提示。

**置信度**：高（迁移与加载链路已逐段读完，`loadDeck` 返回 null 的位置精确）。

---

## R-08 · P1 · 无 Windows 代码签名 / macOS 公证，只有 README 一句话

**证据**

- 工作流无签名相关 secret 或 step：
  ```
  $ grep -rn "APPLE_\|WINDOWS_CERTIFICATE\|notariz\|signingIdentity\|certificate" .github/workflows/ src-tauri/tauri.conf.json
  → NO CODE SIGNING CONFIG
  ```
- `release.yml` 只注入 updater 的 minisign 密钥（`release.yml:117-120`），与「安装包代码签名」是两件事；`src-tauri/tauri.conf.json` 的 `bundle` 段（30-43 行）无 `macOS.signingIdentity` / `windows.certificateThumbprint`。
- 只有发布正文里的一句提示：`release.yml:127-128`「Windows 安装包未做代码签名，SmartScreen 可能提示」，实测该文案原样进了 v0.1.2 draft 的 `latest.json.notes`（`安装包与自动更新产物见下方资产。Windows 安装包未做代码签名，SmartScreen 可能提示。`）。
- 对照已发布产物：v0.1.0 / v0.1.1 的 `latest.json` notes 里也是同一句模板（`/tmp/d010/latest.json` 实测）；只有 v0.1.1 后来被人工补成了完整更新说明（见 R-10）。

**风险场景**：Windows 用户下载 NSIS exe → SmartScreen「Windows 已保护你的电脑」→ 绝大多数非技术用户放弃；macOS 用户首次打开需手动去「隐私与安全性」放行（README 有写，但更新后再次触发同样提示）。这两条直接影响转化率，且**每装一次都要过一次**。

**建议**

1. 短期（零成本）：在下载页/README 首屏加图文步骤（「更多信息 → 仍要运行」），并把 SmartScreen 提示写进发布正文的**第一行**而不是尾部。
2. 中期：Windows 用 Azure Trusted Signing 或经典 OV 代码签名（¥ 约几千/年），`release.yml` 加一个 `window-sign` step 即可复用 tauri-action；macOS 走 Apple Developer ID + `notarytool`（$99/年），tauri 支持在 workflow 里传 `APPLE_CERTIFICATE` 等 6 个 secret。
3. 加一条「安装验证 checklist」到 `docs/`（本次审查的关联项：Windows/Linux 安装启动链路至今未人工验证，README 已自述）。

**置信度**：高（工作流无相关配置是 grep 实测；「用户会放弃」为行业通识，不构成本仓库证据）。

---

## R-09 · P2 · draft → 发布全人工，无 SLA、无提醒

**证据**

- v0.1.1：draft 创建 `2026-10-29T14:32:40Z`，正式发布 `2026-11-10T03:06:07Z` → **停留 11 天 12 小时 33 分**：
  ```
  $ gh release view v0.1.1 --json createdAt,publishedAt
  {"createdAt":"2026-10-29T14:32:40Z","publishedAt":"2026-11-10T03:06:07Z"}
  ```
- v0.1.1 的 `latest.json` 资产时间戳 `2026-11-10T03:05:31Z`，早于 `publishedAt` 36 秒——说明是「发布前重新上传/修过」，即发布动作是人工介入的一次性操作，不在自动化流水线里。
- 期间 `main` 又积累了 26 个功能提交（`git rev-list --count v0.1.1..53e3f98` = 29，扣除 3 个 docs 提交 = 26，与 CHANGELOG.md:14 自述一致）。
- 没有任何「draft 超过 N 小时未发布」的提醒机制（`grep -rn "schedule\|cron" .github/workflows/` → 无）。

**风险场景**：安全修复（v0.1.2 含 SSRF 逐跳、密钥存储、盘边界硬化）在 draft 里躺着不上线，等于没修；同时 26 个提交的积压让下一版回归面变大、问题定位变难。

**建议**

1. 在 `release.yml` 成功后在 draft 发布上打 label / 开 Issue：「v0.1.2 draft 待验证，48h 内发布」。
2. 加一个每日定时 job：查是否存在超过 48h 的 draft release，存在则 `actions/github-script` 开 Issue 提醒。
3. 流程上把「发版」从「记得去做」改为「CI 绿 + verify 绿 → 人工只做一次确认点击」，并把 checklist 写进 `docs/RELEASE.md`（目前 checklist 只散在 README.md:45-50 的编号段落里）。

**置信度**：高（时间戳为 API 实测）。

---

## R-10 · P2 · 更新说明是占位文案，用户看不到改了什么

**证据**

- `release.yml:127-128` 的 `releaseBody` 是硬编码占位：
  ```yaml
  releaseBody: |
    安装包与自动更新产物见下方资产。Windows 安装包未做代码签名，SmartScreen 可能提示。
  ```
- tauri-action 把 `releaseBody`（`core.getInput('releaseBody')` → 作为 `notes` 传入 `uploadVersionJSON`，见 action 源码 `src/index.ts` + `src/upload-version-json.ts` 的 `notes` 字段）**原样写进 latest.json**。实测 v0.1.2 draft：
  ```
  $ python3 -c "import json;print(json.load(open('/tmp/draftdl2/latest.json'))['notes'])"
  安装包与自动更新产物见下方资产。Windows 安装包未做代码签名，SmartScreen 可能提示。
  ```
- 对比 v0.1.1 已发布的 `latest.json.notes` 是完整的中文更新说明（「v0.1.1 —— 面向发布的生产可用硬化 / ## 主要修复…」）——说明当时是**人工**改的，而流水线本身不会做这件事；v0.1.0 的 notes 同样是占位模板。
- 而 `CHANGELOG.md` 里已有结构良好的 v0.1.2 说明（12-44 行），只是没有任何环节把它喂给 release。

**风险场景**：自动更新弹窗里写着「安装包见下方资产」——用户不知道这次是安全修复，可能选择不更新。安全更新不更新，等于没修（强化 R-09）。

**建议**

1. 从 `CHANGELOG.md` 抽取对应版本小节生成 release body：
   ```node
   // scripts/changelog-notes.mjs: 读取 CHANGELOG.md，取 "## [<version>]" 到下一个 "## [" 之间的内容
   ```
   在 `release.yml` 里 `releaseBody: ${{ steps.notes.outputs.body }}`。
2. 兜底：CHANGELOG 缺少当前版本小节时让 CI 失败（配合 R-04 的版本一致性脚本一起做，一个脚本两件事）。
3. 同步把「安装说明/未签名提示」单独放到 release body 尾部固定段落，不占 changelog 位置。

**置信度**：高（draft 与已发布两个 latest.json 的 notes 均实测）。

---

## R-11 · P2 · 文档与代码现状不一致（除已声明的 DESIGN.md 外还有多处）

`docs/DESIGN.md:3-6` 已自述过时（「本文是 M1–M11 阶段的原始设计稿，保留作历史参考」），这类「已声明过时」的处理是对的。以下是**没有声明过时、但确实错了**的描述：

| 位置 | 文档写的 | 代码现状 | 证据 |
|---|---|---|---|
| `README.md:119`、`README.zh-CN.md:117` | LLM 接入：**OpenAI SDK** | 自写 `fetch` 调 `/chat/completions`，无 openai 依赖 | `package.json` 无 `openai`；`pnpm-lock.yaml` 无 `openai`；`src/services/llm/adapter.ts:212` `const res = await fetch(`${this.config.baseUrl}/chat/completions`, {...})` |
| `README.md:131`、`README.zh-CN.md:133` | `themes/` 内置主题（**JSON**） | 无 JSON 主题文件，是 `src/themes/index.ts` + `decor.test.ts` | `find src -name "*.json"` 只命中 `__fixtures__/`；`ls src/themes/` = `decor.test.ts index.ts theme.test.ts` |
| `README.md:132`、`README.zh-CN.md:135` | `pages/` Home、Editor、**Settings** | `src/pages/` 只有 `Editor.tsx / Home.tsx`；设置是 `src/components/settings/SettingsDialog.tsx` | `ls src/pages/`；`grep -rn SettingsDialog src/` |
| `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:46` | 优先级总览把「预览/导出共享渲染 IR」列为 **P0 第一阶段** | 同一文件 `:16` 明确写「⚠️ 已被 X1 取代，**不要再推进**」 | 同一文档内自相矛盾，`§2 优先级总览` 未同步 `§0 现状对照` |
| `docs/FUNCTIONAL_ARCHITECTURE_ROADMAP.md:64` | 「`engine/preview` 负责 **HTML 预览**」 | X1 后预览是 SVG 内联渲染（`SvgViewer.tsx` + `engine/preview/svg-editor-canvas.tsx`） | `README.md:160` 自己也写「the preview renders `slide.svg` inline natively」 |
| `docs/REVIEW_FINDINGS.md:8` | 「全部 **265** 个测试通过」 | 现为 104 个测试文件；ROADMAP.md:23 自述 729 个测试 | `find src -name "*.test.ts*" \| wc -l` = 104 |
| `docs/REVIEW_FINDINGS.md:20` | 安全维度差距：「**API Key 明文存储**，未达隐私安全承诺」 | 已迁 `services/secret-store.ts`（keychain）；该文件 `:63` 自己也标了「✅ 已修复」 | 同文件自相矛盾；`src/services/storage.ts:75-82` `stripApiKeys` |
| `README.md:16` / `README.zh-CN.md:16` | 「数据不出本地 / 隐私安全」 | 需明确限定：LLM 调用、图片搜索（Openverse）、网页研究（Tavily）均出网；模型从 ModelScope/hf-mirror 下载 | `README.md:100-105` 自己写了这些出网行为；首屏「数据不出本地」是无条件表述 |

**建议**：改 README 技术栈与项目结构两段（10 分钟）；ROADMAP 在 `§2` 优先级表上加一行注「§6 已被 X1 取代，见 §0」；REVIEW_FINDINGS 顶部加「本文件为 2026-08 快照，状态列已过期，请以 ROADMAP §0 为准」；把 README 首屏隐私表述改成「项目数据本地存储；仅 LLM / 搜索 / 模型下载会出网」。**并对 README 与代码加一条轻量一致性检查**（例如 CI 断言 `package.json.dependencies` 里确实没有 `openai` 时不出现 "OpenAI SDK" 字样——低成本做法是给 README 加最后更新日期并在 PR 模板里勾选）。

**置信度**：高（除「隐私表述」一条属措辞判断外，其余均为文件/目录实测对照）。

---

## R-12 · P2 · main 与 tag 均无保护，发版权限等于密钥使用权

**证据**

```
$ gh api repos/logic-cn/ppt-agent/branches/main/protection
{"message":"Branch not protected", "status":"404"}
$ gh api repos/logic-cn/ppt-agent/rulesets   → []
$ gh api repos/logic-cn/ppt-agent/tags/protection → 404
$ gh api repos/logic-cn/ppt-agent/actions/permissions
{"enabled":true,"allowed_actions":"all","sha_pinning_required":false}
```

- `release.yml:3-6` 触发器就是 `push: tags: v*`——任何人（含被入侵的协作者 token）推一个 `v9.9.9` tag 就能跑发布流水线。
- 唯一的护栏是 environment：`release` 环境有 `branch_policy: v*`（tag 类型）保护、`can_admins_bypass: true`、环境 secrets 只有 2 个（`TAURI_SIGNING_PRIVATE_KEY` / `..._PASSWORD`，`gh api .../environments/release/secrets`）。
- 但 `can_admins_bypass: true` + main 无保护 + 无 tag 保护 = 「能推 main 的人即可发版」。
- 正面：所有 Actions 都已固定 SHA（`release.yml:34/37/40/59/64/116` 与 `ci.yml` 全部带 40 位 SHA 注释），这一点做得比多数项目好；`.github/CODEOWNERS` 也覆盖了 workflows 与版本文件。

**风险场景**：误推 tag（比如本地 `git tag v0.1.2` 打错、或 CI 重跑时 tag 已存在）→ 消耗签名密钥、污染 `releases/latest/download/`（R-01 的同一入口）；更严重的场景是账号被盗后强制发版。

**建议**

1. main 开 branch protection：要求 PR + CI 绿 + 至少 1 个 review（单人项目可只保留「CI 必须绿」与「禁止 force push」）。
2. 加 tag 保护规则（ruleset）：`refs/tags/v*` 仅允许 maintainer 创建/删除，禁止更新（避免「挪 tag」导致 `latest.json` 指向错版本）。
3. `release` 环境把 `can_admins_bypass` 设为 false，并加 required reviewer（单人项目可设为 self-review，重点是留下审计记录）。
4. `actions/permissions` 收紧：`sha_pinning_required: true`（既然已经全部 pin 了，直接强制）。

**置信度**：高（全部为 API 实测返回）。

---

## 附：本次审查验证过的正面结论（供参考，不计入问题条目）

1. **release.yml 的矩阵能产出可用更新**：现场 run 42751358488（v0.1.2）四个 job 全绿，draft 里 15 个资产齐全（`latest.json` + 3×macOS 产物 + 2×dmg + Linux deb/AppImage + 4×sig + Windows setup/msi + 2×sig），最终 `latest.json` 覆盖 10 个 platform key（含 `windows-x86_64-nsis` / `-msi`），与 `updaterJsonPreferNsis: true`（`release.yml:132`）一致。
2. **签名流程正确**：`createUpdaterArtifacts: true`（`tauri.conf.json:31`）+ 每个平台的 `.sig` 都在 + latest.json 内嵌 signature（与 v0.1.1 已发布态一致）。
3. **密钥校验在前置步骤**：`release.yml:105-113` 在构建前就断言 `TAURI_SIGNING_PRIVATE_KEY` 非空，避免空跑 20 分钟后才失败。
4. **密钥轮换发生在首个正式 tag 之前**（`4eef200` 12:45 vs `v0.1.0` 13:05），没有产生「无法验证的已发布版本」。
5. **公钥与配置文件一致**：`src-tauri/updater.key.pub` 与 `tauri.conf.json:45` 逐字符相等（`match: true`）。
6. **provider 密钥不落盘**：`src/services/storage.ts:75-82` `stripApiKeys()` 在写盘前剥离 provider / 图片 / 研究密钥。
7. **Actions 全部 SHA 固定**，`.github/CODEOWNERS` 覆盖 workflows 与版本文件。

---

## 建议的落地顺序（按投入产出比）

| 顺序 | 动作 | 覆盖条目 | 预估 |
|---|---|---|---|
| 1 | `scripts/check-versions.mjs` + CI step（含 Cargo.lock） | R-04 | 0.5 天 |
| 2 | `release.yml` 加 `verify` job：latest.json 平台齐全 + 匿名 200 | R-01 / R-03 | 0.5 天 |
| 3 | `tauri-plugin-log` + panic hook + 「导出诊断」 | R-02 | 1 天 |
| 4 | 每日 release-health 巡检（可见性 + 端点 200 + draft 超时） | R-01 / R-09 | 0.5 天 |
| 5 | `.gitignore` 改黑名单 + gitleaks + pre-commit | R-05 | 0.5 天 |
| 6 | 启动检查更新 + 装完 relaunch + 错误分档 | R-06 | 1 天 |
| 7 | `loadDeck` 错误类型化 + 迁移前备份 | R-07 | 1 天 |
| 8 | CHANGELOG → releaseBody 自动注入 | R-10 | 0.5 天 |
| 9 | main branch protection + tag ruleset + sha_pinning | R-12 | 0.5 天 |
| 10 | README / ROADMAP / REVIEW_FINDINGS 过期描述修正 | R-11 | 0.5 天 |
| 11 | 代码签名（Windows/macOS）预算与流程 | R-08 | 采购周期 |

---

## 局限说明

- 未能验证：GitHub Secret scanning / Push protection 是否开启（需更高权限）；Windows / Linux 安装包的实际安装启动（本机为 macOS，且任务要求只读）。
- `latest.json` 的解析基于下载到 `/tmp` 的 draft 资产快照；两次快照之间 tauri-action 会**删除再重建**该资产（源码 `upload-release-assets.ts` 有 `Deleting existing ...` 分支），所以「平台数从 7 变 10」是流水线正常合并行为，我把它作为**「缺平台时无断言」**的证据，而非「并发写坏」的证据。
- 审查过程中仓库被外部推进两次（`8fd29a4` 11:44:01、`4c202a2` 11:55:58），**均非本次审查所为**（本次审查未执行任何写 git 命令，仅 `git log/show/diff/ls-remote/check-ignore`）。R-04 / R-09 / R-10 中涉及版本号的结论同时标注了「基线 53e3f98（0.1.1）」与「取证时 4c202a2（0.1.2）」。
