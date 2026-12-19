//! Arrow Buddy's hands: an MCP server (JSON-RPC over stdio) that Claude Code starts. It gives Claude a small,
//! fixed set of desktop actions: list / minimize / close windows, open apps, move + click, type, press keys,
//! scroll, take a screenshot and look at the user's snip. Nothing else: no shell, no file access.
//! Before each physical action it tells Arrow Buddy (a tiny local HTTP call) so the mascot can gear up,
//! then it glides the real cursor to the target, so the mascot hanging off the cursor flies there with it.

use base64::Engine;
use serde_json::{json, Value};
use std::io::{BufRead, Read, Write};
use std::sync::Mutex;
use std::{ffi::c_void, mem::size_of, ptr::null_mut, thread::sleep, time::Duration};

use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Dwm::*;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::Threading::*;
use windows_sys::Win32::UI::HiDpi::*;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
use windows_sys::Win32::UI::Shell::*;
use windows_sys::Win32::UI::WindowsAndMessaging::*;

// last screenshot: where it starts on the virtual desktop and how much it was shrunk
static SHOT: Mutex<(i32, i32, f64)> = Mutex::new((i32::MIN, 0, 1.0));

fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(Some(0)).collect() }

// ---------------- talking to Arrow Buddy (the mascot) ----------------
/// Tell Arrow Buddy what is about to happen; it answers with the glide time in ms (the user's speed setting).
fn notify(kind: &str, x: Option<i32>, y: Option<i32>) -> u64 {
    let port = std::env::var("ARROW_PORT").unwrap_or_else(|_| "47321".into());
    let body = json!({ "kind": kind, "x": x, "y": y }).to_string();
    let go = || -> Option<u64> {
        let addr = format!("127.0.0.1:{port}").parse().ok()?;
        let mut s = std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(300)).ok()?;
        s.set_read_timeout(Some(Duration::from_millis(1500))).ok()?;
        write!(s, "POST /act HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", body.len(), body).ok()?;
        let mut out = String::new();
        s.read_to_string(&mut out).ok()?;
        out.split("glide=").nth(1)?.trim().split_whitespace().next()?.parse().ok()
    };
    go().unwrap_or(350).min(3000)
}

// ---------------- mouse & keyboard ----------------
fn cursor() -> (i32, i32) { let mut p = POINT { x: 0, y: 0 }; unsafe { GetCursorPos(&mut p) }; (p.x, p.y) }

/// Move the real cursor smoothly to (x, y) in `ms` milliseconds (ease in-out).
fn glide(x: i32, y: i32, ms: u64) {
    let (sx, sy) = cursor();
    let steps = (ms / 8).max(1);
    for i in 1..=steps {
        let t = i as f64 / steps as f64;
        let e = if t < 0.5 { 2.0 * t * t } else { 1.0 - (-2.0 * t + 2.0).powi(2) / 2.0 };
        unsafe { SetCursorPos(sx + ((x - sx) as f64 * e) as i32, sy + ((y - sy) as f64 * e) as i32) };
        sleep(Duration::from_millis(8));
    }
    unsafe { SetCursorPos(x, y) };
}

fn send(inputs: &[INPUT]) { unsafe { SendInput(inputs.len() as u32, inputs.as_ptr(), size_of::<INPUT>() as i32) }; }

