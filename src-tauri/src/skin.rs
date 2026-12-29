//! 실제 바탕화면 테마. 회색 폴더, 프리텐다드 이름, 부드러운 글자, 사진·영상 미리보기를 따로 켜고 끈다. 끄면 켜기 전으로 되돌린다
use crate::desktop::{self, wide};
use serde::{Deserialize, Serialize};
use std::{os::windows::fs::MetadataExt, path::{Path, PathBuf}, sync::Mutex};
use windows::{core::{w, HSTRING, PCWSTR}, Win32::{Foundation::{LPARAM, WPARAM}, Graphics::Gdi::*, Storage::FileSystem::*, System::Registry::*, UI::{Shell::*, WindowsAndMessaging::*}}};

const FACE: &str = "Pretendard Variable";
const HEAD: &str = "[.ShellClassInfo]\r\nIconResource=";
/// 이 표시가 있는 설정 파일만 지운다
const MARK: &str = "\r\n[Deskling]\r\nReadOnly=";
const ICONS: [(&str, &[u8]); 6] = [
    ("plain", include_bytes!("../icons/folder/plain.ico")), ("document", include_bytes!("../icons/folder/document.ico")), ("image", include_bytes!("../icons/folder/image.ico")),
    ("video", include_bytes!("../icons/folder/video.ico")), ("code", include_bytes!("../icons/folder/code.ico")), ("work", include_bytes!("../icons/folder/work.ico")),
];

/// 켜기 전의 이름 글꼴
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
struct Was { face: String, weight: i32, charset: u8, pitch: u8, quality: u8 }
#[derive(Serialize, Deserialize, Clone, Default, PartialEq, Debug)]
#[serde(default)]
pub struct Skin { pub folder: bool, pub font: bool, pub smooth: bool, was: Option<Was>, pub seen: Option<bool>, picked: bool, again: Option<[bool; 3]> }
static LOCK: Mutex<()> = Mutex::new(());

