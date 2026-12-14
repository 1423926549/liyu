mod db;

use db::{
    decode_base64, load_app_settings, save_app_settings, save_bytes_to_dir, AppSettings,
    LocalContact, LocalConversation, LocalDbManager, LocalGroup, LocalMessage, SearchMessageHit,
    StorageStats,
};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, UserAttentionType, WindowEvent};

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
fn show_and_focus_window(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, tooltip: String) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn request_window_attention(app: AppHandle, critical: bool) {
    if let Some(win) = app.get_webview_window("main") {
        let kind = if critical {
            UserAttentionType::Critical
        } else {
            UserAttentionType::Informational
        };
        let _ = win.request_user_attention(Some(kind));
    }
}

#[tauri::command]
fn is_window_focused_and_visible(app: AppHandle) -> bool {
    let Some(win) = app.get_webview_window("main") else {
        return false;
    };
    let visible = win.is_visible().unwrap_or(false);
    let focused = win.is_focused().unwrap_or(false);
    let minimized = win.is_minimized().unwrap_or(false);
    visible && focused && !minimized
}

fn resolve_settings(app: &AppHandle) -> Result<(PathBuf, Option<PathBuf>, AppSettings), String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?;
    let download_dir = app.path().download_dir().ok();
    let settings = load_app_settings(&app_data_dir, download_dir.as_deref())?;
    Ok((app_data_dir, download_dir, settings))
}

#[tauri::command]
fn open_user_db(
    app: AppHandle,
    state: State<'_, LocalDbManager>,
    user_id: String,
) -> Result<String, String> {
    let (_, _, settings) = resolve_settings(&app)?;
    state.open_for_user(&PathBuf::from(&settings.chat_data_dir), &user_id)
}

#[tauri::command]
fn close_user_db(state: State<'_, LocalDbManager>) -> Result<(), String> {
    state.close()
}

#[tauri::command]
fn get_app_settings(app: AppHandle) -> Result<AppSettings, String> {
    let (_, _, settings) = resolve_settings(&app)?;
    Ok(settings)
}

#[tauri::command]
fn update_app_settings(
    app: AppHandle,
    state: State<'_, LocalDbManager>,
    chat_data_dir: String,
    file_storage_dir: String,
    current_user_id: Option<String>,
) -> Result<AppSettings, String> {
    let chat_trimmed = chat_data_dir.trim();
    let file_trimmed = file_storage_dir.trim();
    if chat_trimmed.is_empty() || file_trimmed.is_empty() {
        return Err("存储路径不能为空".to_string());
    }

    let chat_path = PathBuf::from(chat_trimmed);
    let file_path = PathBuf::from(file_trimmed);
    fs::create_dir_all(&chat_path).map_err(|e| format!("无法创建聊天记录存储目录: {e}"))?;
    fs::create_dir_all(&file_path).map_err(|e| format!("无法创建文件存储目录: {e}"))?;

    let (app_data_dir, _, prev_settings) = resolve_settings(&app)?;
    let next = AppSettings {
        chat_data_dir: chat_path.to_string_lossy().to_string(),
        file_storage_dir: file_path.to_string_lossy().to_string(),
    };

    if prev_settings.chat_data_dir != next.chat_data_dir {
        if let Some(uid) = current_user_id.as_deref().filter(|s| !s.is_empty()) {
            if let Ok(Some(old_db_path)) = state.current_db_path() {
                let _ = state.close();
                let safe_id: String = uid
                    .chars()
                    .map(|c| {
                        if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                            c
                        } else {
                            '_'
                        }
                    })
                    .collect();
                let new_user_dir = chat_path.join(safe_id);
                let _ = fs::create_dir_all(&new_user_dir);
                let new_db_path = new_user_dir.join("wechat_local.db");
                if old_db_path.exists() && !new_db_path.exists() {
                    let _ = fs::copy(&old_db_path, &new_db_path);
                }
                let _ = state.open_for_user(&chat_path, uid);
            }
        }
    }

    save_app_settings(&app_data_dir, &next)?;
    Ok(next)
}

#[tauri::command]
fn reset_app_settings(
    app: AppHandle,
    state: State<'_, LocalDbManager>,
    current_user_id: Option<String>,
) -> Result<AppSettings, String> {
    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app_data_dir: {e}"))?;
    let download_dir = app.path().download_dir().ok();
    let defaults = db::default_app_settings(&app_data_dir, download_dir.as_deref());
    update_app_settings(
        app,
        state,
        defaults.chat_data_dir,
        defaults.file_storage_dir,
        current_user_id,
    )
}