fn mouse(flags: u32, data: i32) -> INPUT {
    let mut i: INPUT = unsafe { std::mem::zeroed() };
    i.r#type = INPUT_MOUSE;
    i.Anonymous.mi = MOUSEINPUT { dx: 0, dy: 0, mouseData: data as _, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    i
}
fn key(vk: u16, scan: u16, flags: u32) -> INPUT {
    let mut i: INPUT = unsafe { std::mem::zeroed() };
    i.r#type = INPUT_KEYBOARD;
    i.Anonymous.ki = KEYBDINPUT { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 };
    i
}

fn click(button: &str, double: bool) {
    let (d, u) = match button { "right" => (MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP), "middle" => (MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP), _ => (MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP) };
    for n in 0..if double { 2 } else { 1 } {
        if n > 0 { sleep(Duration::from_millis(60)) }
        send(&[mouse(d, 0), mouse(u, 0)]);
    }
}

fn type_text(text: &str) {
    for unit in text.encode_utf16() {
        if unit == '\n' as u16 { send(&[key(VK_RETURN, 0, 0), key(VK_RETURN, 0, KEYEVENTF_KEYUP)]); }
        else { send(&[key(0, unit, KEYEVENTF_UNICODE), key(0, unit, KEYEVENTF_UNICODE | KEYEVENTF_KEYUP)]); }
        sleep(Duration::from_millis(4));
    }
}

fn vk_of(name: &str) -> Option<u16> {
    let n = name.trim().to_lowercase();
    Some(match n.as_str() {
        "ctrl" | "control" => VK_CONTROL, "shift" => VK_SHIFT, "alt" => VK_MENU, "win" | "windows" | "meta" | "cmd" => VK_LWIN,
        "enter" | "return" => VK_RETURN, "tab" => VK_TAB, "esc" | "escape" => VK_ESCAPE, "space" => VK_SPACE,
        "backspace" => VK_BACK, "delete" | "del" => VK_DELETE, "home" => VK_HOME, "end" => VK_END,
        "pageup" => VK_PRIOR, "pagedown" => VK_NEXT, "up" => VK_UP, "down" => VK_DOWN, "left" => VK_LEFT, "right" => VK_RIGHT,
        "f1" => VK_F1, "f2" => VK_F2, "f3" => VK_F3, "f4" => VK_F4, "f5" => VK_F5, "f6" => VK_F6,
        "playpause" | "play" | "pause" => VK_MEDIA_PLAY_PAUSE, "nexttrack" | "next" => VK_MEDIA_NEXT_TRACK, "prevtrack" | "previous" => VK_MEDIA_PREV_TRACK,
        "volumeup" => VK_VOLUME_UP, "volumedown" => VK_VOLUME_DOWN, "volumemute" => VK_VOLUME_MUTE,
        "f7" => VK_F7, "f8" => VK_F8, "f9" => VK_F9, "f10" => VK_F10, "f11" => VK_F11, "f12" => VK_F12,
        _ if n.len() == 1 && n.chars().all(|c| c.is_ascii_alphanumeric()) => n.to_ascii_uppercase().as_bytes()[0] as u16,
        _ => return None,
    })
}

fn press(combo: &str) -> Result<(), String> {
    let vks: Vec<u16> = combo.split('+').map(|k| vk_of(k).ok_or(format!("unknown key '{k}'"))).collect::<Result<_, _>>()?;
    let mut ins: Vec<INPUT> = vks.iter().map(|&v| key(v, 0, 0)).collect();
    ins.extend(vks.iter().rev().map(|&v| key(v, 0, KEYEVENTF_KEYUP)));
    send(&ins);
    Ok(())
}

// ---------------- windows ----------------
struct Win { hwnd: HWND, title: String, app: String, rect: RECT, minimized: bool }

fn app_name(hwnd: HWND) -> String {
    unsafe {
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if h.is_null() { return String::new() }
        let mut buf = [0u16; 512];
        let mut n = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, buf.as_mut_ptr(), &mut n);
        CloseHandle(h);
        if ok == 0 { return String::new() }
        let path = String::from_utf16_lossy(&buf[..n as usize]);
        path.rsplit('\\').next().unwrap_or("").to_string()
    }
}

unsafe extern "system" fn collect(hwnd: HWND, lp: LPARAM) -> BOOL {
    let list = &mut *(lp as *mut Vec<Win>);
    if IsWindowVisible(hwnd) == 0 { return 1 }
    if GetWindowLongW(hwnd, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW != 0 { return 1 }
    let mut cloaked = 0u32;
    DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED as u32, &mut cloaked as *mut u32 as *mut c_void, 4);
    if cloaked != 0 { return 1 }
    let mut buf = [0u16; 512];
    let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
    if n <= 0 { return 1 }
    let app = app_name(hwnd);
    if app.eq_ignore_ascii_case("Arrow Buddy.exe") { return 1 }
    let mut rect: RECT = std::mem::zeroed();
    GetWindowRect(hwnd, &mut rect);
    list.push(Win { hwnd, title: String::from_utf16_lossy(&buf[..n as usize]), app, rect, minimized: IsIconic(hwnd) != 0 });
    1
}

fn windows() -> Vec<Win> {
    let mut list: Vec<Win> = Vec::new();
    unsafe { EnumWindows(Some(collect), &mut list as *mut Vec<Win> as LPARAM) };
    list
}

