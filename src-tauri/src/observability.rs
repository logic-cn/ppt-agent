//! 桌面端可观测性：轻量文件日志、panic 落盘、诊断导出。
//!
//! 设计约束（务必维持）：
//! 1. **不引入重型依赖**：只用 std + 已有的 serde_json，不拉 tracing / log 生态。
//!    日志量级很低（应用事件 + 关键失败），自写 appender 足够。
//! 2. **不阻塞主流程**：写日志失败一律忽略（日志不能成为新的崩溃源）。
//! 3. **不泄露密钥**：诊断导出必须脱敏，且脱敏在生成报告的最后一步统一执行，
//!    而不是依赖每个调用点自觉。
//!
//! 为什么需要这个模块：release 版 Windows 是 GUI 子系统（`main.rs` 的
//! `windows_subsystem = "windows"`），stderr 无处可去；用户报「打不开 / 白屏 /
//! 模型加载失败」时，团队此前手上没有任何现场证据。

use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

/// app.log 单文件上限：2 MB
const APP_LOG_MAX_BYTES: u64 = 2 * 1024 * 1024;
/// app.log 历史保留份数（app.log.1 / .2 / .3）
const APP_LOG_KEEP: u32 = 3;
/// 诊断报告里每份日志最多带多少行
const DIAGNOSTIC_TAIL_LINES: usize = 400;

const APP_LOG: &str = "app.log";
const CRASH_LOG: &str = "crash.log";

/// 日志目录：在 `setup()` 里初始化一次。未初始化时所有日志调用静默降级为 no-op
/// （headless bin / 单元测试不会因此 panic）。
static LOG_DIR: OnceLock<PathBuf> = OnceLock::new();
/// 串行化写入，避免多线程交错撕裂行
static WRITE_LOCK: Mutex<()> = Mutex::new(());

// ---------------------------------------------------------------------------
// 时间格式化（无 chrono 依赖）
// ---------------------------------------------------------------------------

/// 把 `SystemTime` 格式化为 `YYYY-MM-DDTHH:MM:SSZ`（UTC）。
fn format_timestamp(t: SystemTime) -> String {
    let secs = t
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let (h, mi, s) = (rem / 3600, (rem % 3600) / 60, rem % 60);
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z")
}

/// 由「1970-01-01 起的天数」反推公历日期（Howard Hinnant 的 civil_from_days）。
fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

fn now_stamp() -> String {
    format_timestamp(SystemTime::now())
}

// ---------------------------------------------------------------------------
// 轻量 appender + 轮转
// ---------------------------------------------------------------------------

/// 轮转：文件超过上限就 app.log → .1 → .2 → .3，超出 KEEP 的丢弃。
/// 返回是否真的发生了轮转（测试用）。
fn rotate_if_needed(dir: &Path, file_name: &str) -> bool {
    let path = dir.join(file_name);
    let too_big = fs::metadata(&path)
        .map(|m| m.len() > APP_LOG_MAX_BYTES)
        .unwrap_or(false);
    if !too_big {
        return false;
    }
    // 丢弃最旧的一份，其余整体后移一位
    let _ = fs::remove_file(dir.join(format!("{file_name}.{APP_LOG_KEEP}")));
    for i in (1..APP_LOG_KEEP).rev() {
        let from = dir.join(format!("{file_name}.{i}"));
        let to = dir.join(format!("{file_name}.{}", i + 1));
        if from.exists() {
            let _ = fs::rename(&from, &to);
        }
    }
    let _ = fs::rename(&path, dir.join(format!("{file_name}.1")));
    true
}

/// 追加一行（自动带时间戳与换行）。目录不存在时按需创建。
/// 写失败只返回 Err 供测试断言，调用方（`log_info` / `log_error`）会忽略。
fn append_line(dir: &Path, file_name: &str, line: &str) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    {
        let _guard = WRITE_LOCK.lock();
        rotate_if_needed(dir, file_name);
    }
    let path = dir.join(file_name);
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)?;
    let stamped = format!("{} {}\n", now_stamp(), line);
    file.write_all(stamped.as_bytes())?;
    Ok(())
}

