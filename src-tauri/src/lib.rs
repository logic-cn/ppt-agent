use tauri::Manager;

pub mod commands;
pub mod observability;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // panic hook 必须最先装：日志目录稍后在 setup 里初始化，
    // 初始化之前的 panic 会走 stderr（原 hook），初始化之后才会落盘。
    observability::install_panic_hook();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(commands::local_llm::LocalLlmState::default())
        .invoke_handler(tauri::generate_handler![
            commands::fs::read_text_file,
            commands::fs::write_text_file,
            commands::fs::write_text_file_scoped,
            commands::fs::write_binary_file,
            commands::fs::write_binary_file_scoped,
            commands::fs::list_directory,
            commands::fs::delete_file,
            commands::fs::app_data_dir,
            commands::secret::secret_get,
            commands::secret::secret_set,
            commands::secret::secret_delete,
            commands::http::http_proxy,
            commands::local_llm::local_llm_load,
            commands::local_llm::local_llm_chat,
            commands::local_llm::local_llm_cancel,
            commands::local_llm::local_llm_unload,
            commands::local_llm::local_llm_status,
            commands::model_manager::model_download,
            commands::model_manager::model_download_cancel,
            commands::model_manager::model_installed,
            commands::model_manager::model_delete,
            observability::export_diagnostics,
        ])
        .setup(|app| {
            // 日志目录放在应用数据目录下，与 decks/settings 同级，便于一起备份/清理
            match app.path().app_data_dir() {
                Ok(base) => {
                    let log_dir = base.join("logs");
                    observability::init(log_dir);
                    observability::log_info(&format!(
                        "应用启动 app={} os={}/{} tauri={}",
                        env!("CARGO_PKG_VERSION"),
                        std::env::consts::OS,
                        std::env::consts::ARCH,
                        tauri::VERSION
                    ));
                }
                Err(e) => {
                    // 拿不到数据目录时无法落盘，但仍要留下 stderr 痕迹
                    eprintln!("[ERROR] 无法定位应用数据目录，日志落盘已禁用: {e}");
                }
            }

            #[cfg(debug_assertions)]
            {
                if let Some(window) = app.get_webview_window("main") {
                    window.open_devtools();
                }
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .unwrap_or_else(|e| {
            // 起不来时最需要线索：写盘 + stderr 双通道，然后退出
            observability::log_error(&format!("tauri 应用启动失败: {e}"));
            eprintln!("[ERROR] tauri 应用启动失败: {e}");
            std::process::exit(1);
        });
}
