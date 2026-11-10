use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager};

/// 词法规范化路径：解析 `..`/`.` 组件（目标可能尚不存在，无法用 canonicalize）。
/// 用于把调用方路径与允许根做统一口径的前缀比较。
fn normalize_path(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

/// 读/列/删约束在应用数据目录内：这些命令只服务于本地项目存储
/// （decks/palettes/settings/models），放开等于把用户主目录交给 webview。
fn ensure_within_app_data(app: &AppHandle, path: &str) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法定位应用数据目录: {e}"))?;
    ensure_within_base(&base, path)
}

/// 边界校验的纯函数版本（与 Tauri 解耦，便于单测）。
///
/// 两道检查：
/// 1. **词法检查**：规范化 `..`/`.` 后做组件级前缀比较，拦住 `../../.zshrc` 这类纯路径穿越。
/// 2. **符号链接检查**：词法上在边界内、但路径上某一级是软链到外部的，仍需拒绝。
///    做法是把「目标的最深已存在祖先」与根分别 canonicalize 后再比一次
///    （目标本身可能尚不存在，无法直接 canonicalize）。
fn ensure_within_base(base: &Path, path: &str) -> Result<PathBuf, String> {
    let target = normalize_path(Path::new(path));
    let base_norm = normalize_path(base);

    if !target.starts_with(&base_norm) {
        return Err(format!("路径越出应用数据目录，已拒绝: {path}"));
    }

    // 第二道：解析软链后的真实路径仍然要在真实根之内
    if let (Ok(real_base), Some(real_target)) = (
        fs::canonicalize(&base_norm),
        deepest_existing_ancestor(&target).and_then(|p| fs::canonicalize(p).ok()),
    ) {
        if !real_target.starts_with(&real_base) {
            return Err(format!("路径经符号链接越出应用数据目录，已拒绝: {path}"));
        }
    }

    Ok(target)
}

/// 找到「自身存在」的最深祖先（含自身）。目标可能尚不存在（首次写入），
/// 此时向上退到第一个已存在的目录。
fn deepest_existing_ancestor(target: &Path) -> Option<&Path> {
    let mut cur = Some(target);
    while let Some(p) = cur {
        if p.exists() {
            return Some(p);
        }
        cur = p.parent();
    }
    None
}

/// 读取文本文件（仅限应用数据目录）
#[tauri::command]
pub fn read_text_file(app: AppHandle, path: String) -> Result<String, String> {
    let path = ensure_within_app_data(&app, &path)?;
    fs::read_to_string(&path).map_err(|e| format!("读取文件失败: {}", e))
}

/// 写入二进制文件（原子写：tmp + rename）。
///
/// **路径不受限**：仅供「路径来自系统保存对话框」的场景使用
/// （导出 pptx、项目备份 JSON、诊断导出）。用户已经在对话框里显式授权了目标位置。
///
/// 安全约束：**绝不能**让应用内部持久化（decks/settings/palettes/models）走这个命令——
/// webview 一旦有脚本执行，即可借助它写 `~/.zshrc` / LaunchAgents plist 做持久化 RCE。
/// 内部持久化请改用 [`write_binary_file_scoped`]。
#[tauri::command]
pub fn write_binary_file(path: String, data: Vec<u8>) -> Result<(), String> {
    write_bytes_atomic(&path, &data)
}

/// 写入二进制文件（**强制应用数据目录边界**）。供内部持久化使用。
#[tauri::command]
pub fn write_binary_file_scoped(app: AppHandle, path: String, data: Vec<u8>) -> Result<(), String> {
    let path = ensure_within_app_data(&app, &path)?;
    write_bytes_atomic(&path.to_string_lossy(), &data)
}

/// 写入文本文件（原子写：tmp + rename）。
///
/// **路径不受限**：仅供「路径来自系统保存对话框」的场景使用。
/// 内部持久化请改用 [`write_text_file_scoped`]，原因见 [`write_binary_file`]。
#[tauri::command]
pub fn write_text_file(path: String, content: String) -> Result<(), String> {
    write_text_atomic(&path, &content)
}

