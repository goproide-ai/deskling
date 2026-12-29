//! 무엇을 어디로 옮길지 정하고, 옮긴 기록을 남기고, 되돌린다. 삭제하거나 덮어쓰지 않는다
use crate::desktop;
use serde::{Deserialize, Serialize};
use std::{collections::{BTreeMap, HashSet}, io::Write, os::windows::fs::MetadataExt, path::{Path, PathBuf}, time::{SystemTime, UNIX_EPOCH}};

/// 정리 수준. 뒤로 갈수록 하는 일이 많다. 저장하는 번호는 at으로 읽는다
#[derive(Clone, Copy, PartialEq, PartialOrd, Debug)]
pub enum Level { Watch, Gather, Arrange, Existing, Create }
impl Level { pub fn at(n: usize) -> Option<Self> { [Level::Watch, Level::Arrange, Level::Existing, Level::Create, Level::Gather].get(n).copied() } }

pub struct Rule { pub english: bool, pub level: Level, pub keep: HashSet<PathBuf>, /** 사용자가 정한 폴더 이름. 열쇠는 종류의 영어 이름이다 */ pub names: Names }
pub type Names = BTreeMap<String, String>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Move { pub from: PathBuf, pub to: PathBuf, pub new_folder: bool, pub why: String }

/// 그대로 두는 파일 수. 같은 이름이 있음, 맞는 폴더를 정하지 못함
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
pub struct Left { pub same: usize, pub unsure: usize }
pub const BUSY: &str = "사용 중";
/// 안의 파일이 열려 있으면 Windows가 폴더를 옮겨 주지 않는다
pub const INSIDE: &str = "폴더를 옮길 수 없음. 안의 파일이 열려 있는지 확인하세요";

/// 겹치지 않는 번호. 화면에서도 정확히 다룰 수 있게 마이크로초로 센다
pub fn stamp() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering::SeqCst};
    static LAST: AtomicU64 = AtomicU64::new(0);
    let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |d| d.as_micros() as u64);
    LAST.try_update(SeqCst, SeqCst, |l| Some(now.max(l + 1))).map_or(now, |l| now.max(l + 1))
}

