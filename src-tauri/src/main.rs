#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod document;
mod jpeg;

use document::{Direction, DocumentInfo, Session};
use png_inspector::Detail;
use serde::Deserialize;
use std::{path::PathBuf, sync::Mutex};
use tauri::{
    AppHandle, DragDropEvent, Emitter, Manager, WebviewWindow, WindowEvent, ipc::Response,
};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
struct PendingDrop(Mutex<Option<Result<PathBuf, String>>>);

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
enum ComparisonSide {
    Left,
    Right,
}

#[derive(Default)]
struct ComparisonSessions {
    left: Session,
    right: Session,
}

impl ComparisonSessions {
    fn get(&self, side: ComparisonSide) -> &Session {
        match side {
            ComparisonSide::Left => &self.left,
            ComparisonSide::Right => &self.right,
        }
    }
}

fn inspect<T>(
    app: &AppHandle,
    side: Option<ComparisonSide>,
    operation: impl FnOnce(&Session) -> T,
) -> T {
    match side {
        Some(side) => operation(app.state::<ComparisonSessions>().get(side)),
        None => operation(&app.state::<Session>()),
    }
}

#[tauri::command]
async fn pick_png(
    window: WebviewWindow,
    side: Option<ComparisonSide>,
) -> Result<Option<DocumentInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("Images", document::IMAGE_EXTENSIONS)
            .blocking_pick_file();
        path.map(|path| {
            let path = path.into_path().map_err(|error| error.to_string())?;
            inspect(window.app_handle(), side, |session| session.open(&path))
        })
        .transpose()
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
async fn close_comparison(app: AppHandle, side: ComparisonSide, id: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        inspect(&app, Some(side), |session| session.close(id))
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
async fn open_drop(app: AppHandle) -> Result<Option<DocumentInfo>, String> {
    let path = app
        .state::<PendingDrop>()
        .0
        .lock()
        .map_err(|_| "Drop state is unavailable")?
        .take();
    tauri::async_runtime::spawn_blocking(move || {
        path.map(|path| app.state::<Session>().open(&path?))
            .transpose()
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
async fn adjacent_png(
    app: AppHandle,
    id: u32,
    direction: Direction,
) -> Result<Option<DocumentInfo>, String> {
    tauri::async_runtime::spawn_blocking(move || app.state::<Session>().adjacent(id, direction))
        .await
        .map_err(worker_error)?
}

#[tauri::command]
async fn chunk_detail(
    app: AppHandle,
    id: u32,
    index: usize,
    side: Option<ComparisonSide>,
) -> Result<Detail, String> {
    tauri::async_runtime::spawn_blocking(move || {
        inspect(&app, side, |session| session.detail(id, index))
    })
    .await
    .map_err(worker_error)?
}

#[tauri::command]
async fn png_preview(
    app: AppHandle,
    id: u32,
    side: Option<ComparisonSide>,
) -> Result<Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        inspect(&app, side, |session| session.preview(id)).map(Response::new)
    })
    .await
    .map_err(worker_error)?
}

fn worker_error(error: tauri::Error) -> String {
    format!("Inspection worker failed: {error}")
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(Session::default())
        .manage(ComparisonSessions::default())
        .manage(PendingDrop::default())
        .on_window_event(|window, event| {
            if let WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) = event {
                let path = match paths.as_slice() {
                    [path] => Ok(path.clone()),
                    _ => Err("画像ファイルは 1 個ずつドロップしてください。".into()),
                };
                if let Ok(mut pending) = window.state::<PendingDrop>().0.lock() {
                    *pending = Some(path);
                }
                let _ = window.emit("png-drop", ());
            }
        })
        .invoke_handler(tauri::generate_handler![
            pick_png,
            close_comparison,
            open_drop,
            adjacent_png,
            chunk_detail,
            png_preview
        ])
        .run(tauri::generate_context!())
        .expect("could not run PNG Structure Inspector");
}