/// 写入文本文件（**强制应用数据目录边界**）。供内部持久化使用。
#[tauri::command]
pub fn write_text_file_scoped(app: AppHandle, path: String, content: String) -> Result<(), String> {
    let path = ensure_within_app_data(&app, &path)?;
    write_text_atomic(&path.to_string_lossy(), &content)
}

/// 原子写二进制（tmp + rename）。测试与命令层共用。
fn write_bytes_atomic(path: &str, data: &[u8]) -> Result<(), String> {
    if let Some(parent) = PathBuf::from(path).parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
        }
    }
    let tmp_path = format!("{}.tmp", path);
    fs::write(&tmp_path, data).map_err(|e| format!("写入临时文件失败: {}", e))?;
    fs::rename(&tmp_path, path).map_err(|e| format!("重命名文件失败: {}", e))
}

/// 原子写文本（tmp + rename）。
fn write_text_atomic(path: &str, content: &str) -> Result<(), String> {
    if let Some(parent) = PathBuf::from(path).parent() {
        if !parent.exists() {
            fs::create_dir_all(parent).map_err(|e| format!("创建目录失败: {}", e))?;
        }
    }
    let tmp_path = format!("{}.tmp", path);
    fs::write(&tmp_path, content).map_err(|e| format!("写入临时文件失败: {}", e))?;
    fs::rename(&tmp_path, path).map_err(|e| format!("重命名文件失败: {}", e))
}

/// 删除文件（仅限应用数据目录）
#[tauri::command]
pub fn delete_file(app: AppHandle, path: String) -> Result<(), String> {
    let path = ensure_within_app_data(&app, &path)?;
    fs::remove_file(&path).map_err(|e| format!("删除文件失败: {}", e))
}

/// 列出目录中的文件名（过滤 .json），目录不存在时自动创建（仅限应用数据目录）
#[tauri::command]
pub fn list_directory(app: AppHandle, path: String) -> Result<Vec<String>, String> {
    let path = ensure_within_app_data(&app, &path)?;
    // 目录不存在时自动创建（与 app_data_dir / write_* 行为一致），
    // 避免首次读取 themes/decks 等尚未生成的子目录时报 ENOENT
    if !path.exists() {
        fs::create_dir_all(&path).map_err(|e| format!("创建目录失败: {}", e))?;
    }
    let entries = fs::read_dir(&path).map_err(|e| format!("读取目录失败: {}", e))?;
    let mut files = Vec::new();
    for entry in entries {
        let entry = entry.map_err(|e| format!("读取目录项失败: {}", e))?;
        if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            if let Some(name) = entry.file_name().to_str() {
                files.push(name.to_string());
            }
        }
    }
    Ok(files)
}