fn find_window(args: &Value) -> Result<Win, String> {
    let list = windows();
    if let Some(id) = args.get("id").and_then(Value::as_u64) {
        return list.into_iter().find(|w| w.hwnd as usize as u64 == id).ok_or("no window with that id".into());
    }
    let m = args.get("match").and_then(Value::as_str).unwrap_or("").to_lowercase();
    if m.is_empty() { return Err("give `id` or `match`".into()) }
    // windows are listed front to back, so the first match is the one the user most likely means
    list.into_iter().find(|w| w.title.to_lowercase().contains(&m) || w.app.to_lowercase().trim_end_matches(".exe").contains(&m))
        .ok_or(format!("no open window matches '{m}'"))
}

/// Where the minimize / maximize / close caption buttons roughly are (for the mascot's flight).
fn caption_point(w: &Win, which: i32) -> (i32, i32) {
    let dpi = unsafe { GetDpiForWindow(w.hwnd) }.max(96) as i32;
    let bw = 46 * dpi / 96;
    (w.rect.right - bw * which - bw / 2 - 2 * dpi / 96, w.rect.top + 15 * dpi / 96)
}

fn focus(hwnd: HWND) {
    unsafe {
        if IsIconic(hwnd) != 0 { ShowWindow(hwnd, SW_RESTORE); }
        // Windows only lets the app that last got input bring a window forward: a tap of Alt counts as input
        send(&[key(VK_MENU, 0, 0), key(VK_MENU, 0, KEYEVENTF_KEYUP)]);
        SetForegroundWindow(hwnd);
    }
}

// ---------------- screen ----------------
fn screenshot() -> Result<String, String> {
    unsafe {
        let (vx, vy) = (GetSystemMetrics(SM_XVIRTUALSCREEN), GetSystemMetrics(SM_YVIRTUALSCREEN));
        let (w, h) = (GetSystemMetrics(SM_CXVIRTUALSCREEN), GetSystemMetrics(SM_CYVIRTUALSCREEN));
        let screen = GetDC(null_mut());
        let mem = CreateCompatibleDC(screen);
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, bmp as _);
        BitBlt(mem, 0, 0, w, h, screen, vx, vy, SRCCOPY | CAPTUREBLT);
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB as u32, ..std::mem::zeroed() };
        let mut px = vec![0u8; (w * h * 4) as usize];
        GetDIBits(mem, bmp, 0, h as u32, px.as_mut_ptr() as *mut c_void, &mut info, DIB_RGB_COLORS);
        SelectObject(mem, old);
        DeleteObject(bmp as _);
        DeleteDC(mem);
        ReleaseDC(null_mut(), screen);

        // shrink so the long side is at most 1568 px (keeps it quick for Claude), nearest-neighbour
        let k = (1568.0 / w.max(h) as f64).min(1.0);
        let (ow, oh) = (((w as f64) * k).round() as u32, ((h as f64) * k).round() as u32);
        let mut rgb = Vec::with_capacity((ow * oh * 3) as usize);
        for y in 0..oh {
            let sy = ((y as f64 / k) as i32).min(h - 1);
            for x in 0..ow {
                let sx = ((x as f64 / k) as i32).min(w - 1);
                let i = ((sy * w + sx) * 4) as usize;
                rgb.extend_from_slice(&[px[i + 2], px[i + 1], px[i]]);
            }
        }
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, ow, oh);
            enc.set_color(png::ColorType::Rgb);
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header().and_then(|mut wr| wr.write_image_data(&rgb)).map_err(|e| e.to_string())?;
        }
        *SHOT.lock().unwrap() = (vx, vy, k);
        Ok(base64::engine::general_purpose::STANDARD.encode(out))
    }
}

/// screenshot pixels → real screen pixels
fn to_screen(x: f64, y: f64) -> (i32, i32) {
    let (vx, vy, k) = *SHOT.lock().unwrap();
    if vx == i32::MIN { return (x as i32, y as i32) }
    (vx + (x / k).round() as i32, vy + (y / k).round() as i32)
}

