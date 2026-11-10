#!/usr/bin/env node
/**
 * 版本号一致性守卫（R-04）
 *
 * 本项目的版本号分散在四处、靠人工同步：
 *   1. package.json
 *   2. src-tauri/tauri.conf.json          （决定安装包 / 应用显示版本）
 *   3. src-tauri/Cargo.toml [package]     （决定 crate 元数据版本）
 *   4. src-tauri/Cargo.lock 的 ppt-agent 段
 *
 * 任何一处漂移都会让「打出的包」与「tag / latest.json 声明的版本」不一致，
 * 轻则更新无法触发，重则同一版本号产出不同内容。此脚本把这条约定变成守卫：
 * 只要四处不一致就 exit 1，并在 GitHub Actions 里生成可读的 ::error:: 注解。
 *
 * 用法：
 *   node scripts/check-versions.mjs                 # 只校验四处是否互相一致
 *   node scripts/check-versions.mjs --tag v0.1.2    # 额外校验 tag 与 package.json 一致
 *   node scripts/check-versions.mjs v0.1.2          # 同上（位置参数写法）
 *
 * 退出码：0 = 一致；1 = 不一致或读取失败。
 * 只依赖 Node 内置模块，不需要 pnpm install。
 */
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SOURCES = [
  { label: "package.json", path: "package.json" },
  { label: "src-tauri/tauri.conf.json", path: "src-tauri/tauri.conf.json" },
  { label: "src-tauri/Cargo.toml", path: "src-tauri/Cargo.toml" },
  { label: "src-tauri/Cargo.lock", path: "src-tauri/Cargo.lock" },
];

/** 读 package.json 的顶层 version */
function readPackageVersion(text, path) {
  const pkg = JSON.parse(text);
  if (typeof pkg.version !== "string" || pkg.version.length === 0) {
    throw new Error(`${path} 缺少顶层 "version" 字段`);
  }
  return pkg.version;
}

/** 读 tauri.conf.json 的顶层 version（应用版本，不是 bundle.identifier） */
function readTauriVersion(text, path) {
  const conf = JSON.parse(text);
  if (typeof conf.version !== "string" || conf.version.length === 0) {
    throw new Error(`${path} 缺少顶层 "version" 字段`);
  }
  return conf.version;
}

/**
 * 读 Cargo.toml 的 [package].version。
 * 只取 [package] 段内的 version，避免将来引入 [workspace.package] 或
 * 其它带 version 的表时误取。
 */
function readCargoTomlVersion(text, path) {
  const lines = text.split(/\r?\n/);
  let section = "";
  for (const line of lines) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line);
    if (header) {
      section = header[1].trim();
      continue;
    }
    if (section !== "package") continue;
    const version = /^\s*version\s*=\s*"([^"]+)"\s*$/.exec(line);
    if (version) return version[1];
  }
  throw new Error(`${path} 的 [package] 段里找不到 version`);
}

/**
 * 读 Cargo.lock 里 name = "ppt-agent" 那一段的 version。
 * Cargo.lock 是 [[package]] 块序列，必须按块解析而不是全文 grep，
 * 否则会命中其它依赖的 version。
 */
function readCargoLockVersion(text, path, crateName = "ppt-agent") {
  const blocks = text.split(/^\[\[package\]\]\s*$/m).slice(1);
  for (const block of blocks) {
    const name = /^name\s*=\s*"([^"]+)"\s*$/m.exec(block);
    if (!name || name[1] !== crateName) continue;
    const version = /^version\s*=\s*"([^"]+)"\s*$/m.exec(block);
    if (version) return version[1];
    throw new Error(`${path} 中 ${crateName} 段缺少 version`);
  }
  // Cargo.lock 里没有这个名字，通常意味着 crate 被改名了
  throw new Error(`${path} 中找不到 name = "${crateName}" 的 [[package]] 段`);
}

const READERS = {
  "package.json": readPackageVersion,
  "src-tauri/tauri.conf.json": readTauriVersion,
  "src-tauri/Cargo.toml": readCargoTomlVersion,
  "src-tauri/Cargo.lock": readCargoLockVersion,
};

/** 解析 --tag v0.1.2 / --tag=v0.1.2 / 位置参数 v0.1.2 */
function parseTag(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--tag") return argv[i + 1] ?? "";
    if (arg.startsWith("--tag=")) return arg.slice("--tag=".length);
    if (!arg.startsWith("-")) return arg;
  }
  return null;
}

function main() {
  const tagArg = parseTag(process.argv.slice(2));
  const versions = [];
  const failures = [];

  for (const source of SOURCES) {
    const absolute = resolve(ROOT, source.path);
    let text;
    try {
      text = readFileSync(absolute, "utf8");
    } catch (error) {
      failures.push(`无法读取 ${source.label}：${error.message}`);
      continue;
    }
    try {
      const version = READERS[source.label](text, source.label);
      versions.push({ label: source.label, version });
    } catch (error) {
      failures.push(error.message);
    }
  }

  if (failures.length > 0) {
    for (const message of failures) console.error(`::error::${message}`);
    console.error("版本校验失败：有文件无法读取或缺少 version 字段。");
    process.exit(1);
  }

  const expected = versions[0].version;
  const drifted = versions.filter((entry) => entry.version !== expected);

  const width = Math.max(...versions.map((entry) => entry.label.length));
  console.log("版本号现状：");
  for (const entry of versions) {
    const mark = entry.version === expected ? "ok  " : "DIFF";
    console.log(`  ${mark}  ${entry.label.padEnd(width)}  ${entry.version}`);
  }

  if (drifted.length > 0) {
    const detail = versions
      .map((entry) => `${entry.label}=${entry.version}`)
      .join(" ");
    console.error(
      `::error::版本号不一致，四处必须完全相同：${detail}（基准 package.json=${expected}）`,
    );
    for (const entry of drifted) {
      console.error(
        `  ${entry.label} 是 ${entry.version}，应为 ${expected}`,
      );
    }
    console.error(
      "修复：同步 package.json / src-tauri/tauri.conf.json / src-tauri/Cargo.toml，" +
        "并在 src-tauri 下执行 `cargo update -p ppt-agent --offline` 让 Cargo.lock 跟随。",
    );
    process.exit(1);
  }

  if (tagArg !== null) {
    const tag = tagArg.replace(/^refs\/tags\//, "");
    const tagVersion = tag.replace(/^v/, "");
    if (tag === "") {
      console.error("::error::--tag 传入为空，无法校验 tag 与版本号是否一致。");
      process.exit(1);
    }
    if (tagVersion !== expected) {
      console.error(
        `::error::tag ${tag} 与 package.json 的版本 ${expected} 不一致（期望 tag 为 v${expected}）。`,
      );
      process.exit(1);
    }
    console.log(`tag 匹配：${tag}`);
  }

  console.log(`版本校验通过：${expected}`);
  process.exit(0);
}

main();