struct Kind { name: &'static str, en: &'static str, folders: &'static [&'static str], ext: &'static [&'static str] }
const KINDS: &[Kind] = &[
    Kind { name: "이미지", en: "Images", folders: &["이미지", "사진", "그림", "image", "images", "photo", "photos", "picture", "pictures"], ext: &["png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "tif", "tiff", "svg"] },
    Kind { name: "영상", en: "Videos", folders: &["영상", "동영상", "비디오", "video", "videos", "movie", "movies"], ext: &["mp4", "mov", "avi", "mkv", "wmv", "webm", "m4v"] },
    Kind { name: "문서", en: "Documents", folders: &["문서", "document", "documents", "docs"], ext: &["pdf", "doc", "docx", "hwp", "hwpx", "ppt", "pptx", "xls", "xlsx", "csv", "txt", "md", "rtf"] },
    Kind { name: "음악", en: "Music", folders: &["음악", "소리", "music", "audio", "sound", "sounds"], ext: &["mp3", "wav", "flac", "m4a", "aac", "ogg"] },
    Kind { name: "압축 파일", en: "Archives", folders: &["압축 파일", "압축", "zip", "archive", "archives"], ext: &["zip", "7z", "rar", "tar", "gz"] },
    Kind { name: "3D", en: "3D", folders: &["3d", "모델링", "models"], ext: &["3dm", "blend", "stl", "obj", "fbx", "glb", "gltf", "step", "stp", "3mf", "skp"] },
];
/// 같은 종류가 이만큼 모여야 새 폴더를 만든다
const ENOUGH: usize = 2;
pub const NAMED: &str = "이름이 같은 폴더";

fn ext(p: &Path) -> String { p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() }
fn name(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() }
fn kind(p: &Path) -> Option<&'static Kind> { let e = ext(p); KINDS.iter().find(|k| k.ext.contains(&e.as_str())) }
/// 미리보기로 보여 줄 파일. 사진은 false, 영상은 true
pub fn film(p: &Path) -> Option<bool> { match kind(p)?.en { "Images" => Some(false), "Videos" => Some(true), _ => None } }
fn generic(folder: &str) -> bool { let f = folder.trim().to_lowercase(); KINDS.iter().any(|k| k.folders.contains(&f.as_str())) }

/// 파일 이름에 폴더 이름이 낱말로 들어 있는지 본다. node 폴더에 nodes.png를 넣지 않는다
fn names(stem: &str, folder: &str) -> bool {
    let (s, f) = (stem.to_lowercase(), folder.trim().to_lowercase());
    if f.chars().count() < if f.is_ascii() { 3 } else { 2 } || f.chars().all(|c| !c.is_alphabetic()) { return false; }
    s.match_indices(&f).any(|(i, m)| {
        let edge = |c: Option<char>| c.is_none_or(|c| !c.is_alphabetic());
        edge(s[..i].chars().next_back()) && edge(s[i + m.len()..].chars().next())
    })
}

/// 옮겨도 되는 파일인지. 바로가기, 숨김 파일, 내려받는 중인 파일은 뺀다
fn movable(p: &Path, rule: &Rule) -> bool {
    let Ok(m) = std::fs::symlink_metadata(p) else { return false };
    let n = name(p);
    m.is_file() && m.file_attributes() & 0x6 == 0 && !n.starts_with("~$") && !n.starts_with('.')
        && !matches!(ext(p).as_str(), "lnk" | "url" | "ini" | "tmp" | "part" | "crdownload")
        && !rule.keep.contains(p)
}

/// 종류 하나와 넣을 폴더. 이름 정하기 창에 보인다
#[derive(Serialize)]
pub struct Place { pub key: &'static str, kind: &'static str, ext: &'static [&'static str], folder: String, custom: bool, exists: bool, enough: usize }
pub fn places(dir: &Path, own: &Names, english: bool) -> Vec<Place> {
    let there: Vec<String> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.path().is_dir()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    KINDS.iter().map(|k| {
        let mine = own.get(k.en); let found = there.iter().find(|n| match mine { Some(m) => same(n, m), None => k.folders.contains(&n.trim().to_lowercase().as_str()) });
        Place { key: k.en, kind: k.name, ext: k.ext, folder: found.or(mine).cloned().unwrap_or_else(|| if english { k.en } else { k.name }.into()), custom: mine.is_some(), exists: found.is_some(), enough: ENOUGH }
    }).collect()
}
fn same(a: &str, b: &str) -> bool { a.to_lowercase() == b.to_lowercase() }
pub fn kind_name(p: &Path) -> Option<&'static str> { kind(p).map(|k| k.name) }
pub fn is_kind(key: &str) -> bool { KINDS.iter().any(|k| k.en == key) }
/// Windows 폴더 이름으로 쓸 수 있는지 본다. 앞뒤 빈칸은 뺀다
pub fn folder_name(s: &str) -> Result<String, String> {
    let s = s.trim(); let stem = s.split('.').next().unwrap_or("").trim().to_uppercase();
    let taken = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (stem.len() == 4 && (stem.starts_with("COM") || stem.starts_with("LPT")) && stem.ends_with(|c: char| c.is_ascii_digit()));
    if s.is_empty() || s.chars().count() > 60 || s.starts_with('.') || s.ends_with('.') || taken || s.chars().any(|c| c.is_control() || "\\/:*?\"<>|".contains(c)) { return Err("폴더 이름으로 쓸 수 없는 글자나 이름입니다".into()); }
    Ok(s.into())
}

/// 옮길 목록을 정한다. 파일은 건드리지 않는다. 확실하지 않으면 목록에 넣지 않는다
pub fn plan(dir: &Path, rule: &Rule) -> std::io::Result<(Vec<Move>, Left)> {
    let mut left = Left::default();
    if rule.level < Level::Existing { return Ok((vec![], left)); }
    let mut all: Vec<PathBuf> = std::fs::read_dir(dir)?.filter_map(|e| Some(e.ok()?.path())).collect();
    all.sort();
    let folders: Vec<&PathBuf> = all.iter().filter(|p| std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x6 == 0) && !rule.keep.contains(*p)).collect();
    let (mut out, mut rest): (Vec<Move>, BTreeMap<String, (bool, Vec<&PathBuf>)>) = (vec![], BTreeMap::new());
    for f in &all {
        if !movable(f, rule) { continue; }
        let stem = f.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
        let by_name: Vec<_> = folders.iter().filter(|d| !generic(&name(d)) && names(&stem, &name(d))).collect();
        let k = kind(f);
        let by_kind: Vec<_> = folders.iter().filter(|d| k.is_some_and(|k| match rule.names.get(k.en) { Some(n) => same(&name(d), n), None => k.folders.contains(&name(d).trim().to_lowercase().as_str()) })).collect();
        let (d, why) = match (by_name.as_slice(), by_kind.as_slice(), k) {
            ([d], _, _) => (**d, NAMED.to_string()),
            ([], [d], Some(k)) => (**d, format!("{} 폴더", k.name)),
            ([], [], Some(k)) => { let own = rule.names.get(k.en); let e = rest.entry(own.cloned().unwrap_or_else(|| if rule.english { k.en } else { k.name }.into())).or_default(); e.0 |= own.is_some(); e.1.push(f); continue; }
            _ => { left.unsure += 1; continue; } // 맞는 폴더가 여럿이면 그대로 둔다
        };
        let to = d.join(name(f));
        if to.exists() { left.same += 1; } else { out.push(Move { from: f.clone(), to, new_folder: false, why }); }
    }
    for (k, (own, files)) in rest {
            let d = dir.join(&k);
            if rule.level < Level::Create || (files.len() < ENOUGH && !own) || d.exists() { left.unsure += files.len(); continue; }
            out.extend(files.iter().map(|f| Move { from: (*f).clone(), to: d.join(name(f)), new_folder: true, why: format!("{k} {}개", files.len()) }));
    }
    Ok((out, left))
}

