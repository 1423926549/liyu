mod db;

use db::{
    decode_base64, load_app_settings, save_app_settings, save_bytes_to_dir, AppSettings,
    LocalContact, LocalConversation, LocalDbManager, LocalGroup, LocalMessage, SearchMessageHit,
    StorageStats,
};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::image::Image;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, State, UserAttentionType, WebviewUrl,
    WebviewWindowBuilder, WindowEvent,
};

#[derive(Clone, Default)]
struct TrayAlertState {
    flashing: Arc<AtomicBool>,
    unread_count: Arc<AtomicUsize>,
}

impl TrayAlertState {
    fn set_unread(&self, count: usize) {
        self.unread_count.store(count, Ordering::Relaxed);
        if count == 0 {
            self.flashing.store(false, Ordering::Relaxed);
        }
    }

    fn start_flashing(&self) {
        self.flashing.store(true, Ordering::Relaxed);
    }

    fn stop_flashing(&self) {
        self.flashing.store(false, Ordering::Relaxed);
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct IncomingCallPopupData {
    call_id: String,
    peer_name: String,
    call_kind: String,
    avatar_color: String,
    avatar_url: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct CallPopupActionEvent {
    call_id: String,
    action: String,
}

#[derive(Default)]
struct IncomingCallPopupState {
    current: Mutex<Option<IncomingCallPopupData>>,
}

fn clone_owned_image(src: &Image<'_>) -> Image<'static> {
    Image::new_owned(src.rgba().to_vec(), src.width(), src.height())
}

fn make_blank_icon(w: u32, h: u32) -> Image<'static> {
    let mut rgba = vec![0u8; (w * h * 4) as usize];
    // Keep one corner pixel at alpha=1 (0.39% opacity, invisible) so Windows CreateIcon
    // uses the 32-bit ARGB bitmap instead of falling back to tray-icon's 1-bit and_mask.
    if rgba.len() >= 4 {
        rgba[3] = 1;
    }
    Image::new_owned(rgba, w, h)
}

fn make_badge_icon(base: &Image<'_>) -> Image<'static> {
    let w = base.width();
    let h = base.height();
    let mut rgba = base.rgba().to_vec();
    let cx = w as f32 * 0.78;
    let cy = h as f32 * 0.22;
    let r_outer = (w as f32 * 0.21).max(3.2);
    let r_inner = (w as f32 * 0.15).max(2.2);

    for y in 0..h {
        for x in 0..w {
            let dx = x as f32 + 0.5 - cx;
            let dy = y as f32 + 0.5 - cy;
            let dist = (dx * dx + dy * dy).sqrt();
            let idx = ((y * w + x) * 4) as usize;
            if dist <= r_inner {
                rgba[idx] = 239;
                rgba[idx + 1] = 68;
                rgba[idx + 2] = 68;
                rgba[idx + 3] = 255;
            } else if dist <= r_outer {
                rgba[idx] = 255;
                rgba[idx + 1] = 255;
                rgba[idx + 2] = 255;
                rgba[idx + 3] = 255;
            }
        }
    }

    Image::new_owned(rgba, w, h)
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.request_user_attention(None);
    }
}

#[tauri::command]
fn show_and_focus_window(app: AppHandle, alert: State<'_, TrayAlertState>) {
    alert.stop_flashing();
    show_main_window(&app);
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, tooltip: String) {
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn set_tray_unread_state(
    app: AppHandle,
    alert: State<'_, TrayAlertState>,
    unread_count: usize,
    tooltip: String,
) {
    alert.set_unread(unread_count);
    if let Some(tray) = app.tray_by_id("main-tray") {
        let _ = tray.set_tooltip(Some(tooltip));
    }
}

#[tauri::command]
fn start_tray_flash(alert: State<'_, TrayAlertState>) {
    alert.start_flashing();
}

#[tauri::command]
fn stop_tray_flash(app: AppHandle, alert: State<'_, TrayAlertState>) {
    alert.stop_flashing();
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.request_user_attention(None);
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

fn compute_call_popup_geometry(app: &AppHandle) -> (i32, i32, f64) {
    const POPUP_W: f64 = 336.0;
    const POPUP_H: f64 = 136.0;
    const MARGIN: f64 = 16.0;

    if let Ok(Some(monitor)) = app.primary_monitor() {
        let scale = monitor.scale_factor();
        let work = monitor.work_area();
        let pw = (POPUP_W * scale).round() as i32;
        let ph = (POPUP_H * scale).round() as i32;
        let m = (MARGIN * scale).round() as i32;
        let x = work.position.x + work.size.width as i32 - pw - m;
        let y = work.position.y + work.size.height as i32 - ph - m;
        return (x.max(0), y.max(0), scale);
    }

    (900, 600, 1.0)
}

#[tauri::command]
async fn show_incoming_call_popup(
    app: AppHandle,
    payload: IncomingCallPopupData,
) -> Result<(), String> {
    {
        let state = app.state::<IncomingCallPopupState>();
        let mut guard = state.current.lock().map_err(|e| e.to_string())?;
        *guard = Some(payload.clone());
    }

    let (phys_x, phys_y, scale) = compute_call_popup_geometry(&app);

    if let Some(win) = app.get_webview_window("call-popup") {
        let _ = win.set_position(PhysicalPosition::new(phys_x, phys_y));
        let _ = win.show();
        let _ = win.emit("incoming-call-data", payload);
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(
        &app,
        "call-popup",
        WebviewUrl::App("index.html?popup=call".into()),
    )
    .title("梨语来电")
    .inner_size(336.0, 136.0)
    .position((phys_x as f64) / scale, (phys_y as f64) / scale)
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .shadow(true)
    .build()
    .map_err(|e| format!("Failed to create call popup window: {e}"))?;

    let _ = win.emit("incoming-call-data", payload);
    Ok(())
}

#[tauri::command]
async fn hide_incoming_call_popup(app: AppHandle) {
    if let Ok(mut guard) = app.state::<IncomingCallPopupState>().current.lock() {
        *guard = None;
    }
    if let Some(win) = app.get_webview_window("call-popup") {
        let _ = win.hide();
    }
}

#[tauri::command]
fn get_incoming_call_popup_data(
    state: State<'_, IncomingCallPopupState>,
) -> Option<IncomingCallPopupData> {
    state.current.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
async fn respond_incoming_call_popup(app: AppHandle, call_id: String, action: String) {
    if let Ok(mut guard) = app.state::<IncomingCallPopupState>().current.lock() {
        *guard = None;
    }
    if let Some(win) = app.get_webview_window("call-popup") {
        let _ = win.hide();
    }
    if action == "accept" {
        app.state::<TrayAlertState>().stop_flashing();
        show_main_window(&app);
    }
    let _ = app.emit_to(
        "main",
        "call-popup-action",
        CallPopupActionEvent { call_id, action },
    );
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
fn check_file_exists(file_path: String) -> bool {
    let trimmed = file_path.trim();
    !trimmed.is_empty() && PathBuf::from(trimmed).is_file()
}

#[tauri::command]
fn open_file(file_path: String) -> Result<(), String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("文件路径为空".to_string());
    }
    let path = PathBuf::from(trimmed);
    if !path.is_file() {
        return Err("文件不存在或已被移动".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", "", trimmed])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("无法打开文件: {e}"))?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法打开文件: {e}"))?;
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("无法打开文件: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn reveal_file_in_folder(file_path: String) -> Result<(), String> {
    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err("文件路径为空".to_string());
    }
    let path = PathBuf::from(trimmed);

    #[cfg(target_os = "windows")]
    {
        if path.is_file() {
            use std::os::windows::process::CommandExt;
            Command::new("explorer")
                .raw_arg(format!("/select,\"{}\"", trimmed.replace('"', "")))
                .spawn()
                .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        } else if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("无法打开文件夹: {e}"))?;
            Command::new("explorer")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        } else {
            return Err("无法定位所在文件夹".to_string());
        }
    }
    #[cfg(target_os = "macos")]
    {
        if path.is_file() {
            Command::new("open")
                .args(["-R", trimmed])
                .spawn()
                .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        } else if let Some(parent) = path.parent() {
            Command::new("open")
                .arg(parent)
                .spawn()
                .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target = if path.is_dir() {
            path.clone()
        } else {
            path.parent()
                .map(|p| p.to_path_buf())
                .ok_or_else(|| "无法定位所在文件夹".to_string())?
        };
        Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| format!("无法打开所在文件夹: {e}"))?;
    }
    Ok(())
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
fn set_conversation_pinned(
    state: State<'_, LocalDbManager>,
    conv_id: String,
    pinned: bool,
) -> Result<(), String> {
    state.set_conversation_pinned(&conv_id, pinned)
}

#[tauri::command]
fn set_conversation_muted(
    state: State<'_, LocalDbManager>,
    conv_id: String,
    muted: bool,
) -> Result<(), String> {
    state.set_conversation_muted(&conv_id, muted)
}

#[tauri::command]
fn set_conversation_mention(
    state: State<'_, LocalDbManager>,
    conv_id: String,
    has_mention: bool,
) -> Result<(), String> {
    state.set_conversation_mention(&conv_id, has_mention)
}

#[tauri::command]
fn delete_conversation(state: State<'_, LocalDbManager>, conv_id: String) -> Result<(), String> {
    state.delete_conversation(&conv_id)
}

#[tauri::command]
fn delete_message(state: State<'_, LocalDbManager>, client_msg_id: String) -> Result<(), String> {
    state.delete_message(&client_msg_id)
}

#[tauri::command]
fn delete_messages(
    state: State<'_, LocalDbManager>,
    client_msg_ids: Vec<String>,
) -> Result<(), String> {
    state.delete_messages(&client_msg_ids)
}

#[tauri::command]
fn recall_message(
    state: State<'_, LocalDbManager>,
    client_msg_id: String,
    server_msg_id: Option<String>,
    notice_text: String,
) -> Result<bool, String> {
    state.recall_message(&client_msg_id, server_msg_id.as_deref(), &notice_text)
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiHttpRequest {
    method: String,
    url: String,
    #[serde(default)]
    headers: HashMap<String, String>,
    body: Option<String>,
    timeout_secs: Option<u64>,
    response_base64: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AiHttpResponse {
    status: u16,
    ok: bool,
    content_type: String,
    body: String,
}

#[tauri::command]
async fn ai_http_request(req: AiHttpRequest) -> Result<AiHttpResponse, String> {
    let method = reqwest::Method::from_bytes(req.method.trim().to_uppercase().as_bytes())
        .map_err(|e| format!("无效的 HTTP 方法: {e}"))?;
    let timeout = Duration::from_secs(req.timeout_secs.unwrap_or(120).clamp(5, 300));
    let client = reqwest::Client::builder()
        .timeout(timeout)
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {e}"))?;

    let mut builder = client.request(method, &req.url);
    for (k, v) in &req.headers {
        builder = builder.header(k.as_str(), v.as_str());
    }
    if let Some(body) = req.body {
        builder = builder.body(body);
    }

    let resp = builder
        .send()
        .await
        .map_err(|e| format!("请求 AI 接口失败: {e}"))?;
    let status = resp.status().as_u16();
    let ok = resp.status().is_success();
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("读取 AI 响应失败: {e}"))?;

    let body = if req.response_base64.unwrap_or(false) {
        STANDARD.encode(&bytes)
    } else {
        String::from_utf8_lossy(&bytes).to_string()
    };

    Ok(AiHttpResponse {
        status,
        ok,
        content_type,
        body,
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let tray_alert = TrayAlertState::default();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            app.state::<TrayAlertState>().stop_flashing();
            show_main_window(app);
        }))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(LocalDbManager::new())
        .manage(tray_alert.clone())
        .manage(IncomingCallPopupState::default())
        .setup(move |app| {
            let show_item = MenuItemBuilder::with_id("show", "打开梨语").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "退出梨语").build(app)?;
            let tray_menu = MenuBuilder::new(app)
                .items(&[&show_item, &quit_item])
                .build()?;

            let normal_icon = app.default_window_icon().map(clone_owned_image);
            let badge_icon = normal_icon.as_ref().map(make_badge_icon);
            let blank_icon = normal_icon
                .as_ref()
                .map(|img| make_blank_icon(img.width(), img.height()));

            let mut tray_builder = TrayIconBuilder::with_id("main-tray")
                .menu(&tray_menu)
                .tooltip("梨语")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id().as_ref() {
                    "show" => {
                        app.state::<TrayAlertState>().stop_flashing();
                        show_main_window(app);
                        let _ = app.emit_to("main", "tray-activated", ());
                    }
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
                        let app = tray.app_handle();
                        app.state::<TrayAlertState>().stop_flashing();
                        show_main_window(app);
                        let _ = app.emit_to("main", "tray-activated", ());
                    }
                    _ => {}
                });

            if let Some(icon) = normal_icon.as_ref() {
                tray_builder = tray_builder.icon(clone_owned_image(icon));
            }
            tray_builder.build(app)?;

            if let (Some(normal), Some(badge), Some(blank)) = (normal_icon, badge_icon, blank_icon)
            {
                let app_handle = app.handle().clone();
                let flash_flag = tray_alert.flashing.clone();
                let unread_ref = tray_alert.unread_count.clone();

                std::thread::spawn(move || {
                    #[derive(PartialEq, Eq, Clone, Copy)]
                    enum Displayed {
                        Normal,
                        Badge,
                        Blank,
                    }

                    let mut current = Displayed::Normal;
                    let mut blink_on = true;

                    loop {
                        std::thread::sleep(Duration::from_millis(480));
                        let flashing = flash_flag.load(Ordering::Relaxed);
                        let unread = unread_ref.load(Ordering::Relaxed);

                        let next = if flashing {
                            blink_on = !blink_on;
                            if blink_on {
                                Displayed::Badge
                            } else {
                                Displayed::Blank
                            }
                        } else if unread > 0 {
                            Displayed::Badge
                        } else {
                            Displayed::Normal
                        };

                        if next != current {
                            if let Some(tray) = app_handle.tray_by_id("main-tray") {
                                let icon_to_set = match next {
                                    Displayed::Normal => clone_owned_image(&normal),
                                    Displayed::Badge => clone_owned_image(&badge),
                                    Displayed::Blank => clone_owned_image(&blank),
                                };
                                let _ = tray.set_icon(Some(icon_to_set));
                            }
                            current = next;
                        }
                    }
                });
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    WindowEvent::Focused(true) => {
                        window.app_handle().state::<TrayAlertState>().stop_flashing();
                        let _ = window.request_user_attention(None);
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            open_user_db,
            close_user_db,
            show_and_focus_window,
            set_tray_tooltip,
            set_tray_unread_state,
            start_tray_flash,
            stop_tray_flash,
            request_window_attention,
            is_window_focused_and_visible,
            show_incoming_call_popup,
            hide_incoming_call_popup,
            get_incoming_call_popup_data,
            respond_incoming_call_popup,
            get_app_settings,
            update_app_settings,
            reset_app_settings,
            open_directory,
            save_file_to_storage,
            check_file_exists,
            open_file,
            reveal_file_in_folder,
            get_sync_key,
            set_sync_key,
            upsert_conversation,
            list_conversations,
            clear_unread,
            set_conversation_pinned,
            set_conversation_muted,
            set_conversation_mention,
            delete_conversation,
            delete_message,
            delete_messages,
            recall_message,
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
            ai_http_request,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Liyu Tauri application");
}