/// 初始化日志目录。重复调用只有第一次生效。
pub fn init(dir: PathBuf) {
    // 目录建不出来也不致命：后续写入会各自失败并降级为 no-op
    let _ = fs::create_dir_all(&dir);
    let _ = LOG_DIR.set(dir);
}

fn log_at(level: &str, msg: &str) {
    // 未初始化（headless / 测试）时只走 stderr，不写盘
    match LOG_DIR.get() {
        Some(dir) => {
            let _ = append_line(dir, APP_LOG, &format!("[{level}] {msg}"));
        }
        None => eprintln!("[{level}] {msg}"),
    }
}

/// 记录一条普通事件。
pub fn log_info(msg: &str) {
    log_at("INFO", msg);
}

/// 记录一条失败。所有「用户会看到报错」的路径都应该调用它。
pub fn log_error(msg: &str) {
    log_at("ERROR", msg);
}

// ---------------------------------------------------------------------------
// panic hook
// ---------------------------------------------------------------------------

/// 安装 panic hook：把 panic 信息 + 位置写入 `logs/crash.log`。
///
/// **保留原 hook**：它负责 stderr 输出（debug 下仍要看得到），我们只是链路上一层。
pub fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_else(|| "unknown".to_string());
        // payload 常见是 &str 或 String，其余类型只能给占位
        let message = if let Some(s) = info.payload().downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "<non-string panic payload>".to_string()
        };

        let entry = format!(
            "PANIC app={} os={}/{} at={} message={}",
            env!("CARGO_PKG_VERSION"),
            std::env::consts::OS,
            std::env::consts::ARCH,
            location,
            message
        );

        if let Some(dir) = LOG_DIR.get() {
            let _ = append_line(dir, CRASH_LOG, &entry);
            // 同时在 app.log 留一条，便于只导出 app.log 时也能看到崩溃
            let _ = append_line(dir, APP_LOG, &format!("[ERROR] {entry}"));
        }

        // 交回原 hook（stderr / 系统默认行为）
        previous(info);
    }));
}

// ---------------------------------------------------------------------------
// 脱敏
// ---------------------------------------------------------------------------

/// 敏感字段名的小写集合：命中即把值替换为 `***`。
fn is_sensitive_key(key: &str) -> bool {
    let k = key.to_ascii_lowercase();
    // apiKey / apikey / api_key / x-api-key
    k.contains("apikey")
        || k.contains("api_key")
        || k.contains("token")
        || k.contains("secret")
        || k.contains("password")
        || k.contains("passwd")
        || k.contains("credential")
        || k == "authorization"
}

/// 递归把 JSON 里敏感字段的值替换成 `***`。
fn redact_json(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            for (key, val) in map.iter_mut() {
                if is_sensitive_key(key) {
                    // 保留「有没有配」这个信息量，但绝不保留内容
                    match val {
                        serde_json::Value::String(s) if s.is_empty() => {}
                        serde_json::Value::Null => {}
                        _ => *val = serde_json::Value::String("***".to_string()),
                    }
                } else {
                    redact_json(val);
                }
            }
        }
        serde_json::Value::Array(items) => {
            for item in items.iter_mut() {
                redact_json(item);
            }
        }
        _ => {}
    }
}