/// AI에 알려 줄 수 있는 것. 옮겨도 되는 파일과 만들고 고친 때, 지금 있는 폴더 이름. 지금 있는 폴더 이름도 넣는다
#[derive(Default)]
pub struct Seen { pub folders: Vec<String>, pub files: Vec<Known> }
/// 때는 Windows가 세는 단위 그대로다
pub struct Known { pub path: PathBuf, pub made: u64, pub edited: u64 }
/// 이 PC의 시간으로 며칠인지. 2026-12-27처럼 적는다
pub fn day(t: u64) -> String {
    use windows::Win32::{Foundation::{FILETIME, SYSTEMTIME}, System::Time::{FileTimeToSystemTime, SystemTimeToTzSpecificLocalTime}};
    let (f, mut a, mut b) = (FILETIME { dwLowDateTime: t as u32, dwHighDateTime: (t >> 32) as u32 }, SYSTEMTIME::default(), SYSTEMTIME::default());
    if unsafe { FileTimeToSystemTime(&f, &mut a).and_then(|_| SystemTimeToTzSpecificLocalTime(None, &a, &mut b)) }.is_err() { return String::new(); }
    format!("{:04}-{:02}-{:02}", b.wYear, b.wMonth, b.wDay)
}
pub fn ticks(t: SystemTime) -> u64 { t.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64 / 100 + 116_444_736_000_000_000) }
fn plain(p: &Path) -> bool { std::fs::symlink_metadata(p).is_ok_and(|m| m.is_dir() && m.file_attributes() & 0x6 == 0) }
pub fn look_over(dir: &Path) -> std::io::Result<Seen> {
    let (mut s, rule) = (Seen::default(), Rule { english: false, level: Level::Create, keep: HashSet::new(), names: Names::new() });
    let mut all: Vec<PathBuf> = std::fs::read_dir(dir)?.filter_map(|e| Some(e.ok()?.path())).collect(); all.sort();
    for p in all {
        if plain(&p) { s.folders.push(name(&p)); continue; }
        if !movable(&p, &rule) { continue; }
        if let Ok(m) = std::fs::metadata(&p) { s.files.push(Known { path: p, made: m.creation_time(), edited: m.last_write_time() }); }
    }
    Ok(s)
}
/// 모을 때 나누는 종류. 문서는 앱마다 나눈다. 화면에 놓는 순서다
pub const SORTS: [&str; 13] = ["PDF", "한글", "워드", "엑셀", "파워포인트", "텍스트", "문서", "이미지", "영상", "음악", "압축 파일", "3D", "그 밖의 파일"];
pub fn sort(p: &Path) -> &'static str {
    match ext(p).as_str() { "pdf" => "PDF", "hwp" | "hwpx" => "한글", "doc" | "docx" | "rtf" => "워드", "xls" | "xlsx" | "csv" => "엑셀", "ppt" | "pptx" => "파워포인트", "txt" | "md" => "텍스트", _ => kind_name(p).unwrap_or("그 밖의 파일") }
}
/// 바탕화면에서 모을 수 있는 파일. 폴더, 바로가기, 숨김 파일은 뺀다
pub fn loose(dir: &Path) -> Vec<PathBuf> { look_over(dir).map_or(vec![], |s| s.files).into_iter().map(|f| f.path).collect() }
/// AI가 고른 번호와 폴더 이름을 옮길 목록으로 바꾼다. 보낸 파일이 아니거나, 겹치거나, 바탕화면 바로 아래 폴더가 아니면 뺀다
pub fn from_picks(dir: &Path, files: &[PathBuf], picks: &[(i64, String)]) -> (Vec<Move>, usize) {
    let there: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| plain(p)).collect();
    let (mut used, mut out, mut new) = (HashSet::new(), vec![], Vec::<String>::new());
    for (i, f) in picks {
        let Some(from) = usize::try_from(*i).ok().and_then(|i| files.get(i)) else { continue };
        let Ok(f) = folder_name(f) else { continue };
        let (d, new_folder) = match there.iter().find(|d| same(&name(d), &f)) {
            Some(d) => (d.clone(), false),
            // 같은 새 폴더를 대소문자만 다르게 적었으면 하나로 모은다
            None => { let f = match new.iter().find(|n| same(n, &f)) { Some(n) => n.clone(), None => { new.push(f.clone()); f } }; let d = dir.join(f); if d.exists() { continue; } (d, true) }
        };
        let to = d.join(name(from)); if d.parent() != Some(dir) || to.exists() || !used.insert(*i) { continue; }
        out.push(Move { from: from.clone(), to, new_folder, why: String::new() });
    }
    out.sort_by(|a, b| a.to.cmp(&b.to)); let n = out.len(); (out, picks.len() - n)
}

