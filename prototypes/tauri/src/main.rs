#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    sync::mpsc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{
    webview::{NewWindowResponse, WebviewBuilder},
    window::WindowBuilder,
    LogicalPosition, LogicalSize, Manager, Rect, Webview, WebviewUrl,
};
use webview2_com::{
    Microsoft::Web::WebView2::Win32::{ICoreWebView2Environment6, ICoreWebView2_7},
    PrintToPdfCompletedHandler,
};
use windows::core::{Interface, HSTRING};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
fn local(url: &tauri::Url) -> bool {
    url.scheme() == "http" && url.host_str() == Some("tauri.localhost") && url.port().is_none()
}
fn editor(view: &Webview) -> Result<(), String> {
    if view.label() != "editor" || !local(&view.url().map_err(err)?) {
        return Err("Editor required".into());
    }
    Ok(())
}
fn origin(site: &str) -> Result<&'static str, String> {
    match site {
        "yuanbao" => Ok("https://yuanbao.tencent.com"),
        "qianwen" => Ok("https://www.qianwen.com"),
        "mock-yuanbao" | "mock-qianwen" => Ok("http://tauri.localhost"),
        _ => Err("Unsupported site".into()),
    }
}

// Create a sibling native WebView2 surface, not an iframe in the editor.
#[tauri::command]
async fn panel(
    webview: Webview,
    site: Option<String>,
    bounds: Option<[f64; 4]>,
) -> Result<(), String> {
    editor(&webview)?;
    let app = webview.app_handle();
    for key in ["yuanbao", "qianwen", "mock-yuanbao", "mock-qianwen"] {
        if let Some(child) = app.get_webview(key) {
            if site.as_deref() != Some(key) {
                child.close().map_err(err)?;
            } else if bounds.is_none() {
                child.hide().map_err(err)?;
            }
        }
    }
    let (Some(site), Some([x, y, w, h])) = (site, bounds) else {
        return Ok(());
    };
    let position = LogicalPosition::new(x, y);
    let size = LogicalSize::new(w.max(1.), h.max(1.));
    let allowed = origin(&site)?;
    if let Some(child) = app.get_webview(&site) {
        child
            .set_bounds(Rect {
                position: position.into(),
                size: size.into(),
            })
            .map_err(err)?;
        return child.show().map_err(err);
    }
    let url = match site.as_str() {
        "yuanbao" => WebviewUrl::External(allowed.parse().map_err(err)?),
        "qianwen" => WebviewUrl::External(format!("{allowed}/chat/").parse().map_err(err)?),
        _ => WebviewUrl::App(format!("ui/fixture.html?site={site}").into()),
    };
    let builder = WebviewBuilder::new(&site, url)
        .on_navigation(move |u| {
            u.origin().ascii_serialization() == allowed || u.as_str() == "about:blank"
        })
        .on_new_window(|_, _| NewWindowResponse::Deny);
    webview
        .window()
        .add_child(builder, position, size)
        .map_err(err)?;
    Ok(())
}

#[tauri::command]
async fn compose(
    webview: Webview,
    site: String,
    text: String,
    submit: bool,
) -> Result<String, String> {
    editor(&webview)?;
    let expected = origin(&site)?;
    let fake = site.starts_with("mock-");
    if !fake && submit {
        return Ok("blocked".into());
    }
    let Some(child) = webview.app_handle().get_webview(&site) else {
        return Ok("waiting".into());
    };
    let url = child.url().map_err(err)?;
    if url.origin().ascii_serialization() != expected {
        return Ok("blocked".into());
    }
    if fake && url.path() != "/ui/fixture.html" {
        return Ok("blocked".into());
    }
    // Live sites receive a fixed sample only, never document data or a submit action.
    let value = if fake {
        text.as_str()
    } else {
        "InkLeaf WebView2 兼容性测试（无需发送）"
    };
    let args = serde_json::json!([expected, site.trim_start_matches("mock-"), value, submit]);
    let code = include_str!("../../../dist/temp/tauri/frontend/composer.txt");
    let id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(err)?
        .as_nanos();
    child.eval(format!("(()=>{{if(location.origin!=={expected:?})return; const job=window.__ink{id}={{state:'pending'}};({code})(...{args}).then(x=>job.state=x,()=>job.state='error')}})()")).map_err(err)?;
    let (tx, rx) = mpsc::channel();
    for _ in 0..40 {
        std::thread::sleep(Duration::from_millis(85));
        let sender = tx.clone();
        child
            .eval_with_callback(
                format!("window.__ink{id}?.state || 'pending'"),
                move |state| {
                    let _ = sender.send(state);
                },
            )
            .map_err(err)?;
        let result = rx.recv_timeout(Duration::from_secs(2)).map_err(err)?;
        let status: String = serde_json::from_str(&result).map_err(err)?;
        if status != "pending" {
            let _ = child.eval(format!("delete window.__ink{id}"));
            return Ok(if !fake && status == "ready" {
                "filled".into()
            } else {
                status
            });
        }
    }
    Ok("check".into())
}

#[tauri::command]
async fn pdf(webview: Webview) -> Result<String, String> {
    editor(&webview)?;
    let dir = webview
        .app_handle()
        .path()
        .app_local_data_dir()
        .map_err(err)?
        .join("exports");
    std::fs::create_dir_all(&dir).map_err(err)?;
    let id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(err)?
        .as_nanos();
    let path = dir.join(format!("InkLeaf-{id}.pdf"));
    let name = HSTRING::from(path.as_os_str());
    let (tx, rx) = mpsc::channel();
    webview
        .with_webview(move |platform| {
            let sender = tx.clone();
            let handler = PrintToPdfCompletedHandler::create(Box::new(move |hr, ok| {
                let _ = sender.send(hr.map_err(err).and_then(|_| {
                    if ok {
                        Ok(())
                    } else {
                        Err("PrintToPdf failed".to_string())
                    }
                }));
                Ok(())
            }));
            // All COM calls stay on WebView2's UI thread. The async command waits off it.
            let start = || -> windows::core::Result<()> {
                unsafe {
                    let core: ICoreWebView2_7 = platform.controller().CoreWebView2()?.cast()?;
                    let settings = platform
                        .environment()
                        .cast::<ICoreWebView2Environment6>()?
                        .CreatePrintSettings()?;
                    settings.SetShouldPrintBackgrounds(true)?;
                    settings.SetShouldPrintHeaderAndFooter(false)?;
                    settings.SetPageWidth(210.0 / 25.4)?;
                    settings.SetPageHeight(297.0 / 25.4)?;
                    core.PrintToPdf(&name, &settings, &handler)
                }
            };
            if let Err(e) = start() {
                let _ = tx.send(Err(err(e)));
            }
        })
        .map_err(err)?;
    rx.recv_timeout(Duration::from_secs(45)).map_err(err)??;
    Ok(path.to_string_lossy().into_owned())
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let window = WindowBuilder::new(app, "lab")
                .title("InkLeaf Lab · 仅供测试，编辑不保存")
                .inner_size(1300., 860.)
                .min_inner_size(860., 600.)
                .build()?;
            let view = WebviewBuilder::new("editor", WebviewUrl::App("ui/index.html".into()))
                .auto_resize()
                .on_navigation(|url| local(url) && url.path() == "/ui/index.html")
                .on_new_window(|_, _| NewWindowResponse::Deny);
            window.add_child(view, LogicalPosition::new(0., 0.), window.inner_size()?)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![panel, compose, pdf])
        .run(tauri::generate_context!())
        .expect("InkLeaf Lab failed");
}