/// 对任意文本做兜底脱敏。这是最后一道防线：即使某个调用点忘了脱敏
/// （例如 `http_proxy` 会把被拒的原始 URL 写进日志，而 URL 查询串里可能带
/// `?api_key=...`），也不会把密钥写进诊断包。
///
/// 覆盖四类形态：
/// 1. `Bearer <token>`
/// 2. `sk-` 开头的密钥字面量（OpenAI 风格）
/// 3. `?api_key=xxx` / `&token=xxx` 这类查询串或 `key=value` 键值对
/// 4. JSON 里的 `"apiKey": "xxx"`
fn scrub_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());

    for line in text.split_inclusive('\n') {
        let mut owned = line.to_string();

        // 1) `Bearer <token>`（HTTP 头常见形态）
        //    先归一成 `Bearer ***`，随后文档提到的 kv 脱敏会因为键名 `authorization`
        //    再处理一次；这里把结果记下来，最后统一还原成可读形态。
        let had_bearer = owned.contains("Bearer ");
        if let Some(idx) = owned.find("Bearer ") {
            let after = idx + "Bearer ".len();
            let rest = &owned[after..];
            let end = rest
                .find(|c: char| c.is_whitespace() || c == '"' || c == ',')
                .unwrap_or(rest.len());
            if end > 0 {
                owned.replace_range(after..after + end, "***");
            }
        }

        // 2) `sk-` 开头的密钥字面量（也覆盖 sk-proj- 等变体）
        let mut search_from = 0usize;
        while let Some(rel) = owned[search_from..].find("sk-") {
            let start = search_from + rel;
            let after = start + 3;
            let end = owned[after..]
                .find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_'))
                .map(|i| after + i)
                .unwrap_or(owned.len());
            if end > after {
                owned.replace_range(after..end, "***");
            }
            search_from = after;
            if search_from >= owned.len() {
                break;
            }
        }

        // 3) 键值对形态：`api_key=xxx`、`token: xxx`、`"apiKey": "xxx"`
        //    只在「敏感键名后紧跟分隔符」时替换，避免误伤普通文本。
        owned = redact_key_value_pairs(&owned);

        // 还原 Bearer 的可读形态：kv 脱敏可能把 `Bearer` 这个词当值再吃一次，
        // 变成 `Authorization: *** ***`。安全上无害，但诊断可读性差。
        if had_bearer && !owned.contains("Bearer") {
            if let Some(idx) = owned.find("*** ***") {
                owned.replace_range(idx..idx + "*** ***".len(), "Bearer ***");
            }
        }

        out.push_str(&owned);
    }
    out
}

/// 敏感键名（文本形态，小写比较）。
///
/// 顺序无关紧要：匹配时按**文本位置**取最左命中（见 `redact_key_value_pairs`）。
const TEXT_SENSITIVE_KEYS: &[&str] = &[
    "x-api-key",
    "api_key",
    "apikey",
    "api-key",
    "access_token",
    "refresh_token",
    "token",
    "secret",
    "password",
    "passwd",
    "authorization",
    // 裸 `key=`：不少 provider / 代理会在查询串用这种简写。
    // 边界检查保证不会命中 `monkey=`、`keyboard` 这类词。
    "key",
];