/// AI가 고른 합칠 폴더를 옮길 목록으로 바꾼다. 폴더째 다른 폴더 안에 넣는다. 넣는 폴더와 들어가는 폴더는 겹치지 않는다
pub fn from_merges(dir: &Path, picks: &[(String, String)], moves: &mut Vec<Move>) -> usize {
    let there: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| plain(p)).collect();
    let find = |n: &str| there.iter().find(|d| same(&name(d), n.trim())); let is = |a: &Path, b: &Path| same(&a.to_string_lossy(), &b.to_string_lossy());
    let (mut from, mut into): (Vec<PathBuf>, Vec<PathBuf>) = (vec![], moves.iter().filter_map(|m| Some(m.to.parent()?.to_path_buf())).collect()); let mut n = 0;
    for (a, b) in picks {
        let Some(a) = find(a) else { continue };
        let (d, new_folder) = match find(b) {
            Some(d) => (d.clone(), false),
            None => { let Ok(b) = folder_name(b) else { continue }; let d = dir.join(b); if d.exists() || d.parent() != Some(dir) { continue; } (into.iter().find(|x| is(x, &d)).cloned().unwrap_or(d), true) }
        };
        let to = d.join(name(a));
        if is(a, &d) || to.exists() || from.iter().any(|x| is(x, a) || is(x, &d)) || into.iter().any(|x| is(x, a)) { continue; }
        from.push(a.clone()); into.push(d); moves.push(Move { from: a.clone(), to, new_folder, why: String::new() }); n += 1;
    }
    picks.len() - n
}
/// 폴더 안에 바로 보이는 항목 수
pub fn inside(p: &Path) -> usize { std::fs::read_dir(p).map_or(0, |r| r.flatten().filter(|e| e.metadata().is_ok_and(|m| m.file_attributes() & 0x6 == 0)).count()) }