pub fn data() -> Option<PathBuf> { if let Some(p) = std::env::var_os("TECHNYONG_SKIN") { return Some(p.into()); } Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("app.deskling.desktop")) }
pub fn load() -> Skin { data().and_then(|d| std::fs::read_to_string(d.join("theme.json")).ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
fn save(s: &Skin) -> Result<(), String> {
    let d = data().ok_or("저장할 곳이 없음")?; let e = |e: std::io::Error| format!("테마를 저장하지 못함 {e}");
    std::fs::create_dir_all(&d).map_err(e)?; let t = d.join("theme.tmp");
    std::fs::write(&t, serde_json::to_string(s).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&t, d.join("theme.json")).map_err(e)
}

/// 하나를 켜거나 끈다. 되돌릴 값을 저장한 뒤에만 바꾼다
pub fn set(which: &str, on: bool, font: impl Fn() -> Option<Vec<u8>>) -> Result<Skin, String> {
    let _g = LOCK.lock().map_err(|e| e.to_string())?;
    let mut s = load(); if which != "peek" { (s.picked, s.again) = (true, None); }
    if which == "peek" {
        let now = peek(); if s.seen.is_none() && now != on { s.seen = Some(now); save(&s)?; }
        show(on)?; if s.seen == Some(on) { s.seen = None; save(&s)?; } return Ok(s);
    }
    // 회색 뿔 테마는 글꼴과 부드러운 글자까지 함께 켜고 끈다. 글꼴을 설치하지 못해도 나머지는 바꾼다
    if which == "folder" {
        let a = if on { install(font) } else { Ok(()) }; (s.folder, s.font, s.smooth) = (on, on && a.is_ok(), on);
        let b = letters(&mut s); let c = desktop::com(desktop::folder).and_then(|d| folders(&d, on)); return a.and(b).and(c).map(|_| s);
    }
    match which { "font" => s.font = on, "smooth" => s.smooth = on, _ => return Err("없는 테마".into()) }
    if which == "font" && on { install(font)?; }
    letters(&mut s)?; Ok(s)
}
/// 모두 켜기 전으로 되돌린다. 앱을 지울 때도 부른다
pub fn reset() -> Result<(), String> {
    let _g = LOCK.lock().map_err(|e| e.to_string())?;
    let mut s = load(); (s.folder, s.font, s.smooth, s.picked, s.again) = (false, false, false, true, None);
    if let Some(v) = s.seen { show(v)?; s.seen = None; save(&s)?; }
    let a = letters(&mut s); let b = desktop::com(desktop::folder).and_then(|d| folders(&d, false)); a.and(b)
}
/// 켜 둔 뒤에 새로 생긴 폴더에도 아이콘을 준다
pub fn fresh() { if let Ok(_g) = LOCK.try_lock() { if load().folder { let _ = desktop::com(desktop::folder).and_then(|d| folders(&d, true)); } } }

/// 앱을 지울 때 부른다. 다시 설치하면 쓰던 테마로 돌아오게 고른 것을 적어 둔다
pub fn leave() -> Result<(), String> {
    let old = load(); let r = reset(); let mut s = load();
    if keep(&old, &mut s) { save(&s)?; } r
}
fn keep(old: &Skin, s: &mut Skin) -> bool { let v = [old.folder, old.font, old.smooth]; if v.contains(&true) { (s.picked, s.again) = (false, Some(v)); } !s.picked }
/// 테마를 고른 적이 없으면 처음부터 회색 뿔 테마를 쓴다. 끈 적이 있으면 그대로 둔다
fn due(s: &Skin) -> Option<[bool; 3]> { if s.picked { None } else { Some(s.again.unwrap_or([true; 3])) } }
/// 켤 때마다 부른다. 처음이면 테마를 적용하고, 아니면 새로 생긴 폴더만 맞춘다. 처음 적용했을 때만 결과를 준다
pub fn begin(font: impl Fn() -> Option<Vec<u8>>) -> Option<Result<Skin, String>> {
    let Some([folder, face, smooth]) = due(&load()) else { fresh(); return None };
    let mut r = Ok(load());
    if folder { r = set("folder", true, &font); }
    for (k, v) in [("font", face), ("smooth", smooth)] { if v != folder { let n = set(k, v, &font); if r.is_ok() { r = n; } } }
    Some(r)
}

// ── 사진·영상 미리보기 ───────────────────────
/// 탐색기의 `아이콘은 항상 표시하고 미리 보기는 표시하지 않음` 설정. 켜져 있으면 미리보기가 없다
const ONLY_ICONS: i32 = 1 << 4;
pub fn peek() -> bool { let mut s = SHELLSTATEA::default(); unsafe { SHGetSetSettings(Some(&mut s), SSF_ICONSONLY, false); } s._bitfield2 & ONLY_ICONS == 0 }
fn show(on: bool) -> Result<(), String> {
    if peek() == on { return Ok(()); }
    let mut s = SHELLSTATEA::default(); if !on { s._bitfield2 = ONLY_ICONS; }
    unsafe { SHGetSetSettings(Some(&mut s), SSF_ICONSONLY, true); SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, None, None); }
    if peek() == on { Ok(()) } else { Err("미리보기 설정을 바꾸지 못함".into()) }
}

// ── 폴더 ────────────────────────────────────
fn mark(name: &str) -> &'static str {
    let n = name.trim().to_lowercase(); let is = |v: &[&str]| v.contains(&n.as_str());
    if is(&["document", "documents", "문서"]) { "document" } else if is(&["image", "images", "picture", "pictures", "그림", "사진", "이미지"]) { "image" } else if is(&["video", "videos", "영상", "동영상"]) { "video" }
    else if n.contains("code") || n.contains("coding") || n.contains("코드") { "code" } else if is(&["work", "작업"]) { "work" } else { "plain" }
}
fn read(ini: &Path) -> Option<String> {
    let b = std::fs::read(ini).ok()?; let b = b.strip_prefix(&[0xFF, 0xFE])?;
    String::from_utf16(&b.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>()).ok()
}
/// 정리하뇽이 쓴 그대로인 설정 파일인지 본다. 다른 내용이 더 있으면 사용자의 것으로 본다
fn mine(ini: &Path) -> Option<(bool, Option<u64>)> {
    let t = read(ini)?; let (a, b) = t.strip_prefix(HEAD)?.split_once(MARK)?;
    if a.contains('\n') { return None; }
    let (ro, t) = b.strip_suffix("\r\n")?.split_once("\r\nTime=").map_or((b.trim_end(), None), |(r, t)| (r, Some(t)));
    let t = match t { Some(t) => Some(t.parse().ok()?), None => None }; match ro { "0" => Some((false, t)), "1" => Some((true, t)), _ => None }
}
fn attr(p: &Path, v: u32) { let a = wide(p); unsafe { let _ = SetFileAttributesW(PCWSTR(a.as_ptr()), FILE_FLAGS_AND_ATTRIBUTES(v)); } }
fn tell(p: &Path) { let a = wide(p); unsafe { SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, Some(a.as_ptr() as _), None); } }
/// 탐색기는 수정 시각이 같으면 저장해 둔 옛 그림을 쓴다. 회색일 때만 2초 안에서 뒤로 두고, 끌 때 처음 시각으로 되돌린다
const SEC: u64 = 1_000_000_000;
/// 켤 때마다 겹치지 않는 시각이 되게 한다
fn shift() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.subsec_nanos() as u64 / 100 * 100) + SEC }
fn time(dir: &Path) -> Option<u64> { Some(std::fs::metadata(dir).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos() as u64) }
fn set_time(dir: &Path, t: u64) {
    use std::os::windows::fs::OpenOptionsExt;
    let _ = std::fs::OpenOptions::new().access_mode(0x100).custom_flags(0x0200_0000).open(dir).and_then(|d| d.set_modified(std::time::UNIX_EPOCH + std::time::Duration::from_nanos(t)));
}
/// 버전 관리 폴더의 개인용 제외 목록. 이 목록은 커밋에 들어가지 않는다. `.git`이 파일이면 가리키는 곳을 따라간다
fn exclude(dir: &Path) -> Option<PathBuf> {
    let mut g = dir.join(".git");
    if g.is_file() { let t = std::fs::read_to_string(&g).ok()?; g = dir.join(t.strip_prefix("gitdir:")?.trim()); if let Ok(c) = std::fs::read_to_string(g.join("commondir")) { g = g.join(c.trim()); } }
    g.join("HEAD").is_file().then(|| g.join("info").join("exclude"))
}
const SKIP: &[u8] = b"\n# Deskling\n/desktop.ini\n";
fn skip_at(b: &[u8]) -> Option<usize> { b.windows(SKIP.len()).position(|w| w == SKIP) }
/// 설정 파일이 커밋에 섞이지 않게 제외 목록에 적는다. 적지 못하면 그 폴더는 꾸미지 않는다
fn hide(dir: &Path) -> std::io::Result<()> {
    use std::io::Write; let p = exclude(dir).ok_or(std::io::ErrorKind::NotFound)?;
    match std::fs::read(&p) { Ok(b) if skip_at(&b).is_some() => return Ok(()), Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e), _ => {} }
    if let Some(d) = p.parent() { std::fs::create_dir_all(d)?; }
    std::fs::OpenOptions::new().append(true).create(true).open(&p)?.write_all(SKIP)
}
/// 제외 목록에서 정리하뇽이 적은 줄만 지운다
fn unhide(dir: &Path) {
    let Some(p) = exclude(dir) else { return }; let Ok(mut b) = std::fs::read(&p) else { return }; let Some(i) = skip_at(&b) else { return };
    b.drain(i..i + SKIP.len()); let _ = if b.is_empty() { std::fs::remove_file(&p) } else { std::fs::write(&p, b) };
}
fn dress(dir: &Path, icons: &Path) -> std::io::Result<bool> {
    let (at, ini) = (std::fs::symlink_metadata(dir)?.file_attributes(), dir.join("desktop.ini"));
    let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let head = format!("{HEAD}{},0{MARK}", icons.join(format!("{}.ico", mark(&name))).display());
    // 전에 만든 설정 파일이 다른 곳의 아이콘을 가리키면 새로 쓴다
    if let Some((_, t)) = mine(&ini) { if t.is_some() && read(&ini).is_some_and(|s| s.starts_with(&head)) || !strip(dir) { return Ok(false); } return dress(dir, icons); }
    // 숨김·시스템·연결 폴더, 이미 꾸민 폴더는 그대로 둔다
    if at & 0x10 == 0 || at & 0x406 != 0 || std::fs::symlink_metadata(&ini).is_ok() { return Ok(false); }
    let git = dir.join(".git").exists(); if git { hide(dir)?; }
    let t = time(dir).unwrap_or(0); let text = format!("{head}{}\r\nTime={t}\r\n", at & 1);
    let bytes: Vec<u8> = [0xFF, 0xFE].into_iter().chain(text.encode_utf16().flat_map(|c| c.to_le_bytes())).collect();
    // 읽기 전용 표시가 있어야 Windows가 설정 파일을 읽는다. 표시보다 파일이 앞서면 탐색기가 꾸미지 않은 폴더로 기억한다
    use std::{io::Write, os::windows::fs::OpenOptionsExt}; attr(dir, (at & 0x3327) | 1);
    let made = std::fs::OpenOptions::new().write(true).create_new(true).attributes(0x6).open(&ini).and_then(|mut f| f.write_all(&bytes));
    if made.is_err() { attr(dir, at & 0x3327); if git { unhide(dir); } } made?; Ok(true)
}
/// 정리하뇽이 만든 설정 파일만 지우고 폴더 속성을 되돌린다
pub fn strip(dir: &Path) -> bool {
    let ini = dir.join("desktop.ini"); let Some((was, t0)) = mine(&ini) else { return false }; let now = time(dir); let made = std::fs::metadata(&ini).ok().and_then(|m| m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos() as u64);
    attr(&ini, 0x80); if std::fs::remove_file(&ini).is_err() { attr(&ini, 0x6); return false; }
    unhide(dir);
    if !was { if let Ok(m) = std::fs::symlink_metadata(dir) { let v = m.file_attributes() & 0x3326; attr(dir, if v == 0 { 0x80 } else { v }); } }
    // 켜 둔 사이 폴더 안이 바뀌었으면 바뀐 시각을 그대로 둔다
    if let Some(n) = now { set_time(dir, t0.filter(|&t| t > 0 && (n > t && n - t < 60 * SEC || n.abs_diff(made) < SEC)).unwrap_or(n)); }
    true
}
fn redraw() { unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_FLUSH, None, None); } }
/// 회색이어야 하는데 노랗게 보이는 폴더
fn stale() -> Vec<PathBuf> { desktop::com(|| desktop::View::open()?.yellow()).unwrap_or_default().into_iter().filter(|p| mine(&p.join("desktop.ini")).is_some()).collect() }
/// 탐색기는 가끔 몇 폴더의 옛 노란 그림을 붙들고, 바로 다시 알려도 듣지 않는다. 2분 동안 화면을 확인해 남은 폴더에만 하나씩 알린다
/// 전체 새로 고침을 다시 부르면 모든 폴더가 노랗게 깜빡이고 처음부터 다시 그리므로 부르지 않는다. 그사이 또 바꾸면 새로 바꾼 쪽이 맡는다
fn again() {
    use std::sync::atomic::{AtomicU32, Ordering::SeqCst}; static TURN: AtomicU32 = AtomicU32::new(0);
    let me = TURN.fetch_add(1, SeqCst) + 1;
    std::thread::spawn(move || for wait in [1, 1, 2, 3, 5, 8, 8, 8, 8, 8, 10, 10, 15, 15, 20] {
        std::thread::sleep(std::time::Duration::from_secs(wait));
        for p in stale() { let Ok(_g) = LOCK.lock() else { return }; if TURN.load(SeqCst) != me { return; } tell(&p); std::thread::sleep(std::time::Duration::from_millis(60)); }
    });
}
/// 시각을 새로 바꿔 탐색기가 옛 그림을 쓰지 못하게 하고 알린다
fn poke(p: &Path) { if let Some((_, Some(t))) = mine(&p.join("desktop.ini")) { if t > 0 { set_time(p, t + shift()); } } tell(p); }
fn folders(desk: &Path, on: bool) -> Result<(), String> {
    let icons = data().ok_or("저장할 곳이 없음")?.join("icons-1");
    if on { std::fs::create_dir_all(&icons).map_err(|e| e.to_string())?; for (n, b) in ICONS { let p = icons.join(format!("{n}.ico")); if std::fs::metadata(&p).map_or(0, |m| m.len()) != b.len() as u64 { std::fs::write(p, b).map_err(|e| e.to_string())?; } } }
    let mut done = vec![];
    for p in std::fs::read_dir(desk).map_err(|e| e.to_string())?.flatten().map(|e| e.path()) {
        if if on { dress(&p, &icons).unwrap_or(false) } else { strip(&p) } { done.push(p); }
    }
    // 한꺼번에 알리면 탐색기가 일부를 놓친다. 설정을 읽은 뒤에 시각을 다시 바꿔 옛 그림이 남지 않게 하고 한 번 더 알린다
    let rest = |ms| std::thread::sleep(std::time::Duration::from_millis(ms));
    for k in 0..if done.is_empty() { 0 } else { 2 } { if k > 0 { rest(1500); } for p in &done { if on && k > 0 { poke(p); } else { tell(p); } rest(20); } }
    if !done.is_empty() { redraw(); again(); }
    Ok(())
}