/// 把文本里 `key<sep>value` 形态的走敏感值替换成 `***`。
///
/// `sep` 接受 `=` `:` 以及 `": "` 这种 JSON 写法；值终止于空白、引号、`&`、`,`。
fn redact_key_value_pairs(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let lower = line.to_ascii_lowercase();
    let bytes = line.as_bytes();
    let mut i = 0usize;

    while i < bytes.len() {
        // 在所有敏感键名里选**文本位置最靠左**的那个（同位置取更长的）。
        // 必须按位置而不是按键名列表顺序：否则 `password=SECRETPW9` 会先匹配到
        // 值里的 "secret"，把 `SECRET` 当成键名原样保留，真正的值反而没被清掉。
        let mut hit: Option<(usize, usize)> = None; // (键起点, 键结束)
        for key in TEXT_SENSITIVE_KEYS {
            let mut from = i;
            while let Some(rel) = lower[from..].find(key) {
                let start = from + rel;
                let end = start + key.len();
                // 键的前一个字符不能是字母数字（避免匹配到 xxxapi_keyyyy 中间）
                let boundary_ok = start == 0
                    || !line[..start]
                        .chars()
                        .next_back()
                        .map(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
                        .unwrap_or(false);
                // 键名**后面**必须紧跟分隔符（可带空白引号），才算「键值对」。
                // 否则 `keyboard layout`、`the key is missing` 这类正常文本会被
                // 误当成键名而遭脱敏，反而毁掉诊断可读性。
                let value_follows = {
                    let rest = line[end..].trim_start_matches([' ', '\t', '"', '\'']);
                    rest.starts_with('=') || rest.starts_with(':')
                };
                if boundary_ok && value_follows {
                    // 更靠左优先；同起点取更长的键名
                    hit = match hit {
                        Some((best_start, best_end))
                            if best_start < start || (best_start == start && best_end >= end) =>
                        {
                            Some((best_start, best_end))
                        }
                        _ => Some((start, end)),
                    };
                    break;
                }
                from = end;
                if from >= lower.len() {
                    break;
                }
            }
        }

        let Some((_, key_end)) = hit else {
            out.push_str(&line[i..]);
            return out;
        };

        // 键名原样保留
        out.push_str(&line[i..key_end]);

        // 跳过分隔符与空白引号（最多 6 个字符：处理 `": "`）
        let mut j = key_end;
        let mut skipped = 0;
        while j < bytes.len() && skipped < 6 {
            let ch = line[j..].chars().next().unwrap_or(' ');
            if ch == '=' || ch == ':' || ch == ' ' || ch == '"' || ch == '\'' {
                j += ch.len_utf8();
                skipped += 1;
                // 遇到真正的分隔符就认为值从这里开始
                if ch == '=' || ch == ':' {
                    continue;
                }
            } else {
                break;
            }
        }

        // 值的结束位置
        let mut k = j;
        while k < bytes.len() {
            let ch = line[k..].chars().next().unwrap_or(' ');
            if ch.is_whitespace() || ch == '"' || ch == '\'' || ch == '&' || ch == ',' || ch == '}'
            {
                break;
            }
            k += ch.len_utf8();
        }

        if k > j {
            // 保留分隔符区段，值替换成 ***
            out.push_str(&line[key_end..j]);
            out.push_str("***");
            i = k;
        } else {
            // 没有值（例如只是出现 "token" 这个词），原样推进
            out.push_str(&line[key_end..j]);
            i = j.max(key_end);
        }
    }
    out
}

// ---------------------------------------------------------------------------
// 诊断导出
// ---------------------------------------------------------------------------

/// 读取文件尾部最多 `max_lines` 行。文件不存在返回空字符串。
fn tail_lines(path: &Path, max_lines: usize) -> String {
    let mut file = match fs::File::open(path) {
        Ok(f) => f,
        Err(_) => return String::new(),
    };
    // 单文件已被轮转限制在 2 MB 内，整读即可
    let mut buf = String::new();
    let _ = file.read_to_string(&mut buf);
    let lines: Vec<&str> = buf.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}

/// 读取 settings.json 并脱敏后做摘要。只取「配了什么」而非「值是什么」。
fn settings_summary(data_dir: &Path) -> String {
    let path = data_dir.join("settings.json");
    let raw = match fs::read_to_string(&path) {
        Ok(s) => s,
        Err(_) => return "settings.json: 不存在或不可读\n".to_string(),
    };

    match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(mut value) => {
            redact_json(&mut value);

            let mut summary = String::new();
            summary.push_str("settings.json（已脱敏）:\n");

            // provider 列表：只报 id 与是否配了 key，不输出 key 本身
            if let Some(providers) = value.get("providers").and_then(|p| p.as_object()) {
                summary.push_str(&format!("  providers ({} 个):\n", providers.len()));
                for id in providers.keys() {
                    let configured = providers
                        .get(id)
                        .and_then(|p| p.get("apiKey"))
                        .and_then(|k| k.as_str())
                        .map(|s| s == "***")
                        .unwrap_or(false);
                    summary.push_str(&format!(
                        "    - {id}: apiKey {}\n",
                        if configured {
                            "已配置（***）"
                        } else {
                            "未配置"
                        }
                    ));
                }
            }

            // 其余顶层字段只列 key，避免把任意内容带进诊断包
            let top_keys: Vec<String> = value
                .as_object()
                .map(|o| o.keys().cloned().collect())
                .unwrap_or_default();
            summary.push_str(&format!("  顶层字段: {}\n", top_keys.join(", ")));
            summary
        }
        Err(e) => format!("settings.json 解析失败（{e}），已跳过内容\n"),
    }
}