/// 종류별 개수. 자리 정돈 안내에 쓴다
pub fn groups(dir: &Path) -> Vec<(String, usize)> {
    let mut n = BTreeMap::new();
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path(); let Ok(m) = std::fs::symlink_metadata(&p) else { continue };
        if m.file_attributes() & 0x6 != 0 { continue; }
        let g = group(&p); *n.entry(g).or_insert(0) += 1;
    }
    n.into_iter().map(|(g, c)| (match g { 1 => "폴더", 2 => "바로가기", 99 => "그 밖의 파일", k => KINDS[k - 3].name }.to_string(), c)).collect()
}
pub fn group(p: &Path) -> usize { if p.is_dir() { 1 } else if matches!(ext(p).as_str(), "lnk" | "url") { 2 } else { KINDS.iter().position(|k| k.ext.contains(&ext(p).as_str())).map_or(99, |k| k + 3) } }

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Done { pub id: u64, pub batch: u64, pub from: PathBuf, pub to: PathBuf, pub at: u64, pub made: bool, pub spot: Option<(i32, i32)>, #[serde(default)] pub undone: bool }
#[derive(Serialize, Deserialize)]
enum Line { Move(Done), Undo(u64) }

/// 옮긴 기록. 한 줄에 하나씩 덧붙인다
pub struct History { file: PathBuf }
impl History {
    pub fn new(file: PathBuf) -> Self { Self { file } }
    pub fn path(&self) -> &Path { &self.file }
    fn add(&self, l: &Line) -> Result<(), String> {
        let e = |e: std::io::Error| format!("기록하지 못함 {e}");
        if let Some(d) = self.file.parent() { std::fs::create_dir_all(d).map_err(e)?; }
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&self.file).map_err(e)?;
        f.write_all(format!("{}\n", serde_json::to_string(l).map_err(|e| e.to_string())?).as_bytes()).and_then(|_| f.sync_data()).map_err(e)
    }
    /// 최근 것이 뒤에 온다. 옮기다 멈춘 기록은 뺀다
    pub fn list(&self) -> Vec<Done> {
        let mut out: Vec<Done> = vec![];
        for l in std::fs::read_to_string(&self.file).unwrap_or_default().lines().filter_map(|l| serde_json::from_str(l).ok()) {
            match l { Line::Move(d) => out.push(d), Line::Undo(id) => if let Some(d) = out.iter_mut().find(|d| d.id == id) { d.undone = true; } }
        }
        out.retain(|d| d.undone || !(d.from.exists() && !d.to.exists()));
        out
    }
    /// 사용자가 되돌린 파일은 다시 옮기지 않는다
    pub fn keep(&self) -> HashSet<PathBuf> { self.list().into_iter().filter(|d| d.undone).map(|d| d.from).collect() }

    pub fn apply(&self, m: &Move, spot: Option<(i32, i32)>, batch: u64) -> Result<Done, String> {
        if !m.from.exists() { return Err("파일이 없음".into()); }
        if desktop::in_use(&m.from) { return Err(BUSY.into()); }
        if m.to.exists() { return Err("같은 이름의 파일이 있음".into()); }
        let dir = m.to.parent().ok_or("폴더를 알 수 없음")?;
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_err(|e| e.to_string())?;
        let made = m.new_folder && !dir.exists();
        let d = Done { id: stamp(), batch, from: m.from.clone(), to: m.to.clone(), at: now.as_secs(), made, spot, undone: false };
        // 기록에 실패하면 옮기지 않는다
        self.add(&Line::Move(d.clone()))?;
        if made { std::fs::create_dir(dir).map_err(|e| e.to_string())?; desktop::notify_new(dir, true); }
        let whole = m.from.is_dir();
        if let Err(e) = desktop::move_new(&m.from, &m.to) {
            // 옮기지 못했으면 방금 만든 빈 폴더를 남기지 않는다
            if made && std::fs::remove_dir(dir).is_ok() { desktop::notify_gone(dir); }
            return Err(if whole { INSIDE.into() } else { e.message() });
        }
        if whole { crate::skin::strip(&m.to); } // 바탕화면에서만 쓰는 회색 아이콘 설정을 남기지 않는다
        Ok(d)
    }
    /// 되돌릴 수 있는지 본다. 파일은 건드리지 않는다
    pub fn can_undo(&self, id: u64) -> Result<Done, String> {
        let all = self.list();
        let d = all.iter().find(|d| d.id == id).ok_or("기록이 없음")?;
        if d.undone { return Err("이미 되돌림".into()); }
        if d.from.exists() { return Err("원래 자리에 같은 이름의 파일이 있음".into()); }
        if !d.to.exists() { return Err("옮긴 파일을 찾지 못함".into()); }
        if desktop::in_use(&d.to) { return Err(BUSY.into()); }
        Ok(d.clone())
    }
    pub fn undo(&self, id: u64) -> Result<Done, String> {
        let (d, all) = (self.can_undo(id)?, self.list());
        let whole = d.to.is_dir(); desktop::move_new(&d.to, &d.from).map_err(|e| if whole { INSIDE.into() } else { e.message() })?;
        self.add(&Line::Undo(id))?;
        // 정리하뇽이 만든 폴더만, 비어 있을 때만 치운다. 비어 있지 않으면 실패하고 그대로 남는다
        if let Some(dir) = d.to.parent() { if all.iter().any(|x| x.made && x.to.parent() == Some(dir)) && std::fs::read_dir(dir).is_ok_and(|r| r.flatten().all(|e| e.file_name() == "desktop.ini")) { crate::skin::strip(dir); if std::fs::remove_dir(dir).is_ok() { desktop::notify_gone(dir); } } }
        Ok(d)
    }
}