// ── 글꼴 ────────────────────────────────────
const METRICS: PCWSTR = w!("Control Panel\\Desktop\\WindowMetrics");
/// Windows는 물어보면 글자 표현 값을 비워서 준다. 그 값은 저장된 설정에서 읽는다
fn get() -> Result<LOGFONTW, String> {
    let (mut f, mut r, n) = (LOGFONTW::default(), LOGFONTW::default(), size_of::<LOGFONTW>() as u32); let mut m = n;
    unsafe {
        SystemParametersInfoW(SPI_GETICONTITLELOGFONT, n, Some(&mut f as *mut _ as _), Default::default()).map_err(|e| e.message())?;
        if RegGetValueW(HKEY_CURRENT_USER, METRICS, w!("IconFont"), RRF_RT_REG_BINARY, None, Some(&mut r as *mut _ as _), Some(&mut m)).is_ok() && m == n && face(&r) == face(&f) { f.lfQuality = r.lfQuality; }
    }
    Ok(f)
}
fn put(f: &mut LOGFONTW) -> Result<(), String> {
    let n = size_of::<LOGFONTW>() as u32;
    unsafe {
        SystemParametersInfoW(SPI_SETICONTITLELOGFONT, n, Some(f as *mut _ as _), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE).map_err(|e| e.message())?;
        RegSetKeyValueW(HKEY_CURRENT_USER, METRICS, w!("IconFont"), REG_BINARY.0, Some(f as *const _ as _), n).ok().map_err(|e| e.message())
    }
}
fn face(f: &LOGFONTW) -> String { String::from_utf16_lossy(&f.lfFaceName).trim_end_matches('\0').split('\0').next().unwrap_or_default().to_string() }
fn wear(f: &mut LOGFONTW, name: &str) { f.lfFaceName = [0; 32]; for (a, b) in f.lfFaceName.iter_mut().take(31).zip(name.encode_utf16()) { *a = b; } }
/// 아이콘 이름의 글꼴과 가장자리 표현을 지금 고른 대로 맞춘다. 크기는 건드리지 않는다
fn letters(s: &mut Skin) -> Result<(), String> {
    let mut f = get()?;
    if s.was.is_none() && (s.font || s.smooth) { s.was = Some(Was { face: face(&f), weight: f.lfWeight, charset: f.lfCharSet.0, pitch: f.lfPitchAndFamily, quality: f.lfQuality.0 }); }
    let Some(was) = s.was.clone() else { return save(s) };
    save(s)?; let before = f;
    if s.font { wear(&mut f, FACE); f.lfWeight = 400; f.lfCharSet = DEFAULT_CHARSET; f.lfPitchAndFamily = 0; }
    else if face(&f) == FACE { wear(&mut f, &was.face); f.lfWeight = was.weight; f.lfCharSet = FONT_CHARSET(was.charset); f.lfPitchAndFamily = was.pitch; } // 그사이 사용자가 바꾼 글꼴은 그대로 둔다
    if s.smooth { f.lfQuality = ANTIALIASED_QUALITY; } else if f.lfQuality == ANTIALIASED_QUALITY { f.lfQuality = FONT_QUALITY(was.quality); }
    if f != before { put(&mut f)?; }
    if !s.font && !s.smooth { s.was = None; save(s)?; }
    Ok(())
}
/// 프리텐다드가 없으면 이 사용자에게만 설치한다
fn install(font: impl Fn() -> Option<Vec<u8>>) -> Result<(), String> {
    let (key, name) = (w!("Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts"), w!("Pretendard Variable (TrueType)"));
    for root in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] { if unsafe { RegGetValueW(root, key, name, RRF_RT_REG_SZ, None, None, None) }.is_ok() { return Ok(()); } }
    let dir = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or("글꼴을 둘 곳이 없음")?).join("Microsoft\\Windows\\Fonts"); let p = dir.join("PretendardVariable.ttf");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if !p.exists() { std::fs::write(&p, font().ok_or("글꼴을 찾지 못함")?).map_err(|e| e.to_string())?; }
    let a = wide(&p);
    unsafe {
        RegSetKeyValueW(HKEY_CURRENT_USER, key, name, REG_SZ.0, Some(a.as_ptr() as _), (a.len() * 2) as u32).ok().map_err(|e| e.message())?;
        if AddFontResourceW(&HSTRING::from(p.as_path())) == 0 { return Err("글꼴을 등록하지 못함".into()); }
        let _ = SendNotifyMessageW(HWND_BROADCAST, WM_FONTCHANGE, WPARAM(0), LPARAM(0));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn theme_is_on_from_the_start() {
        let old: Skin = serde_json::from_str(r#"{"folder":false,"font":false,"smooth":false,"was":null,"seen":null}"#).unwrap();
        assert_eq!(due(&Skin::default()), Some([true; 3])); assert_eq!(due(&old), Some([true; 3]));
        let off = Skin { picked: true, ..Default::default() }; assert_eq!(due(&off), None); // 직접 끈 뒤에는 다시 켜지 않는다
        // 지웠다가 다시 설치하면 쓰던 대로, 꺼 두었으면 꺼진 대로
        let mut s = off.clone(); assert!(keep(&Skin { folder: true, smooth: true, picked: true, ..Default::default() }, &mut s)); assert_eq!(due(&s), Some([true, false, true]));
        let mut s = off.clone(); assert!(!keep(&off, &mut s)); assert_eq!(due(&s), None);
    }
    /// 저장한 것이 없을 때 한 번만 적용하는지 본다. 직접 부를 때만 돈다
    #[test] #[ignore] fn begin_real_desktop() {
        let none = || None; let r = begin(none); println!("@처음 {r:?}"); let s = r.unwrap().unwrap(); assert!(s.folder && s.font && s.smooth && s.picked && s.again.is_none());
        assert!(begin(none).is_none() && load() == s);
    }
    /// 실제 바탕화면에서 테마를 껐다 켠다. 직접 부를 때만 돈다
    #[test] #[ignore] fn flip_real_desktop() {
        let d = desktop::com(desktop::folder).unwrap();
        let see = || desktop::com(|| desktop::View::open()?.yellow()).unwrap().into_iter().filter(|p| p.is_dir()).count(); unsafe { let _ = windows::Win32::UI::HiDpi::SetProcessDpiAwarenessContext(windows::Win32::UI::HiDpi::DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); } println!("@처음 노란 폴더 {}", see());
        folders(&d, false).unwrap(); std::thread::sleep(std::time::Duration::from_secs(1)); println!("@끔 {}", see()); folders(&d, true).unwrap(); let t = std::time::Instant::now();
        let mut n = 9; let mut last = 99; while t.elapsed().as_secs() < 125 && (n > 0 || t.elapsed().as_secs() < 12) { std::thread::sleep(std::time::Duration::from_secs(1)); n = stale().len(); if n != last { println!("@켠 뒤 {}초 남음 {n}", t.elapsed().as_secs()); last = n; } } assert_eq!(n, 0);
    }
    /// 진짜 저장소를 만들어 커밋에 섞이지 않는지, 끄면 제외 목록이 처음과 같은지 본다
    #[test] fn repositories_stay_clean() {
        let t = std::env::temp_dir().join(format!("deskling-git-{}", std::process::id())); let (a, b, c, icons) = (t.join("저장소"), t.join("작업 나무"), t.join("깨진 저장소"), t.join("icons"));
        for d in [&a, &icons, &c.join(".git")] { std::fs::create_dir_all(d).unwrap(); }
        let git = |d: &Path, v: &[&str]| { let o = std::process::Command::new("git").arg("-C").arg(d).args(["-c", "user.name=t", "-c", "user.email=t@t.invalid"]).args(v).output().unwrap(); assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr)); String::from_utf8_lossy(&o.stdout).into_owned() };
        git(&a, &["init", "-q"]); std::fs::write(a.join("a.txt"), "1").unwrap(); git(&a, &["add", "."]); git(&a, &["commit", "-qm", "1"]); git(&a, &["worktree", "add", "-q", "-b", "w", b.to_str().unwrap()]);
        let ex = a.join(".git/info/exclude"); for first in [Some(b"*.log".to_vec()), None] {
            match &first { Some(v) => std::fs::write(&ex, v).unwrap(), None => std::fs::remove_file(&ex).unwrap() }
            for d in [&a, &b] {
                assert!(dress(d, &icons).unwrap() && d.join("desktop.ini").exists()); assert_eq!(git(d, &["status", "--porcelain"]), ""); git(d, &["add", "-A"]); assert_eq!(git(d, &["ls-files"]).trim(), "a.txt");
                assert!(!dress(d, &icons).unwrap() && strip(d) && !d.join("desktop.ini").exists()); assert_eq!(std::fs::read(&ex).ok(), first); assert_eq!(git(d, &["status", "--porcelain"]), "");
            }
        }
        // 제외 목록을 찾지 못하는 저장소는 그대로 둔다
        assert!(dress(&c, &icons).is_err() && !c.join("desktop.ini").exists()); let _ = std::fs::remove_dir_all(&t);
    }
    #[test] fn folders_come_back_as_they_were() {
        let t = std::env::temp_dir().join(format!("deskling-skin-{}", std::process::id())); let (desk, icons) = (t.join("desk"), t.join("icons")); std::fs::create_dir_all(&icons).unwrap();
        for n in ["문서", "읽기 전용", "꾸민 폴더", "숨김", "저장소/.git"] { std::fs::create_dir_all(desk.join(n)).unwrap(); }
        std::fs::write(desk.join("파일.txt"), "1").unwrap(); std::fs::write(desk.join("꾸민 폴더/desktop.ini"), "[.ShellClassInfo]\r\nIconResource=a.ico,0\r\n").unwrap(); attr(&desk.join("읽기 전용"), 1); attr(&desk.join("숨김"), 2);
        let see = || { let mut v: Vec<_> = std::fs::read_dir(&desk).unwrap().map(|e| { let p = e.unwrap().path(); (p.clone(), std::fs::symlink_metadata(&p).unwrap().file_attributes(), std::fs::metadata(&p).unwrap().modified().unwrap(), std::fs::read(p.join("desktop.ini")).ok()) }).collect(); v.sort(); v };
        let first = see(); let done: Vec<_> = first.iter().filter(|p| dress(&p.0, &icons).unwrap_or(false)).map(|p| p.0.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(done, ["문서", "읽기 전용"]); assert!(read(&desk.join("문서/desktop.ini")).unwrap().contains("document.ico,0"));
        assert!(!dress(&desk.join("문서"), &icons).unwrap()); for p in &first { strip(&p.0); } assert_eq!(first, see());
        // 아이콘 자리가 달라지면 새로 쓰고, 그 뒤에도 처음대로 돌아온다
        let (doc, other) = (desk.join("문서"), t.join("other")); dress(&doc, &icons).unwrap(); assert!(dress(&doc, &other).unwrap() && read(&doc.join("desktop.ini")).unwrap().contains("other")); strip(&doc); assert_eq!(first, see());
        // 사용자가 설정 파일을 고쳤으면 지우지 않는다
        dress(&desk.join("문서"), &icons).unwrap(); let ini = desk.join("문서/desktop.ini"); let mut b = std::fs::read(&ini).unwrap(); b.extend("a=1\r\n".encode_utf16().flat_map(|c| c.to_le_bytes())); attr(&ini, 0x80); std::fs::write(&ini, b).unwrap();
        assert!(!strip(&desk.join("문서")) && ini.exists());
        for n in ["읽기 전용", "문서"] { attr(&desk.join(n), 0x80); } let _ = std::fs::remove_dir_all(&t);
    }
}