/// 获取应用数据目录（用于持久化项目、配置等）
#[tauri::command]
pub fn app_data_dir(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("获取数据目录失败: {}", e))?;
    if !dir.exists() {
        fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {}", e))?;
    }
    dir.to_str()
        .map(|s| s.to_string())
        .ok_or_else(|| "数据目录路径无效".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_resolves_parent_and_curdir() {
        let p = normalize_path(Path::new("/data/app/sub/../decks/./x.json"));
        assert_eq!(p, PathBuf::from("/data/app/decks/x.json"));
        // 越出根的 .. 不会反向逃出盘符/根
        let escaped = normalize_path(Path::new("/data/app/../../etc"));
        assert!(!escaped.starts_with("/data/app"));
    }

    #[test]
    fn normalized_prefix_check_blocks_traversal() {
        let base = normalize_path(Path::new("/data/app"));
        let inside = normalize_path(Path::new("/data/app/decks/a.json"));
        let outside = normalize_path(Path::new("/data/app/../../Users/x/.ssh/id_rsa"));
        assert!(inside.starts_with(&base));
        assert!(!outside.starts_with(&base));
    }

    /// 建一个临时「应用数据目录」用于边界测试
    fn temp_app_data(tag: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ppt-agent-fs-{tag}-{nanos}"));
        let _ = fs::create_dir_all(&dir);
        dir
    }

    #[test]
    fn scoped_allows_paths_inside_app_data() {
        let base = temp_app_data("allow");
        let inside = base.join("decks").join("a.json");
        let result = ensure_within_base(&base, &inside.to_string_lossy());
        assert!(result.is_ok(), "数据目录内的路径应被允许: {result:?}");
        assert_eq!(result.unwrap(), normalize_path(&inside));
    }

    #[test]
    fn scoped_rejects_parent_dir_escape() {
        let base = temp_app_data("escape");
        // 典型攻击：从数据目录往上爬，改写 shell 配置
        let attack = base.join("decks").join("../../../../.zshrc");
        let err =
            ensure_within_base(&base, &attack.to_string_lossy()).expect_err("必须拒绝 ../ 逃逸");
        assert!(
            err.contains("越出应用数据目录"),
            "错误信息应说明越界: {err}"
        );
    }

    #[test]
    fn scoped_rejects_absolute_path_outside_base() {
        let base = temp_app_data("abs-outside");
        // 绝对路径越界：不在 base 前缀下
        let outside = if cfg!(windows) {
            "C:\\Windows\\System32\\drivers\\etc\\hosts"
        } else {
            "/etc/hosts"
        };
        let err = ensure_within_base(&base, outside).expect_err("必须拒绝绝对路径越界");
        assert!(
            err.contains("越出应用数据目录"),
            "错误信息应说明越界: {err}"
        );
    }

    #[test]
    fn scoped_allows_nonexistent_nested_file() {
        let base = temp_app_data("new-file");
        // 首次写入时目标及其父目录都可能不存在，不能因此误判为越界
        let fresh = base.join("palettes").join("custom").join("new.json");
        assert!(!fresh.exists());
        assert!(
            ensure_within_base(&base, &fresh.to_string_lossy()).is_ok(),
            "尚不存在的深层路径在边界内时应放行"
        );
    }

    #[test]
    fn scoped_write_persists_inside_and_rejects_outside() {
        let base = temp_app_data("write-flow");
        let inside = base.join("settings.json");
        write_text_atomic(&inside.to_string_lossy(), "{\"theme\":\"dark\"}")
            .expect("边界内写入应成功");
        assert_eq!(fs::read_to_string(&inside).unwrap(), "{\"theme\":\"dark\"}");

        // 越界路径即使调用原子写本身能成功，也必须先被边界拦住
        let outside = base.join("..").join("escaped.txt");
        assert!(ensure_within_base(&base, &outside.to_string_lossy()).is_err());
    }

    #[test]
    fn scoped_write_allows_arbitrary_path_for_dialog_case() {
        // write_text_atomic 本身不设边界（保留给保存对话框场景），
        // 这条测试确保「不要给所有写入加边界」这个设计意图没被误改。
        let dir = temp_app_data("dialog");
        let target = dir.join("export.pptx.txt");
        write_text_atomic(&target.to_string_lossy(), "x").expect("任意路径应可写");
        assert!(target.exists());
    }

    #[cfg(unix)]
    #[test]
    fn scoped_rejects_symlink_escape() {
        use std::os::unix::fs::symlink;

        let base = temp_app_data("symlink-base");
        let outside = temp_app_data("symlink-outside");
        // 在边界内造一个指向外部的软链目录
        let link = base.join("evil");
        symlink(&outside, &link).expect("创建软链失败");

        let target = link.join("pwned.txt");
        let err = ensure_within_base(&base, &target.to_string_lossy())
            .expect_err("必须拒绝经符号链接的越界写入");
        assert!(err.contains("符号链接"), "错误信息应说明软链越界: {err}");
    }
}
