//! 똑같은 파일 찾기. 바탕화면에 나와 있는 사본만 휴지통으로 보낸다. 폴더 안 파일은 비교에만 쓴다
use crate::{consent, desktop, panel, skin};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, fs::{File, Metadata}, io::Read, os::windows::fs::MetadataExt, path::{Path, PathBuf}, sync::{atomic::{AtomicUsize, Ordering::Relaxed}, Mutex}, time::{Duration, SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Emitter};
use windows::{core::PCWSTR, Win32::{System::Com::*, UI::Shell::*}};

const DAY: u64 = 86400;
/// 너무 큰 폴더에서 오래 걸리지 않게 둘러볼 개수를 정한다
const MOST: usize = 200_000;

#[derive(Clone, Debug, PartialEq)]
pub struct Extra { file: PathBuf, keep: PathBuf, size: u64 }

/// 인터넷에만 있는 파일은 읽는 순간 내려받는다. 건드리지 않는다
fn plain(m: &Metadata) -> bool { m.is_file() && m.len() > 0 && m.file_attributes() & (0x2 | 0x4 | 0x400 | 0x1000 | 0x4_0000 | 0x40_0000) == 0 }
fn text(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() }
/// 하루 안에 만들거나 고친 파일, 바로가기, 임시 파일은 보내지 않는다
fn loose(p: &Path, m: &Metadata, now: SystemTime) -> bool {
    let (n, e) = (text(p), p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default());
    let old = |t: std::io::Result<SystemTime>| t.ok().and_then(|t| now.duration_since(t).ok()).is_some_and(|d| d.as_secs() >= DAY);
    !n.starts_with("~$") && !n.starts_with('.') && !matches!(e.as_str(), "lnk" | "url" | "ini" | "tmp" | "part" | "crdownload") && old(m.created()) && old(m.modified())
}
/// 끝까지 읽어 한 글자라도 다르면 다른 파일로 본다
fn same(a: &Path, b: &Path) -> std::io::Result<bool> {
    let (mut a, mut b) = (File::open(a)?, File::open(b)?); let (mut x, mut y) = (vec![0; 1 << 20], vec![0; 1 << 20]);
    let fill = |f: &mut File, v: &mut [u8]| -> std::io::Result<usize> { let mut n = 0; while n < v.len() { match f.read(&mut v[n..])? { 0 => break, k => n += k } } Ok(n) };
    loop { let (n, m) = (fill(&mut a, &mut x)?, fill(&mut b, &mut y)?); if n != m || x[..n] != y[..m] { return Ok(false); } if n == 0 { return Ok(true); } }
}
/// `이름 (1)`, `이름 - 복사본`처럼 사본으로 보이는 이름
fn copied(p: &Path) -> bool {
    let s = p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    s.contains("복사본") || s.contains("- copy") || s.strip_suffix(')').and_then(|s| s.rsplit_once('(')).is_some_and(|(_, n)| !n.is_empty() && n.len() < 3 && n.bytes().all(|c| c.is_ascii_digit()))
}
/// 보낼 사본과 남길 파일을 짝지어 준다. 파일은 건드리지 않는다
pub fn find(desk: &Path, now: SystemTime) -> std::io::Result<Vec<Extra>> {
    struct One { path: PathBuf, top: bool, may: bool, at: SystemTime }
    let mut sizes: HashMap<u64, Vec<One>> = HashMap::new(); let mut dirs = vec![];
    for e in std::fs::read_dir(desk)?.flatten() {
        let (p, Ok(m)) = (e.path(), e.metadata()) else { continue };
        if m.is_dir() { if m.file_attributes() & 0x406 == 0 { dirs.push(p); } }
        else if plain(&m) { let may = loose(&p, &m, now); sizes.entry(m.len()).or_default().push(One { top: true, may, at: m.modified().unwrap_or(now), path: p }); }
    }
    sizes.retain(|_, v| v.iter().any(|o| o.may));
    let mut n = 0;
    while let Some(d) = dirs.pop() {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            n += 1; if n > MOST { dirs.clear(); break; }
            let Ok(m) = e.metadata() else { continue }; let name = e.file_name();
            if m.is_dir() { if m.file_attributes() & 0x406 == 0 && name != ".git" && name != "node_modules" { dirs.push(e.path()); } }
            else if plain(&m) { if let Some(v) = sizes.get_mut(&m.len()) { v.push(One { path: e.path(), top: false, may: false, at: m.modified().unwrap_or(now) }); } }
        }
    }
    let mut out = vec![];
    for (size, v) in sizes.into_iter().filter(|s| s.1.len() > 1) {
        let mut sets: Vec<Vec<One>> = vec![];
        for o in v { match sets.iter_mut().find(|s| same(&s[0].path, &o.path).unwrap_or(false)) { Some(s) => s.push(o), None => sets.push(vec![o]) } }
        for mut s in sets.into_iter().filter(|s| s.len() > 1) {
            // 폴더에 정리한 파일, 바로가기가 아닌 파일, 사본 이름이 아닌 파일, 오래된 파일 순으로 남긴다
            s.sort_by_key(|o| (o.top, crate::spots::what(&o.path.to_string_lossy()) == "shortcuts", copied(&o.path), o.at, text(&o.path).chars().count(), o.path.clone()));
            let keep = s[0].path.clone(); out.extend(s.into_iter().skip(1).filter(|o| o.may).map(|o| Extra { file: o.path, keep: keep.clone(), size }));
        }
    }
    out.sort_by(|a, b| a.file.cmp(&b.file)); Ok(out)
}