#[cfg(test)]
mod tests {
    use super::*; use std::time::Duration;
    /// AI가 엉뚱한 답을 해도 보낸 파일만, 바탕화면 바로 아래 폴더로만 간다
    #[test] fn ai_picks_are_checked() {
        let d = std::env::temp_dir().join(format!("technyong-picks-{}", std::process::id())); std::fs::create_dir_all(d.join("Photos")).unwrap();
        for n in ["a.png", "b.png", "c.png", "d.png", "글.txt", "Photos/b.png"] { std::fs::write(d.join(n), n).unwrap(); }
        let f: Vec<_> = ["a.png", "b.png", "c.png", "d.png"].iter().map(|n| d.join(n)).collect(); let p = |i: i64, s: &str| (i, s.to_string());
        let (m, no) = from_picks(&d, &f, &[p(0, "photos"), p(0, "새것"), p(1, "Photos"), p(9, "Photos"), p(-1, "Photos"), p(2, "Trip"), p(3, "trip"), p(2, "../밖"), p(2, "C:\\밖"), p(2, "가/나"), p(2, ".."), p(2, "CON"), p(2, ""), p(3, "글.txt")]);
        let mut got: Vec<_> = m.iter().map(|m| (name(&m.from), m.to.strip_prefix(&d).unwrap().to_string_lossy().replace('\\', "/"), m.new_folder)).collect(); got.sort();
        assert_eq!(got, [("a.png".into(), "Photos/a.png".into(), false), ("c.png".into(), "Trip/c.png".to_string(), true), ("d.png".to_string(), "Trip/d.png".into(), true)]); assert_eq!(no, 11);
        // 방금 만든 파일도 오늘 날짜와 함께 알린다. 폴더 안 파일은 알리지 않는다
        let (s, today) = (look_over(&d).unwrap(), day(ticks(SystemTime::now()))); assert_eq!((s.files.len(), s.folders), (5, vec!["Photos".to_string()]));
        assert!(today.len() == 10 && s.files.iter().all(|f| day(f.made) == today && day(f.edited) == today), "{today}"); assert!(folder_name(&today).is_ok());
        assert_eq!((loose(&d).len(), sort(Path::new("가.HWPX")), sort(Path::new("나.pdf")), sort(Path::new("다.xyz"))), (5, "한글", "PDF", "그 밖의 파일")); assert!(KINDS.iter().flat_map(|k| k.ext).all(|e| SORTS.contains(&sort(Path::new(&format!("a.{e}"))))));
        std::fs::remove_dir_all(d).unwrap();
    }
    #[test] fn folders_go_in_whole() {
        let t = tmp("merge"); let d = t.0.join("desk"); let h = History::new(t.0.join("history.jsonl"));
        for n in ["논문/2025", "학회", "연구", "강의", "수상", "수상/강의", "빈 폴더"] { std::fs::create_dir_all(d.join(n)).unwrap(); } for n in ["논문/2025/a.pdf", "학회/b.txt", "강의/c.txt", "z.txt"] { std::fs::write(d.join(n), n).unwrap(); }
        let p = |v: &[(&str, &str)]| v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>();
        // 없는 폴더, 자기 자신, 바깥, 같은 이름이 있는 곳, 돌고 도는 답, 두 번 넣기, 파일 이름은 뺀다
        let mut m = vec![Move { from: d.join("z.txt"), to: d.join("빈 폴더/z.txt"), new_folder: false, why: String::new() }];
        let no = from_merges(&d, &p(&[("논문", "연구"), ("연구", "논문"), ("연구", "연구"), ("없음", "연구"), ("학회", "../밖"), ("학회", "C:\\밖"), ("강의", "수상"), ("학회", "논문"), ("빈 폴더", "연구"), ("학회", "z.txt"), ("학회", "모음"), ("학회", "연구"), ("강의", "모음"), ("../desk", "연구")]), &mut m);
        assert_eq!(pairs(&d, &m), ["z.txt > 빈 폴더", "논문 > 연구", "학회 > 모음", "강의 > 모음"]); assert_eq!(no, 11); assert!(m[2].new_folder && !m[1].new_folder);
        let see = || { let (mut v, mut q) = (vec![], vec![d.clone()]); while let Some(p) = q.pop() { for e in std::fs::read_dir(p).unwrap() { let p = e.unwrap().path(); if p.is_dir() { q.push(p.clone()); } v.push((p.clone(), std::fs::read(&p).unwrap_or_default())); } } v.sort(); v };
        let first = see(); for x in &m { h.apply(x, None, 1).unwrap(); }
        assert_eq!(std::fs::read_to_string(d.join("연구/논문/2025/a.pdf")).unwrap(), "논문/2025/a.pdf"); assert!(!d.join("논문").exists() && d.join("모음/학회/b.txt").exists());
        for x in h.list().iter().rev() { h.undo(x.id).unwrap(); } assert_eq!(first, see()); // 새 폴더까지 치운다
        // 안의 파일이 열려 있으면 옮기지 않고, 만들려던 폴더도 남기지 않는다
        { use std::os::windows::fs::OpenOptionsExt; let _f = std::fs::OpenOptions::new().read(true).share_mode(1).open(d.join("학회/b.txt")).unwrap(); assert_eq!(h.apply(&m[2], None, 2).unwrap_err(), INSIDE); assert_eq!(first, see()); }
        assert_eq!((inside(&d.join("논문")), inside(&d.join("빈 폴더"))), (1, 0));
    }
    const DAY: u64 = 86400;
    struct Tmp(PathBuf);
    impl Drop for Tmp { fn drop(&mut self) { let _ = std::fs::remove_dir_all(&self.0); } }
    fn tmp(n: &str) -> Tmp { let p = std::env::temp_dir().join(format!("technyong-{n}-{}", std::process::id())); std::fs::create_dir_all(p.join("desk")).unwrap(); Tmp(p) }
    fn put(d: &Path, n: &str, days: u64) { let p = d.join(n); std::fs::write(&p, n).unwrap(); std::fs::File::options().write(true).open(&p).unwrap().set_modified(SystemTime::now() - Duration::from_secs(days * DAY)).unwrap(); }
    fn rule(level: Level) -> Rule { Rule { english: false, level, keep: HashSet::new(), names: Names::new() } }
    fn pairs(d: &Path, v: &[Move]) -> Vec<String> { v.iter().map(|m| format!("{} > {}", name(&m.from), m.to.parent().unwrap().strip_prefix(d).unwrap().display())).collect() }
    fn desk(n: &str) -> (Tmp, PathBuf) {
        let t = tmp(n); let d = t.0.join("desk");
        for f in ["Image", "Node", "포트폴리오", "강의"] { std::fs::create_dir(d.join(f)).unwrap(); }
        for f in ["a.png", "node 정리.docx", "nodes.docx", "포트폴리오_v2.pdf", "포트폴리오 강의.pdf", "앱.lnk", "~$a.docx", "이름없음.xyz", "사진.jpg"] { put(&d, f, 30); }
        put(&d, "어제.png", 1); put(&d.join("Image"), "사진.jpg", 30);
        for i in 0..5 { put(&d, &format!("m{i}.mp4"), 30); } for i in 0..4 { put(&d, &format!("s{i}.mp3"), 30); }
        (t, d)
    }
    #[test] fn levels() {
        let (_t, d) = desk("levels"); let go = |l| pairs(&d, &plan(&d, &rule(l)).unwrap().0);
        assert!(go(Level::Watch).is_empty() && go(Level::Gather).is_empty() && go(Level::Arrange).is_empty());
        let two = go(Level::Existing);
        // 바로가기, 임시 파일, 같은 이름, 폴더가 둘 맞는 파일은 빠진다
        assert_eq!(two, ["a.png > Image", "node 정리.docx > Node", "어제.png > Image", "포트폴리오_v2.pdf > 포트폴리오"]);
        let three = go(Level::Create);
        assert_eq!(plan(&d, &rule(Level::Existing)).unwrap().1, Left { same: 1, unsure: 12 });
        assert_eq!(three.len(), 13); assert!(three[4..9].iter().all(|s| s.ends_with("> 영상")) && three[9..].iter().all(|s| s.ends_with("> 음악")));
        // 영어로 쓰면 새 폴더 이름도 영어다. 만든 폴더는 다음에 같은 종류로 알아본다
        let en = plan(&d, &Rule { english: true, ..rule(Level::Create) }).unwrap().0; assert_eq!(pairs(&d, &en)[4..].iter().filter(|s| s.ends_with("> Videos")).count(), 5);
        assert!(KINDS.iter().all(|k| generic(k.en) && generic(k.name)));
    }
    #[test] fn chosen_folder_names() {
        let (_t, d) = desk("names"); let own = |a: &[(&str, &str)]| a.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect::<Names>();
        let go = |l, n: Names| pairs(&d, &plan(&d, &Rule { names: n, ..rule(l) }).unwrap().0);
        // 정한 이름의 폴더를 만들고, 있는 Image 폴더 대신 쓴다. 폴더를 만들지 않는 수준에서는 그대로 둔다
        let n = own(&[("Images", "그림 모음"), ("Videos", "작업 영상"), ("Music", "소리함")]);
        let v = go(Level::Create, n.clone()); for x in ["a.png > 그림 모음", "사진.jpg > 그림 모음", "m0.mp4 > 작업 영상", "s0.mp3 > 소리함"] { assert!(v.iter().any(|s| s == x), "{x} {v:?}"); }
        assert!(!go(Level::Existing, n.clone()).iter().any(|s| s.contains("모음"))); std::fs::create_dir(d.join("그림 모음")).unwrap(); assert!(go(Level::Existing, n.clone()).contains(&"a.png > 그림 모음".to_string()));
        let p = places(&d, &n, false); assert!(p[0].exists && p[0].custom && p[0].folder == "그림 모음" && !p[1].exists && p[2].folder == "문서" && !p[2].custom);
        for s in ["", " ", "a/b", "a\\b", "..", "끝.", "con", "COM1.txt", "a:b", ".숨김"] { assert!(folder_name(s).is_err(), "{s}"); } assert_eq!(folder_name(" 새 폴더 ").unwrap(), "새 폴더");
    }
    #[test] fn apply_and_undo() {
        let (t, d) = desk("undo"); let h = History::new(t.0.join("history.jsonl"));
        let see = || { let mut v = vec![]; let mut q = vec![d.clone()]; while let Some(p) = q.pop() { for e in std::fs::read_dir(p).unwrap() { let p = e.unwrap().path(); if p.is_dir() { q.push(p.clone()); } v.push((p.clone(), std::fs::read(&p).unwrap_or_default())); } } v.sort(); v };
        let before = see(); let moves = plan(&d, &rule(Level::Create)).unwrap().0;
        for m in &moves { h.apply(m, Some((1, 2)), 1).unwrap(); }
        assert_ne!(before, see()); assert_eq!(h.list().len(), 13); assert!(moves.iter().all(|m| m.to.exists() && !m.from.exists()));
        for x in h.list().iter().rev() { h.undo(x.id).unwrap(); }
        assert_eq!(before, see()); // 폴더와 내용까지 처음과 같다
        assert!(h.undo(h.list()[0].id).is_err());
        let r = Rule { keep: h.keep(), ..rule(Level::Create) }; assert!(plan(&d, &r).unwrap().0.is_empty());
    }
    #[test] fn never_overwrites() {
        let (t, d) = desk("over"); let h = History::new(t.0.join("history.jsonl"));
        let m = plan(&d, &rule(Level::Existing)).unwrap().0.remove(0);
        std::fs::write(&m.to, "남의 것").unwrap(); assert!(h.apply(&m, None, 1).is_err()); assert_eq!(std::fs::read_to_string(&m.to).unwrap(), "남의 것"); assert!(m.from.exists());
        std::fs::remove_file(&m.to).unwrap(); assert!(h.apply(&Move { from: d.join("없는 파일.png"), ..m.clone() }, None, 1).is_err()); assert!(h.list().is_empty()); let x = h.apply(&m, None, 1).unwrap();
        std::fs::write(&m.from, "새 파일").unwrap(); assert!(h.undo(x.id).is_err()); assert_eq!(std::fs::read_to_string(&m.from).unwrap(), "새 파일"); assert!(m.to.exists());
    }
    #[test] fn busy_and_kept_folder() {
        let (t, d) = desk("busy"); let h = History::new(t.0.join("history.jsonl")); let moves = plan(&d, &rule(Level::Create)).unwrap().0;
        { use std::os::windows::fs::OpenOptionsExt; let _f = std::fs::OpenOptions::new().read(true).share_mode(0).open(&moves[0].from).unwrap(); assert_eq!(h.apply(&moves[0], None, 1).unwrap_err(), "사용 중"); }
        assert!(h.list().is_empty());
        let v = moves.iter().find(|m| m.new_folder).unwrap(); let x = h.apply(v, None, 1).unwrap(); let dir = v.to.parent().unwrap(); std::fs::write(dir.join("사용자 파일.txt"), "1").unwrap();
        h.undo(x.id).unwrap(); assert!(dir.join("사용자 파일.txt").exists()); // 사용자가 넣은 파일이 있으면 폴더를 남긴다
    }
    /// 앱과 같은 화면 좌표를 쓴다
    fn aware() { use windows::Win32::UI::HiDpi::*; unsafe { let _ = SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2); } }
    /// 실제 바탕화면의 아이콘 자리를 출력한다. 옮기지 않는다
    #[test] #[ignore] fn icons() {
        aware();
        let mut v = desktop::com(|| desktop::View::open()?.items()).unwrap(); v.sort_by(|a, b| a.path.cmp(&b.path));
        for i in v { println!("@{}|{}|{}", i.path, i.x, i.y); }
    }
    /// icons가 출력한 자리로 되돌린다. 파일 이름은 ICONS로 받는다
    #[test] #[ignore] fn put_back() {
        aware();
        let s = std::fs::read_to_string(std::env::var("ICONS").unwrap()).unwrap();
        let v: Vec<_> = s.lines().filter_map(|l| { let mut p = l.split_once('@')?.1.rsplitn(3, '|'); let (y, x, path) = (p.next()?.trim().parse().ok()?, p.next()?.parse().ok()?, p.next()?.to_string()); Some(desktop::Item { path, x, y }) }).collect();
        assert!(v.len() > 5); desktop::com(move || desktop::View::open()?.place_all(&v)).unwrap();
    }
    /// 실제 바탕화면을 읽어 목록만 출력한다. 옮기지 않는다
    #[test] #[ignore] fn look() {
        let d = crate::desktop::com(crate::desktop::folder).unwrap();
        for l in [Level::Existing, Level::Create] { let v = plan(&d, &rule(l)).unwrap().0; println!("== {l:?} {}개", v.len()); for m in &v { println!("{} > {} ({})", name(&m.from), m.to.parent().unwrap().strip_prefix(&d).unwrap().display(), m.why); } }
    }
}
