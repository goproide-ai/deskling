#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! 바탕화면을 돌아다니는 정리하뇽. 동의한 뒤에만 파일을 옮긴다
mod ai;
mod consent;
mod desktop;
mod dupes;
mod net;
mod panel;
mod skin;
mod spots;
mod tidy;
mod wall;
use desktop::{com, View};
use serde::Serialize;
use std::{io::Write, path::PathBuf, sync::{atomic::{AtomicBool, AtomicIsize, AtomicUsize, Ordering::Relaxed}, OnceLock}, time::{Duration, Instant}};
use tauri::{menu::{CheckMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu}, tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent}, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use windows::{core::w, Win32::{Foundation::{GetLastError, COLORREF, ERROR_ALREADY_EXISTS, HWND, LPARAM, LRESULT, POINT, WPARAM}, System::Threading::{AttachThreadInput, CreateMutexW, GetCurrentThreadId}, UI::Shell::{DefSubclassProc, SetWindowSubclass}, UI::WindowsAndMessaging::*}};

const FILE: &str = "테크뇽 시험 파일.txt";
const FOLDER: &str = "테크뇽 시험 폴더";
/// 다른 창 뒤에 있어도 하던 일을 멈추지 않는다. 글자 가장자리에 색이 번지지 않게 회색으로만 다듬는다. 같은 자료 폴더를 쓰는 창은 이 값이 모두 같아야 한다
pub const BROWSER: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion --disable-lcd-text";
static START: OnceLock<Instant> = OnceLock::new();
/// 창을 만드는 동안 주 스레드를 0.05초마다 깨운다. WebView 라이브러리는 다음 메시지가 올 때까지 잠들어 있어, 창이 다 만들어졌는데도 수십 초를 더 기다릴 때가 있다.
/// 주 스레드에서만 부른다. 켠 만큼 꺼야 한다
pub fn wake(on: bool) {
    static T: (AtomicUsize, AtomicUsize) = (AtomicUsize::new(0), AtomicUsize::new(0)); // 켠 횟수, 타이머
    if on { if T.0.fetch_add(1, Relaxed) == 0 { T.1.store(unsafe { SetTimer(None, 0, 50, None) }, Relaxed); } }
    else if T.0.fetch_sub(1, Relaxed) == 1 { unsafe { let _ = KillTimer(None, T.1.swap(0, Relaxed)); } }
}

#[derive(Serialize)]
pub struct Picture { pub w: i32, pub h: i32, pub px: Vec<u8> }
#[derive(Serialize)]
struct Scene { icon: i32, file: desktop::Item, folder: desktop::Item, bytes: u64, picture: Picture }

fn paths() -> windows::core::Result<(PathBuf, PathBuf)> { let d = desktop::folder()?; Ok((d.join(FILE), d.join(FOLDER))) }

pub fn note(s: &str) {
    let line = format!("{:>6} {s}\n", START.get().map_or(0, |t| t.elapsed().as_millis()));
    if let Ok(p) = std::env::var("TECHNYONG_LOG") {
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(p) { let _ = f.write_all(line.as_bytes()); }
    }
}
#[tauri::command]
fn log(text: String) { note(&text); }

#[derive(Serialize, Clone, Copy)]
struct Area { x: i32, y: i32, w: i32, h: i32 }
#[derive(Serialize)]
struct Room { full: Area, work: Area, scale: f64 }
#[derive(Serialize)]
struct Start { scale: f64, icon: i32, rooms: Vec<Room>, todo: Option<String> }

static APP: OnceLock<tauri::AppHandle> = OnceLock::new();
/// 이미 떠 있는 정리하뇽을 부르는 신호
const CALL: u32 = WM_APP + 7;
static SCALE: OnceLock<f64> = OnceLock::new();
static STAGE: AtomicIsize = AtomicIsize::new(0);
static DESK: AtomicIsize = AtomicIsize::new(0);
static GRAB: AtomicBool = AtomicBool::new(false);
static HELD: AtomicBool = AtomicBool::new(false);
/// 항상 맨 위에 띄우기를 켰는지
static TOP: AtomicBool = AtomicBool::new(false);
/// 창 순서를 바꿔도 되는지. 꺼져 있으면 늘 바탕화면 바로 위에 머문다
static FLOAT: AtomicBool = AtomicBool::new(false);
/// 평소에 정리하뇽 창을 묶어 두는 바탕화면 창
static UNDER: AtomicIsize = AtomicIsize::new(0);
/// 집혀 있거나 항상 맨 위에 띄우기를 켰으면 다른 창 위로 올리고, 아니면 바탕화면 위로 내린다
fn stack() {
    let (h, up) = (HWND(STAGE.load(Relaxed) as _), HELD.load(Relaxed) || TOP.load(Relaxed));
    // 위에 있어야 하는데 Windows가 내려놓았으면 다시 올린다
    if FLOAT.load(Relaxed) == up && (!up || unsafe { GetWindowLongPtrW(h, GWL_EXSTYLE) } as u32 & WS_EX_TOPMOST.0 != 0) { return; }
    // 바탕화면에 묶여 있으면 바탕화면을 누를 때 함께 뒤로 밀린다. 위에 있는 동안은 풀어 둔다
    if up { unsafe { SetWindowLongPtrW(h, GWLP_HWNDPARENT, 0); } }
    // 내릴 때는 맨 위 속성을 풀고 맨 아래로 보낸다
    let to: &[HWND] = if up { &[HWND_TOPMOST] } else { &[HWND_NOTOPMOST, HWND_BOTTOM] };
    FLOAT.store(true, Relaxed);
    for a in to { unsafe { let _ = SetWindowPos(h, Some(*a), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER); } }
    if !up { unsafe { SetWindowLongPtrW(h, GWLP_HWNDPARENT, UNDER.load(Relaxed)); } }
    FLOAT.store(up, Relaxed);
}
const BOX: (f64, f64) = (360.0, 320.0);
fn scale() -> f64 { *SCALE.get().unwrap_or(&1.0) }