/// 휴지통으로 보낸다. 보내기 직전에 다시 비교한다
fn bin(x: &Extra) -> Result<(), String> {
    if !x.file.exists() { return Err("파일이 없음".into()); }
    if desktop::in_use(&x.file) { return Err("사용 중".into()); }
    if x.file == x.keep || !same(&x.file, &x.keep).unwrap_or(false) { return Err("그사이 내용이 달라짐".into()); }
    if let Some(d) = std::env::var_os("TECHNYONG_BIN") { return desktop::move_new(&x.file, &PathBuf::from(d).join(text(&x.file))).map_err(|e| e.message()); } // 시험용
    let p = x.file.clone();
    desktop::com(move || unsafe {
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
        // 휴지통에 넣을 수 없는 파일이면 바로 지우지 않고 Windows가 묻는다
        op.SetOperationFlags(FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_WANTNUKEWARNING | FOF_SILENT | FOFX_RECYCLEONDELETE)?;
        let a = desktop::wide(&p); let i: IShellItem = SHCreateItemFromParsingName(PCWSTR(a.as_ptr()), None)?;
        op.DeleteItem(&i, None)?; op.PerformOperations()
    })?;
    if x.file.exists() { Err("휴지통으로 보내지 못함".into()) } else { Ok(()) }
}

// ── 하루 한 번 ──────────────────────────────
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Daily { on: bool, last: u64 }
fn file() -> Option<PathBuf> { Some(skin::data()?.join("daily.json")) }
fn load() -> Daily { file().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
fn save(d: &Daily) { if let Some(p) = file() { let _ = p.parent().map(std::fs::create_dir_all); let _ = std::fs::write(p, serde_json::to_string(d).unwrap_or_default()); } }
fn secs() -> u64 { SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs()) }
pub fn daily() -> bool { load().on }
pub fn set_daily(on: bool) { save(&Daily { on, last: load().last }); }
/// 화면이 준비되기 전에 찾았을 때를 위해 개수를 기억한다
static WAITING: AtomicUsize = AtomicUsize::new(0);
#[tauri::command]
pub fn dupes_waiting() -> usize { WAITING.load(Relaxed) }
/// 켜 두었으면 하루에 한 번 찾아보고, 있으면 정리하뇽이 알린다. 스스로 보내지는 않는다
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || loop {
        let d = load();
        if d.on && consent::agreed(&app) && secs().saturating_sub(d.last) >= DAY {
            if let Ok(v) = panel::desk().and_then(|d| find(&d, SystemTime::now()).map_err(|e| e.to_string())) {
                save(&Daily { on: load().on, last: secs() }); crate::note(&format!("똑같은 파일 {}개", v.len()));
                WAITING.store(v.len(), Relaxed); if !v.is_empty() { let _ = app.emit("dupes", v.len()); }
            }
        }
        std::thread::sleep(Duration::from_secs(60));
    });
}

