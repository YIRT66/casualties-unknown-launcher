use crate::Reply;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};

#[derive(Default)]
pub struct TrayState {
    ready: AtomicBool,
    close_to_tray: AtomicBool,
}

fn restore(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn install(app: &AppHandle) -> crate::Res<()> {
    let show = MenuItem::with_id(app, "show", "打开未知伤亡启动器", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出启动器", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&show, &quit])?;
    let icon = app.default_window_icon().ok_or("找不到启动器图标。")?;
    TrayIconBuilder::with_id("launcher")
        .icon(icon.clone())
        .tooltip("未知伤亡启动器")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => restore(app),
            "quit" => {
                // 文件写入期间不允许从托盘强制中断任务。
                if app.state::<crate::State>().write_lock.try_lock().is_err() {
                    restore(app);
                } else {
                    app.exit(0);
                }
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if matches!(event, TrayIconEvent::Click {
                button: MouseButton::Left, button_state: MouseButtonState::Up, ..
            }) {
                restore(tray.app_handle());
            }
        })
        .build(app)?;
    app.state::<TrayState>().ready.store(true, Ordering::Release);
    Ok(())
}

pub fn window_event(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        let state = window.state::<TrayState>();
        if window.label() == "main" && state.ready.load(Ordering::Acquire)
            && state.close_to_tray.load(Ordering::Acquire) && window.hide().is_ok() {
            api.prevent_close();
        }
    }
}

#[tauri::command]
pub fn tray_options(app: AppHandle, on_close: bool, hide: bool) -> Reply<()> {
    let tray = app.state::<TrayState>();
    if !tray.ready.load(Ordering::Acquire) {
        return Err("系统托盘不可用，窗口将保持可见。".into());
    }
    tray.close_to_tray.store(on_close, Ordering::Release);
    if hide {
        let window = app.get_webview_window("main").ok_or("找不到启动器窗口。")?;
        window.hide().map_err(|_| "无法隐藏到系统托盘。")?;
    }
    Ok(())
}

#[cfg(all(test, windows))]
#[test]
#[ignore = "需要 Windows 桌面和 WebView2，使用独立的隐藏空窗口"]
fn desktop_tray() -> crate::Res<()> {
    let mut ctx = tauri::generate_context!();
    ctx.config_mut().identifier = "com.cu.launcher.tray-test".into();
    let window = &mut ctx.config_mut().app.windows[0];
    window.visible = false;
    window.url = tauri::WebviewUrl::External("about:blank".parse()?);
    let mut app = tauri::Builder::default()
        .any_thread()
        .manage(TrayState::default())
        .manage(crate::State::default())
        .on_window_event(window_event)
        .setup(|app| {
            install(app.handle()).map_err(|e| e.to_string())?;
            Ok(())
        })
        .build(ctx)?;
    app.run_iteration(|_, _| {});
    let handle = app.handle().clone();
    assert!(handle.tray_by_id("launcher").is_some());
    let main = handle.get_webview_window("main").unwrap();
    tray_options(handle.clone(), true, true)?;
    assert!(!main.is_visible()?);
    main.close()?;
    for _ in 0..4 {
        app.run_iteration(|_, _| {});
    }
    assert!(handle.get_webview_window("main").is_some());
    tray_options(handle.clone(), false, false)?;
    main.close()?;
    for _ in 0..4 {
        app.run_iteration(|_, _| {});
    }
    assert!(handle.get_webview_window("main").is_none());
    Ok(())
}