/// 모니터 목록. 주 모니터가 맨 앞이다
fn screens(app: &tauri::AppHandle) -> Vec<Room> {
    let main = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut all = app.available_monitors().unwrap_or_default();
    all.sort_by_key(|m| Some(*m.position()) != main);
    all.iter().map(|m| {
        let (p, s, w) = (m.position(), m.size(), m.work_area());
        Room { full: Area { x: p.x, y: p.y, w: s.width as i32, h: s.height as i32 }, work: Area { x: w.position.x, y: w.position.y, w: w.size.width as i32, h: w.size.height as i32 }, scale: m.scale_factor() }
    }).collect()
}
#[tauri::command]
fn rooms(app: tauri::AppHandle) -> Vec<Room> { screens(&app) }
#[tauri::command]
async fn start(app: tauri::AppHandle) -> Result<Start, String> {
    note("화면 시작"); let icon = com(|| Ok(View::open()?.metrics()?.0))?; note("아이콘 크기 읽음");
    Ok(Start { scale: scale(), icon, rooms: screens(&app), todo: std::env::var("TECHNYONG_DO").ok() })
}

/// 클릭을 받을지 정한다. 프레임워크에 맡기면 다른 속성까지 바뀐다
/// 자동 시험에서는 정리하뇽도 창도 화면에 보이지 않는다
pub fn unseen() -> bool { std::env::var_os("TECHNYONG_DIM").is_some() }
/// 창을 투명하게 띄운다. 클릭도 받지 않는다
pub fn vanish(w: &tauri::WebviewWindow) {
    let Ok(h) = w.hwnd() else { return }; let h = HWND(h.0 as _); style(h, false);
    unsafe { let _ = SetLayeredWindowAttributes(h, COLORREF(0), 0, LWA_ALPHA); let _ = SetWindowPos(h, Some(HWND_BOTTOM), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW); }
}
fn style(h: HWND, grab: bool) {
    let ex = WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | if grab { WINDOW_EX_STYLE(0) } else { WS_EX_TRANSPARENT };
    unsafe { SetWindowLongPtrW(h, GWL_EXSTYLE, ex.0 as isize); }
}