#[tauri::command]
fn open_directory(dir_path: String) -> Result<(), String> {
    let trimmed = dir_path.trim();
    if trimmed.is_empty() {
        return Err("目录路径为空".to_string());
    }
    let path = PathBuf::from(trimmed);
    fs::create_dir_all(&path).map_err(|e| format!("无法打开目录: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法启动资源管理器: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法打开目录: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn save_file_to_storage(
    app: AppHandle,
    file_name: String,
    data_base64: String,
) -> Result<String, String> {
    let (_, _, settings) = resolve_settings(&app)?;
    let bytes = decode_base64(&data_base64)?;
    save_bytes_to_dir(&PathBuf::from(settings.file_storage_dir), &file_name, &bytes)
}

#[tauri::command]
fn get_sync_key(state: State<'_, LocalDbManager>) -> Result<i64, String> {
    state.get_sync_key()
}

#[tauri::command]
fn set_sync_key(state: State<'_, LocalDbManager>, sync_key: i64) -> Result<(), String> {
    state.set_sync_key(sync_key)
}

#[tauri::command]
fn upsert_conversation(
    state: State<'_, LocalDbManager>,
    conv: LocalConversation,
) -> Result<(), String> {
    state.upsert_conversation(conv)
}

#[tauri::command]
fn list_conversations(state: State<'_, LocalDbManager>) -> Result<Vec<LocalConversation>, String> {
    state.list_conversations()
}

#[tauri::command]
fn clear_unread(state: State<'_, LocalDbManager>, conv_id: String) -> Result<(), String> {
    state.clear_unread(&conv_id)
}

#[tauri::command]
fn insert_or_update_message(
    state: State<'_, LocalDbManager>,
    msg: LocalMessage,
    conv_title: Option<String>,
    conv_avatar_color: Option<String>,
    increment_unread: bool,
) -> Result<bool, String> {
    state.insert_or_update_message(msg, conv_title, conv_avatar_color, increment_unread)
}

#[tauri::command]
fn get_messages(
    state: State<'_, LocalDbManager>,
    conv_id: String,
    before_ts: Option<i64>,
    limit: i64,
) -> Result<Vec<LocalMessage>, String> {
    state.get_messages(&conv_id, before_ts, limit)
}

#[tauri::command]
fn update_message_ack(
    state: State<'_, LocalDbManager>,
    client_msg_id: String,
    server_msg_id: Option<String>,
    status: String,
    created_at: Option<i64>,
) -> Result<(), String> {
    state.update_message_ack(&client_msg_id, server_msg_id, &status, created_at)
}

#[tauri::command]
fn mark_peer_messages_read(
    state: State<'_, LocalDbManager>,
    conv_id: String,
    up_to_ts: i64,
) -> Result<(), String> {
    state.mark_peer_messages_read(&conv_id, up_to_ts)
}

#[tauri::command]
fn replace_contacts(
    state: State<'_, LocalDbManager>,
    contacts: Vec<LocalContact>,
) -> Result<(), String> {
    state.replace_contacts(contacts)
}

#[tauri::command]
fn list_contacts(state: State<'_, LocalDbManager>) -> Result<Vec<LocalContact>, String> {
    state.list_contacts()
}

#[tauri::command]
fn replace_groups(
    state: State<'_, LocalDbManager>,
    groups: Vec<LocalGroup>,
) -> Result<(), String> {
    state.replace_groups(groups)
}

#[tauri::command]
fn list_groups(state: State<'_, LocalDbManager>) -> Result<Vec<LocalGroup>, String> {
    state.list_groups()
}

#[tauri::command]
fn search_messages(
    state: State<'_, LocalDbManager>,
    query: String,
    limit: i64,
) -> Result<Vec<SearchMessageHit>, String> {
    state.search_messages(&query, limit)
}

#[tauri::command]
fn get_storage_stats(state: State<'_, LocalDbManager>) -> Result<StorageStats, String> {
    state.get_storage_stats()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(LocalDbManager::new())
        .setup(|app| {
            let show_item = MenuItemBuilder::with_id("show", "打开梨语").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出梨语").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&show_item, &quit_item])
                .build()?;

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("梨语")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| match event {
                    TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    }
                    | TrayIconEvent::DoubleClick {
                        button: MouseButton::Left,
                        ..
                    } => {
                        show_main_window(tray.app_handle());
                    }
                    _ => {}
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_user_db,
            close_user_db,
            show_and_focus_window,
            set_tray_tooltip,
            request_window_attention,
            is_window_focused_and_visible,
            get_app_settings,
            update_app_settings,
            reset_app_settings,
            open_directory,
            save_file_to_storage,
            get_sync_key,
            set_sync_key,
            upsert_conversation,
            list_conversations,
            clear_unread,
            insert_or_update_message,
            get_messages,
            update_message_ack,
            mark_peer_messages_read,
            replace_contacts,
            list_contacts,
            replace_groups,
            list_groups,
            search_messages,
            get_storage_stats,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Liyu Tauri application");
}