// ── 창 ──────────────────────────────────────
static LIST: Mutex<(u64, Vec<Extra>)> = Mutex::new((0, vec![]));
#[derive(Serialize)]
pub struct Row { name: String, keep: String, folder: String, size: u64 }
#[derive(Serialize)]
pub struct Found { id: u64, rows: Vec<Row>, can_move: bool, agreed: bool, practice: bool }
#[tauri::command]
pub async fn dupes_find(app: AppHandle) -> Result<Found, String> {
    let agreed = consent::agreed(&app); let desk = panel::desk()?;
    let v = if agreed { let d = desk.clone(); tauri::async_runtime::spawn_blocking(move || find(&d, SystemTime::now())).await.map_err(|e| e.to_string())?.map_err(|e| e.to_string())? } else { vec![] };
    WAITING.store(0, Relaxed); if agreed { save(&Daily { on: load().on, last: secs() }); }
    let rows = v.iter().map(|x| Row { name: text(&x.file), keep: text(&x.keep), folder: x.keep.parent().and_then(|p| p.strip_prefix(&desk).ok()).map(|p| p.to_string_lossy().into_owned()).unwrap_or_default(), size: x.size }).collect();
    let id = crate::tidy::stamp(); *LIST.lock().map_err(|e| e.to_string())? = (id, v);
    Ok(Found { id, rows, can_move: panel::may_move(), agreed, practice: panel::practice().is_some() })
}
#[derive(Serialize)]
pub struct Sent { sent: usize, failed: Vec<(String, String)> }
/// 승인한 사본만 보낸다. 목록을 다시 만든 뒤라면 거절한다
#[tauri::command]
pub async fn dupes_bin(app: AppHandle, id: u64, picks: Vec<usize>) -> Result<Sent, String> {
    if !panel::may_move() { return Err(panel::BLOCKED.into()); }
    if !consent::agreed(&app) { return Err(consent::NO.into()); }
    let v = { let mut l = LIST.lock().map_err(|e| e.to_string())?; if l.0 != id { return Err("목록이 바뀌었습니다. 다시 확인하세요".into()); } l.0 = 0; std::mem::take(&mut l.1) };
    let v: Vec<Extra> = v.into_iter().enumerate().filter(|(i, _)| picks.contains(i)).map(|x| x.1).collect();
    if let Some(n) = panel::only() { if v.iter().any(|x| text(&x.file) != n) { return Err("시험용으로 정한 파일이 아닙니다".into()); } }
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = Sent { sent: 0, failed: vec![] };
        for x in v { match bin(&x) { Ok(()) => s.sent += 1, Err(e) => s.failed.push((text(&x.file), e)) } } s
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn only_true_copies_on_the_desktop() {
        let t = std::env::temp_dir().join(format!("deskling-dupes-{}", std::process::id())); let d = t.join("desk"); std::fs::create_dir_all(d.join("문서/안")).unwrap(); std::fs::create_dir_all(d.join(".git")).unwrap();
        let put = |n: &str, s: &str| std::fs::write(d.join(n), s).unwrap();
        for (n, s) in [("보고서.pdf", "aaaa"), ("보고서 (1).pdf", "aaaa"), ("보고서 - 복사본.pdf", "aaaa"), ("다른 것.pdf", "aaab"), ("사진.png", "bbbbb"), ("문서/안/정리한 사진.png", "bbbbb"), ("앱.lnk", "aaaa"), ("빈 파일.txt", ""), ("빈 파일 2.txt", ""), ("문서/a.txt", "cc"), ("문서/b.txt", "cc"), ("혼자.txt", "ddd")] { put(n, s); }
        // 방금 만든 파일은 보내지 않는다
        assert!(find(&d, SystemTime::now()).unwrap().is_empty());
        let later = SystemTime::now() + Duration::from_secs(2 * DAY); let v = find(&d, later).unwrap();
        let see: Vec<_> = v.iter().map(|x| format!("{} = {}", text(&x.file), x.keep.strip_prefix(&d).unwrap().display())).collect();
        assert_eq!(see, ["보고서 (1).pdf = 보고서.pdf", "보고서 - 복사본.pdf = 보고서.pdf", "사진.png = 문서\\안\\정리한 사진.png"]);
        // 보내기 직전에 내용이 달라졌으면 그대로 둔다
        put("보고서 (1).pdf", "aaaZ"); assert_eq!(bin(&v[0]).unwrap_err(), "그사이 내용이 달라짐"); std::fs::remove_file(&v[2].keep).unwrap(); assert!(bin(&v[2]).is_err() && v[2].file.exists());
        std::fs::remove_dir_all(&t).unwrap();
    }
    /// 휴지통 확인. 시험용 파일 하나를 실제 휴지통으로 보낸다
    #[test] #[ignore] fn real_bin() {
        let d = PathBuf::from(std::env::var("TECHNYONG_TRY").unwrap()); let (a, b) = (d.join("정리하뇽 휴지통 시험.txt"), d.join("남길 파일.txt"));
        for p in [&a, &b] { std::fs::write(p, "정리하뇽 시험").unwrap(); }
        bin(&Extra { file: a.clone(), keep: b.clone(), size: 1 }).unwrap(); assert!(!a.exists() && b.exists());
    }
}