// ---------------- the tools ----------------
fn tools() -> Value {
    let win_target = json!({ "id": { "type": "integer", "description": "window id from list_windows" }, "match": { "type": "string", "description": "part of the window title or app name, e.g. \"chrome\" or \"claude\"" } });
    json!([
      { "name": "list_windows", "description": "List the open windows, front to back: id, app, title, position and whether minimized.", "inputSchema": { "type": "object", "properties": {} } },
      { "name": "window", "description": "Do something to a window: minimize, maximize, restore, close or focus (bring to front). Use this instead of clicking caption buttons. Close lets the app ask about unsaved work.",
        "inputSchema": { "type": "object", "properties": { "action": { "type": "string", "enum": ["minimize", "maximize", "restore", "close", "focus"] }, "id": win_target["id"], "match": win_target["match"] }, "required": ["action"] } },
      { "name": "open", "description": "Open an app, website, file or folder, the way the Run box does: e.g. \"chrome\", \"notepad\", \"https://youtube.com\", \"ms-settings:\".",
        "inputSchema": { "type": "object", "properties": { "target": { "type": "string" }, "args": { "type": "string" } }, "required": ["target"] } },
      { "name": "screenshot", "description": "See the whole screen now. Coordinates for click/scroll are in this image's pixels.", "inputSchema": { "type": "object", "properties": {} } },
      { "name": "click", "description": "Glide the cursor to (x, y) in the latest screenshot's pixels and click.",
        "inputSchema": { "type": "object", "properties": { "x": { "type": "number" }, "y": { "type": "number" }, "button": { "type": "string", "enum": ["left", "right", "middle"] }, "double": { "type": "boolean" } }, "required": ["x", "y"] } },
      { "name": "move", "description": "Glide the cursor to (x, y) in the latest screenshot's pixels without clicking (to point at something).",
        "inputSchema": { "type": "object", "properties": { "x": { "type": "number" }, "y": { "type": "number" } }, "required": ["x", "y"] } },
      { "name": "type_text", "description": "Type text into whatever has keyboard focus.", "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] } },
      { "name": "key", "description": "Press a key or shortcut, e.g. \"enter\", \"ctrl+t\", \"ctrl+w\", \"alt+tab\", \"win+d\".", "inputSchema": { "type": "object", "properties": { "keys": { "type": "string" } }, "required": ["keys"] } },
      { "name": "scroll", "description": "Scroll at (x, y) in screenshot pixels. amount > 0 scrolls up, < 0 down (in notches).",
        "inputSchema": { "type": "object", "properties": { "x": { "type": "number" }, "y": { "type": "number" }, "amount": { "type": "integer" } }, "required": ["x", "y", "amount"] } },
      { "name": "view_snip", "description": "See the part of the screen the user snipped with Arrow Buddy (when they ask about their snip).", "inputSchema": { "type": "object", "properties": {} } },
    ])
}

fn text(s: impl Into<String>) -> Value { json!({ "content": [{ "type": "text", "text": s.into() }] }) }
fn image(b64: String, note: &str) -> Value { json!({ "content": [{ "type": "image", "data": b64, "mimeType": "image/png" }, { "type": "text", "text": note }] }) }

fn call(name: &str, a: &Value) -> Result<Value, String> {
    let num = |k: &str| a.get(k).and_then(Value::as_f64).ok_or(format!("missing `{k}`"));
    match name {
        "list_windows" => {
            let list: Vec<Value> = windows().iter().map(|w| json!({ "id": w.hwnd as usize as u64, "app": w.app, "title": w.title, "minimized": w.minimized,
                "x": w.rect.left, "y": w.rect.top, "w": w.rect.right - w.rect.left, "h": w.rect.bottom - w.rect.top })).collect();
            Ok(text(Value::Array(list).to_string()))
        }
        "window" => {
            let action = a.get("action").and_then(Value::as_str).unwrap_or("");
            let w = find_window(a)?;
            let slot = match action { "close" => 0, "maximize" | "restore" => 1, "minimize" => 2, _ => -1 };
            if slot >= 0 && !w.minimized {
                let (x, y) = caption_point(&w, slot);
                let ms = notify(action, Some(x), Some(y));
                glide(x, y, ms);
            } else { notify(action, None, None); }
            unsafe {
                match action {
                    "minimize" => { ShowWindow(w.hwnd, SW_MINIMIZE); }
                    "maximize" => { ShowWindow(w.hwnd, SW_MAXIMIZE); }
                    "restore" => { ShowWindow(w.hwnd, SW_RESTORE); }
                    "close" => { PostMessageW(w.hwnd, WM_CLOSE, 0, 0); }
                    "focus" => focus(w.hwnd),
                    _ => return Err(format!("unknown action '{action}'")),
                }
            }
            Ok(text(format!("{action}: {} — {}", w.app, w.title)))
        }
        "open" => {
            let target = a.get("target").and_then(Value::as_str).ok_or("missing `target`")?;
            let args = a.get("args").and_then(Value::as_str).unwrap_or("");
            notify("open", None, None);
            let (op, t, p) = (wide("open"), wide(target), wide(args));
            let r = unsafe { ShellExecuteW(null_mut(), op.as_ptr(), t.as_ptr(), if args.is_empty() { std::ptr::null() } else { p.as_ptr() }, std::ptr::null(), SW_SHOWNORMAL) };
            if (r as isize) <= 32 { return Err(format!("Windows could not open '{target}'")) }
            Ok(text(format!("opened {target}")))
        }
        "screenshot" => Ok(image(screenshot()?, "Screenshot of all screens. Click/scroll coordinates are in this image's pixels.")),
        "click" | "move" => {
            let (x, y) = to_screen(num("x")?, num("y")?);
            let ms = notify(name, Some(x), Some(y));
            glide(x, y, ms);
            if name == "click" {
                click(a.get("button").and_then(Value::as_str).unwrap_or("left"), a.get("double").and_then(Value::as_bool).unwrap_or(false));
            }
            Ok(text(format!("{name} at {x},{y}")))
        }
        "scroll" => {
            let (x, y) = to_screen(num("x")?, num("y")?);
            let ms = notify("scroll", Some(x), Some(y));
            glide(x, y, ms);
            send(&[mouse(MOUSEEVENTF_WHEEL, a.get("amount").and_then(Value::as_i64).unwrap_or(-3) as i32 * WHEEL_DELTA as i32)]);
            Ok(text("scrolled"))
        }
        "type_text" => { notify("type", None, None); type_text(a.get("text").and_then(Value::as_str).ok_or("missing `text`")?); Ok(text("typed")) }
        "key" => { notify("key", None, None); press(a.get("keys").and_then(Value::as_str).ok_or("missing `keys`")?)?; Ok(text("pressed")) }
        "view_snip" => {
            let path = std::env::var("ARROW_SNIP").map_err(|_| "no snip")?;
            let bytes = std::fs::read(&path).map_err(|_| "the user has not snipped anything yet")?;
            Ok(image(base64::engine::general_purpose::STANDARD.encode(bytes), "This is the user's snip."))
        }
        _ => Err(format!("unknown tool '{name}'")),
    }
}

// ---------------- MCP over stdio ----------------
fn main() {
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    // `arrow-hands --key win+h`: press one shortcut and quit (Arrow Buddy uses it to start Windows voice typing)
    let argv: Vec<String> = std::env::args().collect();
    if argv.len() == 3 && argv[1] == "--key" { let _ = press(&argv[2]); return }
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        let Some(id) = msg.get("id").cloned() else { continue };   // notifications need no answer
        let method = msg.get("method").and_then(Value::as_str).unwrap_or("");
        let p = msg.get("params").cloned().unwrap_or(json!({}));
        let reply = match method {
            "initialize" => json!({ "jsonrpc": "2.0", "id": id, "result": {
                "protocolVersion": p.get("protocolVersion").cloned().unwrap_or(json!("2025-06-18")),
                "capabilities": { "tools": {} }, "serverInfo": { "name": "arrow-hands", "version": "0.1.0" } } }),
            "ping" => json!({ "jsonrpc": "2.0", "id": id, "result": {} }),
            "tools/list" => json!({ "jsonrpc": "2.0", "id": id, "result": { "tools": tools() } }),
            "tools/call" => {
                let name = p.get("name").and_then(Value::as_str).unwrap_or("");
                let args = p.get("arguments").cloned().unwrap_or(json!({}));
                let result = match call(name, &args) {
                    Ok(v) => v,
                    Err(e) => json!({ "content": [{ "type": "text", "text": e }], "isError": true }),
                };
                json!({ "jsonrpc": "2.0", "id": id, "result": result })
            }
            _ => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": -32601, "message": "method not found" } }),
        };
        let _ = writeln!(out, "{reply}");
        let _ = out.flush();
    }
}