/// 组装诊断报告。拆成纯函数便于单测（尤其脱敏行为）。
pub fn build_diagnostics_report(
    app_version: &str,
    tauri_version: &str,
    data_dir: &Path,
    log_dir: &Path,
) -> String {
    let mut out = String::new();
    out.push_str("=== PPT Agent 诊断报告 ===\n");
    out.push_str(&format!("生成时间: {}\n", now_stamp()));
    out.push_str(&format!("应用版本: {app_version}\n"));
    out.push_str(&format!("Tauri 版本: {tauri_version}\n"));
    out.push_str(&format!(
        "系统: {} / {}\n",
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
    out.push_str(&format!("数据目录: {}\n", data_dir.display()));
    out.push_str(&format!("日志目录: {}\n", log_dir.display()));
    out.push('\n');

    out.push_str("=== 配置摘要 ===\n");
    out.push_str(&settings_summary(data_dir));
    out.push('\n');

    out.push_str(&format!(
        "=== 最近 app.log（末尾 {DIAGNOSTIC_TAIL_LINES} 行）===\n"
    ));
    let app = tail_lines(&log_dir.join(APP_LOG), DIAGNOSTIC_TAIL_LINES);
    out.push_str(if app.is_empty() { "(空)\n" } else { &app });
    out.push('\n');

    out.push_str(&format!(
        "=== 最近 crash.log（末尾 {DIAGNOSTIC_TAIL_LINES} 行）===\n"
    ));
    let crash = tail_lines(&log_dir.join(CRASH_LOG), DIAGNOSTIC_TAIL_LINES);
    out.push_str(if crash.is_empty() { "(空)\n" } else { &crash });
    out.push('\n');

    out.push_str("=== 报告结束 ===\n");

    // 最后统一兜底脱敏：不依赖上面每个分支都记得处理
    scrub_text(&out)
}

/// 导出诊断信息到用户选择的路径。返回实际写入的路径。
#[tauri::command]
pub async fn export_diagnostics(app: tauri::AppHandle) -> Result<String, String> {
    use tauri::Manager;
    use tauri_plugin_dialog::DialogExt;

    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录: {e}"))?;
    let log_dir = LOG_DIR
        .get()
        .cloned()
        .unwrap_or_else(|| data_dir.join("logs"));
    let app_version = app.package_info().version.to_string();
    let tauri_version = tauri::VERSION.to_string();

    let report = build_diagnostics_report(&app_version, &tauri_version, &data_dir, &log_dir);

    let default_name = format!(
        "ppt-agent-diagnostics-{}.txt",
        now_stamp().replace(':', "-")
    );

    // 保存对话框必须离开主线程（插件文档明确其为阻塞调用）
    let dialog_app = app.clone();
    let chosen = tauri::async_runtime::spawn_blocking(move || {
        dialog_app
            .dialog()
            .file()
            .set_file_name(&default_name)
            .add_filter("文本文件", &["txt"])
            .blocking_save_file()
    })
    .await
    .map_err(|e| format!("打开保存对话框失败: {e}"))?;

    let Some(target) = chosen else {
        return Err("已取消诊断导出".to_string());
    };

    let path = target
        .into_path()
        .map_err(|e| format!("保存路径无效: {e}"))?;

    fs::write(&path, report.as_bytes()).map_err(|e| format!("写入诊断文件失败: {e}"))?;

    // 路径可能含用户名，只记录到日志（不回传前端弹窗以外的地方）
    log_info(&format!("诊断报告已导出: {}", path.display()));
    Ok(path.to_string_lossy().into_owned())
}

// ---------------------------------------------------------------------------
// 测试
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ppt-agent-test-{tag}-{nanos}"));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn timestamp_formats_epoch_and_known_date() {
        assert_eq!(format_timestamp(UNIX_EPOCH), "1970-01-01T00:00:00Z");
        // 2026-11-10T03:44:01Z == 1794282241（用 `date -u -r 1794282241` 核对）
        let t = UNIX_EPOCH + std::time::Duration::from_secs(1_794_282_241);
        assert_eq!(format_timestamp(t), "2026-11-10T03:44:01Z");
        // 闰日：2024-02-29T00:00:00Z == 1709164800
        let leap = UNIX_EPOCH + std::time::Duration::from_secs(1_709_164_800);
        assert_eq!(format_timestamp(leap), "2024-02-29T00:00:00Z");
    }

    #[test]
    fn append_line_creates_dir_and_appends() {
        let dir = temp_dir("append").join("logs");
        append_line(&dir, APP_LOG, "[INFO] first").unwrap();
        append_line(&dir, APP_LOG, "[ERROR] second").unwrap();
        let content = fs::read_to_string(dir.join(APP_LOG)).unwrap();
        assert_eq!(content.lines().count(), 2);
        assert!(content.contains("[INFO] first"));
        assert!(content.contains("[ERROR] second"));
    }

    #[test]
    fn rotate_moves_old_and_keeps_three() {
        let dir = temp_dir("rotate");
        // 造一个超过上限的文件
        let big = vec![b'x'; (APP_LOG_MAX_BYTES + 1) as usize];
        fs::write(dir.join(APP_LOG), &big).unwrap();

        assert!(rotate_if_needed(&dir, APP_LOG));
        assert!(!dir.join(APP_LOG).exists(), "超限文件应被移走");
        assert!(dir.join("app.log.1").exists());

        // 再连续轮转，最多保留 .1/.2/.3
        for _ in 0..5 {
            fs::write(dir.join(APP_LOG), &big).unwrap();
            rotate_if_needed(&dir, APP_LOG);
        }
        assert!(dir.join("app.log.1").exists());
        assert!(dir.join("app.log.2").exists());
        assert!(dir.join("app.log.3").exists());
        assert!(!dir.join("app.log.4").exists(), "不应超过保留份数");
    }

    #[test]
    fn rotate_noop_when_small() {
        let dir = temp_dir("rotate-small");
        fs::write(dir.join(APP_LOG), b"small").unwrap();
        assert!(!rotate_if_needed(&dir, APP_LOG));
        assert!(dir.join(APP_LOG).exists());
    }

    #[test]
    fn redact_json_removes_api_keys_recursively() {
        let raw = r#"{
            "providers": {
                "openai": {"apiKey": "sk-secret-value", "model": "gpt-4"},
                "qwen": {"apiKey": ""}
            },
            "pexelsApiKey": "real-key",
            "tavilyApiKey": null,
            "theme": "dark"
        }"#;
        let mut value: serde_json::Value = serde_json::from_str(raw).unwrap();
        redact_json(&mut value);

        assert_eq!(value["providers"]["openai"]["apiKey"], "***");
        assert_eq!(value["providers"]["qwen"]["apiKey"], "", "空值保持空");
        assert_eq!(value["pexelsApiKey"], "***");
        assert!(value["tavilyApiKey"].is_null(), "null 不应变成 ***");
        // 非敏感字段必须原样保留
        assert_eq!(value["providers"]["openai"]["model"], "gpt-4");
        assert_eq!(value["theme"], "dark");

        let rendered = value.to_string();
        assert!(!rendered.contains("sk-secret-value"));
        assert!(!rendered.contains("real-key"));
    }

    #[test]
    fn scrub_text_kills_bearer_and_sk_tokens() {
        let text = "Authorization: Bearer abc123def456\nkey=sk-proj-AAAbbbCCC123 done\n";
        let out = scrub_text(text);
        assert!(!out.contains("abc123def456"));
        assert!(!out.contains("AAAbbbCCC123"));
        // 两处都必须是脱敏标记：`Bearer ***` 保留认证方案便于阅读；
        // `key=` 的值整段被 kv 脱敏吃掉（比只替换 sk- 前缀更严格）。
        assert!(out.contains("Bearer ***"), "实际输出:\n{out}");
        assert!(out.contains("key=***"), "实际输出:\n{out}");
    }

    /// 回归测试：此前 `scrub_text` 只认 `Bearer` 与 `sk-` 前缀，
    /// 导致「非 sk- 前缀的密钥」（智谱 / 通义等国产 provider）以及
    /// URL 查询串里的密钥会原样进入诊断报告。这是通过对抗性探针发现的真实缺口。
    #[test]
    fn scrub_text_kills_keys_in_url_query_and_kv_pairs() {
        // http_proxy 会把被拒的原始 URL 写进日志，查询串里可能带密钥
        let text = concat!(
            "[ERROR] http_proxy 拒绝目标 https://api.example.com/v1?api_key=abc123SECRET456&x=1: 拒绝访问内网\n",
            "[ERROR] request failed token=ZHIPUKEY998877\n",
            "[ERROR] header x-api-key: QWENKEY556677\n",
            "[ERROR] json {\"apiKey\": \"RAWKEY112233\"}\n",
        );
        let out = scrub_text(text);

        for leaked in [
            "abc123SECRET456",
            "ZHIPUKEY998877",
            "QWENKEY556677",
            "RAWKEY112233",
        ] {
            assert!(
                !out.contains(leaked),
                "密钥 {leaked} 泄漏进脱敏结果:\n{out}"
            );
        }
        assert!(out.contains("***"));
        // 非敏感部分必须保留，否则诊断报告失去价值
        assert!(out.contains("http_proxy 拒绝目标"));
        assert!(out.contains("api.example.com"));
    }

    #[test]
    fn scrub_text_does_not_mangle_ordinary_text() {
        // 脱敏不能把正常诊断信息也吃掉，否则报告没法用。
        // 这里覆盖几个曾真实误伤的形态：`keyboard` 里的 key、裸词 key。
        let text = concat!(
            "应用启动 app=0.1.2 os=macos arch=aarch64\n",
            "模型加载失败: out of memory\n",
            "keyboard layout changed\n",
            "the key is missing\n",
            "monkey=banana hotkey=Ctrl+C\n",
        );
        assert_eq!(scrub_text(text), text, "普通文本不应被脱敏改写");
    }

    /// 回归：值里出现 `SECRET` 字样时，不能因为「先匹配到 secret」就漏掉真正的键值。
    /// 早期实现按敏感键名列表顺序匹配（而非文本位置），`password=SECRETPW9` 会被
    /// 处理成 `password=SECRET***` —— 前缀泄漏。
    #[test]
    fn scrub_text_handles_key_names_inside_values() {
        let out = scrub_text("login password=SECRETPW9 failed");
        assert!(!out.contains("SECRET"), "值里的 SECRET 前缀泄漏: {out}");
        assert!(out.contains("password=***"), "实际输出: {out}");
    }

    #[test]
    fn diagnostics_report_has_no_secrets() {
        let data_dir = temp_dir("diag-data");
        let log_dir = data_dir.join("logs");
        fs::create_dir_all(&log_dir).unwrap();

        // 模拟旧版残留的明文 settings.json
        fs::write(
            data_dir.join("settings.json"),
            r#"{"providers":{"openai":{"apiKey":"sk-live-DEADBEEF","model":"gpt-4"}},"pexelsApiKey":"pexels-SECRET"}"#,
        )
        .unwrap();
        append_line(
            &log_dir,
            APP_LOG,
            "[ERROR] request failed with Authorization: Bearer TOPSECRETTOKEN",
        )
        .unwrap();
        append_line(&log_dir, CRASH_LOG, "PANIC message=boom").unwrap();

        let report = build_diagnostics_report("0.1.2", "2.x", &data_dir, &log_dir);

        // 关键断言：任何密钥字面量都不得出现在报告里
        assert!(
            !report.contains("sk-live-DEADBEEF"),
            "apiKey 泄漏进诊断报告"
        );
        assert!(!report.contains("pexels-SECRET"), "pexels key 泄漏");
        assert!(!report.contains("TOPSECRETTOKEN"), "Bearer token 泄漏");
        // 且应当带上脱敏标记与关键上下文
        assert!(report.contains("***"));
        assert!(report.contains("应用版本: 0.1.2"));
        assert!(report.contains("PANIC message=boom"));
    }

    #[test]
    fn tail_lines_limits_output() {
        let dir = temp_dir("tail");
        let content: String = (0..100).map(|i| format!("line-{i}\n")).collect();
        fs::write(dir.join(APP_LOG), content).unwrap();
        let tail = tail_lines(&dir.join(APP_LOG), 10);
        assert_eq!(tail.lines().count(), 10);
        assert!(tail.contains("line-99"));
        assert!(!tail.contains("line-88"));
    }

    #[test]
    fn tail_lines_missing_file_is_empty() {
        let dir = temp_dir("tail-missing");
        assert_eq!(tail_lines(&dir.join("nope.log"), 10), "");
    }
}