/// 창을 옮기고 마우스 위치를 돌려준다. grab이 꺼져 있으면 클릭이 바탕화면으로 간다
#[tauri::command]
fn step(x: i32, y: i32, grab: bool, held: bool) -> (i32, i32) {
    let h = HWND(STAGE.load(Relaxed) as _);
    if GRAB.swap(grab, Relaxed) != grab { style(h, grab); }
    let mut p = POINT::default();
    HELD.store(held, Relaxed); stack();
    unsafe {
        let _ = SetWindowPos(h, None, x, y, (BOX.0 * scale()) as i32, (BOX.1 * scale()) as i32, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        let _ = GetCursorPos(&mut p);
    }
    (p.x, p.y)
}
/// 정리하뇽이 보이는 자리인지 본다. 맨 위에 떠 있으면 어디서나 보인다
#[tauri::command]
fn seen(points: Vec<(i32, i32)>) -> Vec<bool> {
    if TOP.load(Relaxed) { return vec![true; points.len()]; }
    points.into_iter().map(|(x, y)| unsafe {
        let r = GetAncestor(WindowFromPoint(POINT { x, y }), GA_ROOT).0 as isize;
        r == DESK.load(Relaxed) || r == STAGE.load(Relaxed)
    }).collect()
}

/// 시험용 파일과 폴더를 주 모니터의 빈 칸에 놓는다. 좌표는 화면 전체 기준이다
#[tauri::command]
async fn prepare(app: tauri::AppHandle) -> Result<Scene, String> {
    if !consent::agreed(&app) { return Err(consent::NO.into()); }
    let o = screens(&app).first().ok_or("모니터를 찾지 못했습니다")?.work;
    let scale = scale();
    com(move || {
        let (file, folder) = paths()?;
        let v = View::open()?;
        let before = v.items()?;
        let inside = folder.join(FILE);
        if !folder.exists() { std::fs::create_dir(&folder)?; desktop::notify_new(&folder, true); }
        if !file.exists() {
            if inside.exists() { desktop::move_new(&inside, &file)?; }
            else { std::fs::write(&file, "정리하뇽이 옮기는 시험용 파일입니다. 지워도 됩니다.\r\n".repeat(160))?; desktop::notify_new(&file, false); }
        }
        v.wait(&folder, true, Duration::from_secs(5)); v.wait(&file, true, Duration::from_secs(5));
        let (icon, gap) = v.metrics()?;
        let icon = (icon as f64 * scale).round() as i32;
        let others: Vec<_> = v.items()?.into_iter().filter(|i| i.path != file.to_string_lossy() && i.path != folder.to_string_lossy()).collect();
        note(&format!("아이콘 {icon}px 간격 {}x{} 자동정렬 {} 기존 {}개", gap.x, gap.y, v.auto_arrange(), others.len()));
        // 기존 아이콘의 칸에 맞춰 빈 칸을 찾는다
        let (bx, by) = others.first().map_or((o.x + 20, o.y + 2), |i| (i.x, i.y));
        let (right, bottom) = (o.x + o.w, o.y + o.h);
        let x0 = o.x + (bx - o.x).rem_euclid(gap.x); let y0 = o.y + (by - o.y).rem_euclid(gap.y);
        let free = |x: i32, y: i32| others.iter().all(|i| (i.x - x).abs() >= gap.x * 2 / 3 || (i.y - y).abs() >= gap.y * 2 / 3);
        let cols: Vec<i32> = (0..).map(|k| x0 + k * gap.x).take_while(|x| x + gap.x < right).collect();
        let mut rows: Vec<i32> = (0..).map(|k| y0 + k * gap.y).take_while(|y| y + gap.y < bottom).filter(|y| *y > o.y + 200).collect();
        let mid = (o.y + bottom) / 2; rows.sort_by_key(|y| (y - mid).abs());
        let spot = rows.iter().find_map(|&y| {
            let ok: Vec<i32> = cols.iter().copied().filter(|&x| free(x, y) && x > o.x + 100 && x < right - 200).collect();
            let (a, b) = (*ok.first()?, *ok.last()?);
            (b - a >= gap.x * 5).then(|| (a.max(b - gap.x * 8), b, y))
        });
        if let Some((a, b, y)) = spot { v.place(&file, a, y)?; v.place(&folder, b, y)?; }
        std::thread::sleep(Duration::from_millis(300));
        let now = v.items()?;
        let moved = before.iter().filter(|b| b.path != file.to_string_lossy() && b.path != folder.to_string_lossy() && !now.iter().any(|n| n.path == b.path && n.x == b.x && n.y == b.y)).count();
        note(&format!("자리가 바뀐 기존 아이콘 {moved}개"));
        let miss = || windows::core::Error::new(windows::Win32::Foundation::E_FAIL, "바탕화면에서 시험용 아이콘을 찾지 못했습니다");
        let (f, d) = (v.find(&file).ok_or_else(miss)?, v.find(&folder).ok_or_else(miss)?);
        note(&format!("파일 {},{} 폴더 {},{} 요청 {:?}", f.x, f.y, d.x, d.y, spot));
        let (w, h, px) = desktop::picture(&file, icon)?;
        let bytes = std::fs::metadata(&file)?.len();
        Ok(Scene { icon, file: f, folder: d, bytes, picture: Picture { w, h, px } })
    })
}

const BUSY: i32 = 0x80070020u32 as i32;

/// 다른 프로그램이 시험용 파일을 쓰고 있는지 본다. 파일은 건드리지 않는다
#[tauri::command]
async fn in_use() -> Result<bool, String> { com(|| Ok(desktop::in_use(&paths()?.0))) }

/// 드는 순간 실제 파일을 옮기고, 바탕화면에서 아이콘이 사라질 때까지 기다린다
#[tauri::command]
async fn lift(app: tauri::AppHandle) -> Result<(), String> {
    if !consent::agreed(&app) { return Err(consent::NO.into()); }
    com(|| {
        let (file, folder) = paths()?;
        let v = View::open()?;
        let n = v.count();
        if desktop::in_use(&file) { note("사용 중"); return Err(windows::core::Error::new(windows::core::HRESULT(BUSY), "사용 중")); }
        note("이동 시작");
        desktop::move_new(&file, &folder.join(FILE))?;
        note("파일 이동 끝");
        let gone = v.wait_less(n, Duration::from_secs(3));
        note(&format!("아이콘 사라짐 {gone}"));
        Ok(())
    })
}

/// 메뉴 문구. 한국어, 영어 순서다
/// 정리 수준의 번호와 이름. 보이는 순서대로 적는다. 번호는 저장해 둔 값이므로 바꾸지 않는다
const LEVELS: [(usize, (&str, &str)); 5] = [(0, ("구경만", "Just watch")), (4, ("종류별로 모으기", "Gather by type")), (1, ("자리만 정돈", "Line up icons")), (2, ("있는 폴더에 넣기", "Use my folders")), (3, ("폴더까지 만들기", "Make new folders"))];
const HOLD: (&str, &str) = ("Windows 자동 정렬 끄기", "Turn off Windows auto arrange");
const BEGIN: (&str, &str) = ("정리 시작", "Start tidying");
const PAST: (&str, &str) = ("옮긴 기록 보기", "History");
const TIDY: (&str, &str) = ("정리 수준", "Tidying level");
const ASK: (&str, &str) = ("AI로 정리 요청하기", "Ask AI to tidy");
const AUTO: (&str, &str) = ("알아서 정리하기", "Tidy on its own");
const NAMES: (&str, &str) = ("폴더 이름 정하기", "Folder names");
const MODE: (&str, &str) = ("정리하뇽 모드", "Mode");
const EASY: (&str, &str) = ("느긋느긋 정리하뇽", "Easy Deskling");
const ZIPPY: (&str, &str) = ("호다닥 정리하뇽", "Zippy Deskling");
const SKIN: (&str, &str) = ("바탕화면 테마", "Desktop theme");
const DUPES: (&str, &str) = ("똑같은 파일", "Identical files");
const DAILY: (&str, &str) = ("하루에 한 번 확인", "Check once a day");
const CHECK: (&str, &str) = ("지금 확인하기", "Check now");
const PEEK: (&str, &str) = ("사진·영상 미리보기", "Photo and video previews");
const DEMO: (&str, &str) = ("시험용 파일 옮기기", "Move a test file");
const ABOUT: (&str, &str) = ("정리하뇽 정보", "About Deskling");
const CONTACT: (&str, &str) = ("개발자 문의", "Contact the developer");
const FRONT: (&str, &str) = ("항상 맨 위에 띄우기", "Always on top");
const AWAY: (&str, &str) = ("정리하뇽 숨기기", "Hide Deskling");
const BACK: (&str, &str) = ("정리하뇽 부르기", "Call Deskling");
const QUIT: (&str, &str) = ("정리하뇽 종료", "Quit Deskling");
static ENGLISH: AtomicBool = AtomicBool::new(false);
static LEVEL: AtomicUsize = AtomicUsize::new(0);
static HIDDEN: AtomicBool = AtomicBool::new(false);
pub fn english() -> bool { ENGLISH.load(Relaxed) }
fn tr(t: (&'static str, &'static str)) -> &'static str { if english() { t.1 } else { t.0 } }

struct Items { front: CheckMenuItem<tauri::Wry>, hold: CheckMenuItem<tauri::Wry>, auto: CheckMenuItem<tauri::Wry>, dupes: Submenu<tauri::Wry>, daily: CheckMenuItem<tauri::Wry>, levels: Vec<CheckMenuItem<tauri::Wry>>, menu: Menu<tauri::Wry>, mode: Submenu<tauri::Wry>, easy: CheckMenuItem<tauri::Wry>, zippy: CheckMenuItem<tauri::Wry>, peek: CheckMenuItem<tauri::Wry>, hide: MenuItem<tauri::Wry>, tidy: Submenu<tauri::Wry>, plain: Vec<(MenuItem<tauri::Wry>, (&'static str, &'static str))> }
/// 언어를 바꾸고 메뉴, 창 제목, 열린 창에 알린다
#[tauri::command]
fn set_lang(app: tauri::AppHandle, en: bool) {
    ENGLISH.store(en, Relaxed);
    if let Some(i) = app.try_state::<Items>() {
        for (m, t) in &i.plain { let _ = m.set_text(tr(*t)); }
        for (m, t) in i.levels.iter().zip(LEVELS) { let _ = m.set_text(tr(t.1)); } let _ = i.hold.set_text(tr(HOLD)); let _ = i.front.set_text(tr(FRONT));
        let _ = i.auto.set_text(tr(AUTO)); let _ = i.dupes.set_text(tr(DUPES)); let _ = i.daily.set_text(tr(DAILY));
        let _ = i.mode.set_text(tr(MODE)); let _ = i.easy.set_text(tr(EASY)); let _ = i.zippy.set_text(tr(ZIPPY)); let _ = i.peek.set_text(tr(PEEK)); let _ = i.tidy.set_text(tr(TIDY)); let _ = i.hide.set_text(tr(if HIDDEN.load(Relaxed) { BACK } else { AWAY }));
        let names: Vec<String> = i.menu.items().unwrap_or_default().iter().map(|k| match k { MenuItemKind::MenuItem(m) => m.text(), MenuItemKind::Submenu(m) => m.text(), MenuItemKind::Check(m) => m.text(), _ => Ok("-".into()) }.unwrap_or_default()).collect();
        note(&format!("메뉴 문구 {}", names.join(", ")));
    }
    if let Some(t) = app.tray_by_id("tray") { let _ = t.set_tooltip(Some(tr(("정리하뇽", "Deskling")))); }
    for w in ["plan", "history", "about", "contact", "resume", "welcome", "dupes", "skin", "folders", "ai"] { if let Some(x) = app.get_webview_window(w) { let _ = x.set_title(panel::title(w)); } }
    let _ = app.emit("lang", en);
}
/// 트레이 메뉴의 체크 표시를 맞춘다
#[tauri::command]
fn mark_fast(app: tauri::AppHandle, on: bool) { if let Some(i) = app.try_state::<Items>() { let _ = i.easy.set_checked(!on); let _ = i.zippy.set_checked(on); } }

pub fn check_auto(app: &tauri::AppHandle, on: bool) { if let Some(i) = app.try_state::<Items>() { let _ = i.auto.set_checked(on); } note(&format!("알아서 정리하기 {on}")); }

#[tauri::command]
fn mark_peek(app: tauri::AppHandle, on: bool) { if let Some(i) = app.try_state::<Items>() { let _ = i.peek.set_checked(on); } panel::set_peek(&app, on); }

/// 항상 맨 위에 띄우기를 켜고 끈다
#[tauri::command]
fn mark_top(app: tauri::AppHandle, on: bool) { TOP.store(on, Relaxed); stack(); if let Some(i) = app.try_state::<Items>() { let _ = i.front.set_checked(on); } }

/// 메뉴가 Esc와 바깥 클릭에 닫히게 키보드를 가져온다. 클릭은 웹뷰 프로세스가 받아서 그냥은 허락되지 않는다
fn take_keys() {
    unsafe {
        let (me, them) = (GetCurrentThreadId(), GetWindowThreadProcessId(GetForegroundWindow(), None));
        let joined = them != 0 && them != me && AttachThreadInput(me, them, true).as_bool();
        let _ = SetForegroundWindow(HWND(STAGE.load(Relaxed) as _));
        if joined { let _ = AttachThreadInput(me, them, false); }
    }
}

#[derive(serde::Serialize)]
struct Look { folder: bool, font: bool, smooth: bool, peek: bool, first_peek: bool, changed: bool }
#[tauri::command]
fn skin_state() -> Look { let (s, peek) = (skin::load(), skin::peek()); Look { folder: s.folder, font: s.font, smooth: s.smooth, peek, first_peek: s.seen.unwrap_or(peek), changed: s.folder || s.font || s.smooth || s.seen.is_some() } }
/// 동의한 뒤 처음 켤 때 회색 뿔 테마를 적용한다. 동의 전과 연습용에서는 바탕화면을 바꾸지 않는다
pub fn begin_skin(app: &tauri::AppHandle) {
    if panel::practice().is_some() || unseen() || !consent::agreed(app) { return; }
    let app = app.clone();
    std::thread::spawn(move || {
        let a = app.clone(); let Some(r) = skin::begin(move || a.asset_resolver().get("fonts/PretendardVariable.ttf".into()).map(|f| f.bytes)) else { return };
        note(&format!("처음 테마 {}", r.as_ref().err().map_or("적용", |e| e))); let s = skin::load();
        let _ = app.emit("skin", ("folder", r.is_ok(), s.folder, s.font, s.smooth, skin::peek()));
    });
}
/// 바탕화면 테마를 바꾼다. 연달아 누르면 누른 순서대로 하나씩 하고, 끝날 때마다 창과 정리하뇽에게 알린다
#[tauri::command]
fn set_skin(app: tauri::AppHandle, which: String, on: bool) -> Result<(), String> {
    static JOBS: std::sync::OnceLock<std::sync::Mutex<std::sync::mpsc::Sender<(String, bool)>>> = std::sync::OnceLock::new();
    if panel::practice().is_some() { return Err("연습용에서는 테마를 바꾸지 않습니다".into()); }
    let jobs = JOBS.get_or_init(|| {
        let (tx, rx) = std::sync::mpsc::channel::<(String, bool)>();
        std::thread::spawn(move || for (which, on) in rx {
            let a = app.clone();
            let r = if which == "off" { skin::reset() } else { skin::set(&which, on, move || a.asset_resolver().get("fonts/PretendardVariable.ttf".into()).map(|f| f.bytes)).map(|_| ()) };
            if let Err(e) = &r { note(&format!("테마를 바꾸지 못함 {e}")); }
            let s = skin::load(); note(&format!("테마 {which} 폴더 {} 글꼴 {} 부드럽게 {} 미리보기 {}", s.folder, s.font, s.smooth, skin::peek()));
            let _ = app.emit("skin", (which, r.is_ok(), s.folder, s.font, s.smooth, skin::peek()));
        });
        std::sync::Mutex::new(tx)
    });
    jobs.lock().map_err(|e| e.to_string())?.send((which, on)).map_err(|e| e.to_string())
}

/// Windows의 아이콘 자동 정렬을 끄거나 다시 켠다. 연습용과 자동 시험에서는 실제 바탕화면을 바꾸지 않는다
pub fn hold(app: &tauri::AppHandle, on: bool) -> Result<(), String> {
    note(&format!("Windows 자동 정렬 끄기 {on}"));
    if panel::practice().is_none() && !unseen() { com(move || { let v = View::open()?; if v.auto_arrange() == on { v.set_auto(!on)?; } Ok(()) })?; }
    mark_hold(app); Ok(())
}
/// Windows의 아이콘 자동 정렬이 꺼져 있는지 읽는다
#[tauri::command]
async fn desk_held() -> Result<bool, String> { com(|| Ok(!View::open()?.auto_arrange())) }
#[tauri::command]
async fn desk_hold(app: tauri::AppHandle, on: bool) -> Result<(), String> { hold(&app, on)?; let _ = app.emit("hold", on); Ok(()) }
/// 바탕화면의 우클릭 메뉴에서 바꿨을 수도 있어 볼 때마다 다시 읽는다
fn mark_hold(app: &tauri::AppHandle) { if let (Some(i), Ok(on)) = (app.try_state::<Items>(), com(|| Ok(!View::open()?.auto_arrange()))) { let _ = i.hold.set_checked(on); } }

/// 고른 정리 수준에 체크 표시를 한다
#[tauri::command]
fn mark_level(app: tauri::AppHandle, level: usize) { LEVEL.store(level, Relaxed); if let Some(i) = app.try_state::<Items>() { for (t, m) in LEVELS.iter().zip(&i.levels) { let _ = m.set_checked(t.0 == level); } } }

/// 정리하뇽을 우클릭했을 때 메뉴를 연다. 닫히면 쓰던 창으로 키보드를 돌려준다
#[tauri::command]
async fn popup(window: tauri::WebviewWindow) -> Result<(), String> {
    let before = unsafe { GetForegroundWindow() }.0 as isize;
    mark_hold(window.app_handle()); let menu = window.state::<Items>().menu.clone();
    let _ = window.run_on_main_thread(take_keys);
    window.popup_menu(&menu).map_err(|e| e.to_string())?;
    unsafe { if GetForegroundWindow().0 as isize == STAGE.load(Relaxed) { let _ = SetForegroundWindow(HWND(before as _)); } }
    Ok(())
}

/// 창을 숨기거나 다시 보인다
#[tauri::command]
fn visible(app: tauri::AppHandle, on: bool) {
    unsafe { let _ = ShowWindow(HWND(STAGE.load(Relaxed) as _), if on { SW_SHOWNOACTIVATE } else { SW_HIDE }); }
    HIDDEN.store(!on, Relaxed);
    if let Some(i) = app.try_state::<Items>() { let _ = i.hide.set_text(tr(if on { AWAY } else { BACK })); }
}

#[tauri::command]
fn finish(app: tauri::AppHandle) { note("끝"); app.exit(0); }

/// 웹 화면이 모니터를 따라 배율을 바꾸지 않게 한다. 바꾸게 두면 배율이 다른 모니터를 오간 뒤 옛 장면이 확대된 채 남는다
fn fix_scale(c: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller, k: f64) {
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Controller3; use windows_core::Interface;
    let r = c.cast::<ICoreWebView2Controller3>().and_then(|c| unsafe { c.SetShouldDetectMonitorScaleChanges(false)?; c.SetRasterizationScale(k) });
    note(&match r { Ok(()) => format!("배율 {k}로 고정"), Err(e) => format!("배율을 고정하지 못함 {e}") });
}
/// 배율이 다른 모니터로 넘어가도 창 크기를 그대로 둔다
unsafe extern "system" fn keep_size(h: HWND, m: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    if m == WM_DPICHANGED { return LRESULT(0); }
    if m == CALL { if let Some(a) = APP.get() { let _ = a.emit("call", ()); panel::open(a, if consent::asked(a) { "about" } else { "welcome" }); } return LRESULT(0); }
    if m == WM_MOUSEACTIVATE { return LRESULT(MA_NOACTIVATE as isize); }
    // 클릭해도 다른 창 위로 올라오지 않는다. 집혀 있거나 항상 맨 위에 띄울 때만 예외다
    if m == WM_WINDOWPOSCHANGING && !FLOAT.load(Relaxed) {
        let p = &mut *(l.0 as *mut WINDOWPOS);
        if !p.flags.contains(SWP_NOZORDER) { p.hwndInsertAfter = HWND_BOTTOM; }
    }
    DefSubclassProc(h, m, w, l)
}

fn main() {
    // 앱을 지울 때 설치 프로그램이 부른다. 테마만 되돌리고 끝낸다
    if std::env::args().any(|a| a == "--reset-theme") { unsafe { let _ = windows::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); } let _ = skin::leave(); return; }
    let _ = START.set(Instant::now());
    // 이미 떠 있으면 하나 더 띄우지 않는다
    let _one = unsafe { CreateMutexW(None, true, w!("TechnyongDesktop")) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS { note("이미 실행 중");
        // 다른 프로그램의 창도 제목이 같을 수 있어 종류까지 맞는 창을 찾는다. 앱 아이콘을 다시 누르면 정보 창이 열리고, 숨어 있던 정리하뇽도 나온다
        unsafe { if let Ok(h) = FindWindowW(w!("Tauri Window"), w!("정리하뇽")) { let _ = PostMessageW(Some(h), CALL, WPARAM(0), LPARAM(0)); } }
        return;
    }
    tauri::Builder::default()
        .manage(panel::Tidy::default())
        .invoke_handler(tauri::generate_handler![log, start, rooms, step, seen, prepare, lift, in_use, mark_fast, mark_peek, mark_top, mark_level, panel::tidy_place, set_skin, skin_state, desk_held, desk_hold, set_lang, panel::contact, panel::mail_app, consent::consent_state, consent::consent_set, consent::pick_level, popup, visible, finish, panel::panel, panel::tidy_plan, panel::plan_usual, panel::spots_undo, ai::ai_state, ai::ai_agree, ai::ai_pick, ai::ai_told, ai::ai_page, ai::ai_key, ai::ai_forget, ai::ai_login, ai::ai_login_stop, ai::ai_ask, ai::ai_stop, panel::tidy_apply, panel::tidy_auto, panel::tidy_keep, panel::folder_names, panel::folder_rename, panel::mark_auto, panel::tidy_history, panel::tidy_undo, panel::tidy_drop, panel::tidy_stop, panel::tidy_flush, panel::rest_look, panel::rest_go, panel::rest_drop, panel::tidy_progress, panel::carry_next, panel::carry_lift, panel::carry_drop, panel::board_items, panel::board_picture, panel::board_preview, dupes::dupes_find, dupes::dupes_waiting, dupes::dupes_bin])
        .setup(|app| {
            let m = app.primary_monitor()?.ok_or("모니터를 찾지 못했습니다")?;
            let k = m.scale_factor(); note("시작");
            let _ = SCALE.set(k);
            wake(true);
            let win = WebviewWindowBuilder::new(app, "stage", WebviewUrl::App("index.html".into()))
                .title("정리하뇽").transparent(true).decorations(false).shadow(false).resizable(false)
                .skip_taskbar(true).focused(false).focusable(false).visible(false)
                .additional_browser_args(BROWSER).build()?;
            note("창 생김"); win.with_webview(move |w| fix_scale(&w.controller(), k))?;
            // 바탕화면 바로 위에 둔다. 다른 창을 가리지 않는다
            let desk = com(|| Ok(View::open()?.root()))?; note("바탕화면 찾음");
            let h = HWND(win.hwnd()?.0 as _);
            let mut under = desk;
            // 연습용 폴더를 지정했으면 바탕화면과 정리하뇽 사이에 연습용 바탕화면을 깐다
            let wa = m.work_area();
            if let Some(b) = panel::board((wa.position.x, wa.position.y, wa.size.width as i32, wa.size.height as i32), k) {
                let w = WebviewWindowBuilder::new(app, "board", WebviewUrl::App("board.html".into())).title("연습용 바탕화면").transparent(true).decorations(false).shadow(false).resizable(false)
                    .skip_taskbar(true).focused(false).focusable(false).visible(false).additional_browser_args(BROWSER).build()?;
                let b_h = HWND(w.hwnd()?.0 as _); let ((x, y), (cx, cy)) = (b.pos(), b.size());
                unsafe {
                    SetWindowLongPtrW(b_h, GWLP_HWNDPARENT, desk); style(b_h, false); let _ = SetLayeredWindowAttributes(b_h, COLORREF(0), if unseen() { 0 } else { 255 }, LWA_ALPHA);
                    SetWindowPos(b_h, Some(HWND_BOTTOM), x, y, cx, cy, SWP_NOACTIVATE | SWP_SHOWWINDOW)?;
                }
                under = b_h.0 as isize; note(&format!("연습용 바탕화면 {b:?}"));
            }
            UNDER.store(under, Relaxed); STAGE.store(h.0 as isize, Relaxed); DESK.store(desk, Relaxed);
            unsafe {
                let _ = SetWindowSubclass(h, Some(keep_size), 1, 0);
                SetWindowLongPtrW(h, GWLP_HWNDPARENT, under);
                style(h, false);
                let _ = SetLayeredWindowAttributes(h, COLORREF(0), if unseen() { 0 } else { 255 }, LWA_ALPHA);
                let (w, t) = ((BOX.0 * k) as i32, (BOX.1 * k) as i32);
                SetWindowPos(h, Some(HWND_BOTTOM), m.position().x + (m.size().width as i32 - w) / 2, m.position().y + m.size().height as i32 - t * 3 / 2, w, t, SWP_NOACTIVATE | SWP_SHOWWINDOW)?;
            }
            let demo = MenuItem::with_id(app, "demo", tr(DEMO), true, None::<&str>)?;
            let easy = CheckMenuItem::with_id(app, "easy", tr(EASY), true, true, None::<&str>)?;
            let zippy = CheckMenuItem::with_id(app, "zippy", tr(ZIPPY), true, false, None::<&str>)?;
            let mode = Submenu::with_items(app, tr(MODE), true, &[&easy, &zippy])?;
            let peek = CheckMenuItem::with_id(app, "peek", tr(PEEK), true, true, None::<&str>)?;
            let hide = MenuItem::with_id(app, "hide", tr(AWAY), true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", tr(QUIT), true, None::<&str>)?;
            let plan = MenuItem::with_id(app, "plan", tr(BEGIN), true, None::<&str>)?;
            let ask = MenuItem::with_id(app, "ai", tr(ASK), true, None::<&str>)?;
            let names = MenuItem::with_id(app, "folders", tr(NAMES), true, None::<&str>)?;
            let past = MenuItem::with_id(app, "history", tr(PAST), true, None::<&str>)?;
            let about = MenuItem::with_id(app, "about", tr(ABOUT), true, None::<&str>)?;
            panel::watch(app.handle().clone());
            let levels = LEVELS.iter().map(|(k, s)| CheckMenuItem::with_id(app, format!("level{k}"), tr(*s), true, false, None::<&str>)).collect::<Result<Vec<_>, _>>()?;
            let tidy = Submenu::with_id(app, "tidy", tr(TIDY), true)?;
            for i in &levels { tidy.append(i)?; }
            let skin = MenuItem::with_id(app, "skin", tr(SKIN), true, None::<&str>)?;
            let daily = CheckMenuItem::with_id(app, "daily", tr(DAILY), true, dupes::daily(), None::<&str>)?; let check = MenuItem::with_id(app, "dupes", tr(CHECK), true, None::<&str>)?;
            let dupes = Submenu::with_items(app, tr(DUPES), true, &[&daily, &check])?; dupes::watch(app.handle().clone());
            let auto = CheckMenuItem::with_id(app, "auto", tr(AUTO), true, false, None::<&str>)?;
            let hold = CheckMenuItem::with_id(app, "hold", tr(HOLD), true, false, None::<&str>)?; let contact = MenuItem::with_id(app, "contact", tr(CONTACT), true, None::<&str>)?;
            let front = CheckMenuItem::with_id(app, "top", tr(FRONT), true, false, None::<&str>)?;
            // 하는 일끼리 묶는다. 지금 할 일, 정리하는 방법, 바탕화면, 정리하뇽, 앱 순서다
            let gap = || PredefinedMenuItem::separator(app);
            let menu = Menu::with_items(app, &[&plan, &ask, &dupes, &past, &gap()?, &auto, &mode, &tidy, &names, &gap()?, &hold, &gap()?, &front, &hide, &gap()?, &about, &contact, &gap()?, &quit])?;
            // 맨 위 정리 시작을 굵게 보인다
            { use tauri::menu::ContextMenu; if let Ok(h) = menu.hpopupmenu() { unsafe { let _ = SetMenuDefaultItem(HMENU(h as _), 0, 1); } } }
            if std::env::var("TECHNYONG_DO").is_ok() { menu.insert(&demo, 10)?; } // 자동 시험에서만 쓴다
            if panel::practice().is_some() { menu.insert(&peek, 10)?; } else { menu.insert(&skin, 10)?; begin_skin(app.handle()); } // 테마를 쓰는 연습용 바탕화면에서만 보인다
            app.manage(Items { front, hold, auto, dupes, daily, levels, menu: menu.clone(), mode, easy, zippy, peek, hide, tidy, plain: vec![(ask, ASK), (check, CHECK), (skin, SKIN), (names, NAMES), (plan, BEGIN), (past, PAST), (demo, DEMO), (about, ABOUT), (contact, CONTACT), (quit, QUIT)] });
            let _ = APP.set(app.handle().clone());
            TrayIconBuilder::with_id("tray").icon(app.default_window_icon().ok_or("앱 아이콘이 없습니다")?.clone()).tooltip("정리하뇽")
                .menu(&menu).show_menu_on_left_click(false)
                .on_tray_icon_event(|t, e| if let TrayIconEvent::Enter { .. } = e { let a = t.app_handle().clone(); std::thread::spawn(move || mark_hold(&a)); } else if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { let _ = t.app_handle().emit("hide", ()); })
                .on_menu_event(|app, e| match e.id.as_ref() { "quit" => app.exit(0), "easy" => { let _ = app.emit("fast", false); } "zippy" => { let _ = app.emit("fast", true); } "peek" => { let _ = app.emit("peek", ()); } "top" => { let _ = app.emit("top", ()); } "auto" => { let _ = app.emit("auto", ()); if !consent::agreed(app) { consent::ask(app, 2); } } "demo" => if consent::agreed(app) { let _ = app.emit("demo", ()); } else { consent::ask(app, 2) }, "hide" => { let _ = app.emit("hide", ()); }
                    "folders" => panel::open(app, "folders"), "ai" => panel::open(app, "ai"),
                    // 구경만 하던 중에 누르면 있는 폴더에 넣기로 바꿔 계획을 보인다
                    "plan" => if !consent::agreed(app) { consent::THEN.store(true, Relaxed); consent::ask(app, 2) } else { if LEVEL.load(Relaxed) == 0 { consent::pick(app, 2); } panel::open(app, "plan") },
                     "history" => panel::open(app, "history"), "about" => panel::open(app, "about"), "contact" => panel::open(app, "contact"),
                    "hold" => { let a = app.clone(); std::thread::spawn(move || { let on = com(|| Ok(View::open()?.auto_arrange())).unwrap_or(false); if let Err(e) = crate::hold(&a, on) { note(&format!("자동 정렬을 바꾸지 못함 {e}")); mark_hold(&a); } else { let _ = a.emit("hold", on); } }); }
                    "dupes" => panel::open(app, "dupes"), "skin" => panel::open(app, "skin"),
                    // 켜면 바로 한 번 찾아 보여 준다
                    "daily" => { let on = !dupes::daily(); dupes::set_daily(on); if let Some(i) = app.try_state::<Items>() { let _ = i.daily.set_checked(on); } if on { panel::open(app, "dupes"); } }
                    id => if let Some(k) = id.strip_prefix("level").and_then(|k| k.parse::<usize>().ok()) { consent::pick(app, k); } })
                .build(app)?;
            wake(false); note("준비 끝"); Ok(())
        })
        .run(tauri::generate_context!())
        .expect("정리하뇽을 시작하지 못했습니다");
}
