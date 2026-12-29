//! 승인 창, 히스토리 창, 연습용 바탕화면. 화면이 고른 번호만 받고, 경로는 여기서 만든 목록에서 찾는다
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use crate::{consent, desktop, spots::{self, Places, Wish}, tidy::*, Picture};
use serde::{Deserialize, Serialize};
use std::{collections::{HashMap, HashSet, VecDeque}, path::{Path, PathBuf}, sync::{Mutex, MutexGuard, OnceLock}, time::{Duration, Instant, SystemTime}};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

/// 실제 바탕화면의 파일을 옮겨도 되는지. 동의한 뒤에만 옮긴다
const LIVE: bool = true;
pub const BLOCKED: &str = "지금은 미리보기입니다. 실제 파일은 옮기지 않습니다";
const GONE: &str = "이미 처리함";

/// 연습용 폴더. 환경 변수로 지정했을 때만 쓴다
pub fn practice() -> Option<PathBuf> { std::env::var("TECHNYONG_DESK").ok().map(|s| PathBuf::from(s.replace('/', "\\"))).filter(|p| p.is_dir()) }
/// 시험할 때 옮겨도 되는 파일 이름 하나. 지정하면 다른 파일은 모두 거절한다
pub fn only() -> Option<String> { std::env::var("TECHNYONG_ONLY").ok() }
/// 연습용 폴더를 지정했는데 찾지 못하면 실제 바탕화면으로 넘어가지 않고 막는다
pub fn may_move() -> bool { if std::env::var_os("TECHNYONG_DESK").is_some() { practice().is_some() } else { LIVE || only().is_some() } }
/// 알아서 옮겨도 되는 실행인지. 시험용 환경 변수가 하나라도 있으면 따로 켜야 한다
fn auto_ok() -> bool { forced() || std::env::vars_os().all(|(k, _)| { let k = k.to_string_lossy().to_uppercase(); !k.starts_with("TECHNYONG_") || k == "TECHNYONG_DESK" }) }
fn forced() -> bool { std::env::var("TECHNYONG_AUTO").is_ok_and(|v| v == "1") }
static AUTO: AtomicBool = AtomicBool::new(false);
pub fn desk() -> Result<PathBuf, String> { practice().map_or_else(|| desktop::com(desktop::folder), Ok) }
/// 이 앱의 기록이 있는 곳
pub fn place(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().to_path_buf()) }
fn history(app: &AppHandle) -> Result<History, String> {
    if let Some(p) = std::env::var_os("TECHNYONG_HISTORY") { return Ok(History::new(p.into())); } // 시험용
    Ok(History::new(match practice() {
        Some(p) => p.with_file_name("history.jsonl"),
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("history.jsonl"),
    }))
}

#[derive(Clone)]
enum What { Move(Move), Undo(Done) }
#[derive(Clone)]
struct Task { id: u64, batch: u64, what: What, /** 사용자가 승인한 것이면 그때의 모습. 알아서 옮기는 것은 비워 둔다 */ mark: Option<Mark> }
impl Task {
    /// 지금 파일이 있는 곳
    fn now(&self) -> &Path { match &self.what { What::Move(m) => &m.from, What::Undo(d) => &d.to } }
}
/// 한 번 승인한 뒤의 진행 상황
#[derive(Default, Clone, Serialize)]
struct Run { total: usize, moved: usize, /** 옮긴 것 가운데 폴더 수 */ merged: usize, undone: usize, failed: Vec<(String, String)>, /** 자리를 바꾼 아이콘 수 */ placed: Option<usize>, unplaced: Option<String> }

#[derive(Default)]
pub struct Tidy(Mutex<Inner>);
#[derive(Default)]
struct Inner {
    plan: (u64, Vec<Move>, Option<Wish>), queue: VecDeque<Task>, hand: Option<Task>, waiting: Vec<(Task, u8)>, run: Run, errors: HashMap<u64, String>,
    /// 연습용 바탕화면의 칸. 파일마다 자리가 정해져 있다
    cells: HashMap<PathBuf, usize>,
    /// 옮기지 못한 파일. 앱을 켜 둔 동안 알아서 다시 옮기지 않는다
    skip: HashSet<PathBuf>,
    /// 알아서 옮긴 파일을 기록에서 묶는 번호와 마지막으로 쓴 때
    auto: Option<(u64, Instant)>,
    /// AI가 만든 계획. 요청한 말과 AI의 설명을 함께 둔다. 승인하거나 정리 시작을 다시 누르면 비운다
    asked: Option<Asked>,
    /// 파일을 다 옮긴 뒤에 맞출 자리와, 승인할 때의 아이콘 자리
    after: Option<(u64, Wish, Vec<desktop::Item>)>,
    /// 실제 바탕화면에서 지금 하는 일의 도착 자리
    aim: Option<(i32, i32)>,
    /// 지난번에 끝내지 못한 일. 사용자가 답할 때까지 그대로 둔다. 파일에서 읽기 전에는 None이다
    old: Option<Rest>,
    /// 파일에 마지막으로 적은 내용
    saved: String,
}
#[derive(Clone)]
pub struct Asked { pub moves: Vec<Move>, pub request: String, pub note: String, pub wish: Option<Wish> }
impl Inner {
    fn left(&self) -> usize { self.queue.len() + self.hand.is_some() as usize }
}
type Res<T> = Result<T, String>;
fn lock<'a>(s: &'a State<'_, Tidy>) -> Res<MutexGuard<'a, Inner>> { s.0.lock().map_err(|e| e.to_string()) }
/// 창들에 바뀐 것을 알린다
fn changed(app: &AppHandle) { if let Ok(mut i) = app.state::<Tidy>().0.lock() { save_rest(app, &mut i); } let _ = app.emit("tidy", ()); }
/// 정리하뇽에게 할 일을 알린다. call이면 숨어 있어도 나온다
fn work(app: &AppHandle, call: bool) { let _ = app.emit("work", call); }

fn text(p: &Path) -> String { p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() }
fn parent(p: &Path) -> String { p.parent().map(text).unwrap_or_default() }

// ── 이어서 하기 ─────────────────────────────
/// 승인할 때의 모습. 달라졌으면 이어서 옮기지 않는다. 폴더는 안이 바뀌어도 폴더째 옮기므로 폴더인지만 본다
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
struct Mark { dir: bool, len: u64, at: u64 }
fn mark(p: &Path) -> Option<Mark> { let m = std::fs::metadata(p).ok()?; Some(if m.is_dir() { Mark { dir: true, len: 0, at: 0 } } else { Mark { dir: false, len: m.len(), at: m.modified().map_or(0, ticks) } }) }
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
struct Later { batch: u64, mark: Mark, #[serde(flatten)] go: Move }
/// 승인했지만 아직 끝내지 못한 일. 앱이 꺼져도 남도록 파일에 적는다
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
struct Rest { #[serde(default)] moves: Vec<Later>, #[serde(default)] undos: Vec<u64>, #[serde(default)] wish: Option<Wish> }
impl Rest { fn empty(&self) -> bool { self.moves.is_empty() && self.undos.is_empty() && self.wish.is_none() } }
fn rest_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("resume.json")) }
/// 지난번에 남은 일. 처음 부를 때 파일에서 읽는다
fn old<'a>(app: &AppHandle, i: &'a mut Inner) -> &'a mut Rest {
    i.old.get_or_insert_with(|| { let s = rest_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).unwrap_or_default(); i.saved = s.clone(); serde_json::from_str(&s).unwrap_or_default() })
}
/// 아직 답하지 않은 지난번 일과 지금 남은 일을 함께 적는다. 달라졌을 때만 쓴다
fn save_rest(app: &AppHandle, i: &mut Inner) {
    let mut r = old(app, i).clone();
    for t in i.hand.iter().chain(&i.queue).chain(i.waiting.iter().map(|w| &w.0)) { match (&t.what, t.mark) { (What::Move(m), Some(mark)) => r.moves.push(Later { batch: t.batch, mark, go: m.clone() }), (What::Undo(d), _) => r.undos.push(d.id), _ => {} } }
    if let Some(a) = &i.after { r.wish = Some(a.1.clone()); }
    let s = if r.empty() { String::new() } else { serde_json::to_string(&r).unwrap_or_default() };
    if s == i.saved { return; }
    // 컴퓨터가 갑자기 꺼져도 반쯤 적힌 파일이 남지 않게 다 적은 뒤에 바꿔 넣는다
    let write = || -> Res<()> {
        let (p, e) = (rest_file(app)?, |e: std::io::Error| e.to_string());
        if s.is_empty() { return match std::fs::remove_file(&p) { Err(x) if x.kind() != std::io::ErrorKind::NotFound => Err(x.to_string()), _ => Ok(()) }; }
        if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
        let tmp = p.with_extension("tmp"); { use std::io::Write; let mut f = std::fs::File::create(&tmp).map_err(e)?; f.write_all(s.as_bytes()).map_err(e)?; f.sync_all().map_err(e)?; }
        std::fs::rename(&tmp, &p).map_err(e)
    };
    match write() { Ok(()) => i.saved = s, Err(e) => crate::note(&format!("남은 일을 적지 못함 {e}")) }
}
/// 이어서 옮겨도 되는지 다시 본다. 안 되면 까닭을 돌려준다
fn still(dir: &Path, l: &Later) -> Result<Move, &'static str> {
    let (m, home) = (&l.go, l.go.to.parent().ok_or("폴더를 알 수 없음")?);
    // 바탕화면에서 바로 아래 폴더로 가는 것만 받는다
    if m.from.parent() != Some(dir) || home.parent() != Some(dir) || m.from.file_name().is_none() || m.from.file_name() != m.to.file_name() || home.file_name().is_none() || home == m.from { return Err("폴더를 알 수 없음"); }
    let now = mark(&m.from).ok_or("파일이 없음")?;
    if now != l.mark { return Err("그사이 내용이 달라짐"); }
    if m.to.exists() { return Err("같은 이름의 파일이 있음"); }
    if !home.is_dir() && (!m.new_folder || home.exists()) { return Err("넣을 폴더가 없음"); }
    Ok(Move { new_folder: !home.exists(), ..m.clone() })
}
#[derive(Serialize)]
pub struct Remains { moves: Vec<(String, String, bool)>, undos: Vec<String>, gone: Vec<(String, String)>, arrange: bool, practice: bool }
/// 지난번에 남은 일을 다시 살펴 보여 준다. 할 수 있는 것이 없으면 지운다
#[tauri::command]
pub async fn rest_look(app: AppHandle, state: State<'_, Tidy>) -> Res<Option<Remains>> {
    if !may_move() || !consent::agreed(&app) { return Ok(None); }
    let mut i = lock(&state)?; let r = old(&app, &mut i).clone(); if r.empty() { return Ok(None); }
    let (dir, h) = (desk()?, history(&app)?); let mut v = Remains { moves: vec![], undos: vec![], gone: vec![], arrange: r.wish.is_some() && practice().is_none(), practice: practice().is_some() };
    for l in &r.moves { match still(&dir, l) { Ok(m) => v.moves.push((text(&m.from), parent(&m.to), l.mark.dir)), Err(e) => v.gone.push((text(&l.go.from), e.into())) } }
    let all = h.list(); for id in &r.undos { let Some(d) = all.iter().find(|d| d.id == *id && !d.undone) else { continue }; match h.can_undo(*id) { Err(e) if e != BUSY => v.gone.push((text(&d.to), e)), _ => v.undos.push(text(&d.to)) } }
    if v.moves.is_empty() && v.undos.is_empty() && !v.arrange { crate::note("지난번에 남은 일 가운데 할 수 있는 것이 없음"); i.old = Some(Rest::default()); save_rest(&app, &mut i); return Ok(None); }
    Ok(Some(v))
}
/// 이어서 한다. 그사이 없어지거나 달라진 것은 뺀다. 열어 볼 창 이름을 돌려준다
#[tauri::command]
pub async fn rest_go(app: AppHandle, state: State<'_, Tidy>) -> Res<&'static str> {
    if !may_move() { return Err(BLOCKED.into()); }
    if !consent::agreed(&app) { return Err(consent::NO.into()); }
    let (dir, all) = (desk()?, history(&app)?.list());
    let arrange = { let mut i = lock(&state)?; old(&app, &mut i).wish.is_some() } && practice().is_none();
    let was = if arrange { desktop::com(|| desktop::View::open()?.items())? } else { vec![] };
    let mut i = lock(&state)?; let r = std::mem::take(old(&app, &mut i)); if i.left() == 0 { i.run = Run::default(); }
    let busy: HashSet<PathBuf> = i.queue.iter().chain(&i.hand).chain(i.waiting.iter().map(|w| &w.0)).map(|t| t.now().to_path_buf()).collect(); let n = i.queue.len();
    for d in r.undos.iter().filter_map(|id| all.iter().find(|d| d.id == *id && !d.undone)).filter(|d| !busy.contains(&d.to)) { i.queue.push_back(Task { id: stamp(), batch: d.batch, what: What::Undo(d.clone()), mark: None }); }
    let undo = i.queue.len() > n;
    for l in r.moves.iter().filter(|l| !busy.contains(&l.go.from)) { if let Ok(m) = still(&dir, l) { i.queue.push_back(Task { id: stamp(), batch: l.batch, what: What::Move(m), mark: Some(l.mark) }); } }
    let (more, batch) = (i.queue.len() - n, stamp()); i.run.total += more;
    let later = arrange && i.after.is_none() && r.wish.is_some(); if later { i.after = r.wish.map(|w| (batch, w, was)); }
    drop(i); crate::note(&format!("이어서 하기 {more}개")); changed(&app); if more > 0 { work(&app, true); } if later { settle_later(app, batch); }
    Ok(if undo { "history" } else { "plan" })
}
/// 이어서 하지 않는다. 파일은 지금 자리에 그대로 둔다
#[tauri::command]
pub async fn rest_drop(app: AppHandle, state: State<'_, Tidy>) -> Res<()> { { let mut i = lock(&state)?; *old(&app, &mut i) = Rest::default(); } changed(&app); Ok(()) }

// ── 승인 창 ─────────────────────────────────
#[derive(Serialize)]
pub struct Row { /** 폴더면 안에 보이는 항목 수 */ inside: Option<usize>, name: String, folder: String, new_folder: bool, why: String, days: u64, kept: bool, kind: Option<&'static str>, named: bool }
#[derive(Serialize)]
pub struct Plan { /** 모을 파일의 이름, 종류, 그대로 둘지. 종류별로 모을 때 채운다 */ files: Vec<(String, &'static str, bool)>, /** 사용자가 정한 자리 */ at: Places, id: u64, can_move: bool, auto: bool, practice: bool, asked: Option<(String, String)>, rows: Vec<Row>, /** 지금 바탕화면에 있는 폴더 수 */ folders: usize, left: Left, groups: Vec<(String, usize)>, arrange: Option<Sketch> }

/// 옮길 목록을 만든다. 파일은 건드리지 않는다
#[tauri::command]
pub async fn tidy_plan(app: AppHandle, state: State<'_, Tidy>, level: usize) -> Res<Plan> {
    let level = Level::at(level).ok_or("없는 정리 수준")?;
    let level = if consent::agreed(&app) { level } else { Level::Watch }; // 동의 전에는 목록도 만들지 않는다
    let (dir, h, now) = (desk()?, history(&app)?, SystemTime::now());
    let mut inner = lock(&state)?;
    let mut keep = h.keep(); let asked = inner.asked.clone().filter(|_| consent::agreed(&app));
    if asked.is_some() { keep.clear(); } // 되돌린 파일도 사용자가 직접 부탁하면 다시 옮긴다
    keep.extend(inner.waiting.iter().map(|w| &w.0).chain(&inner.queue).map(|t| t.now().to_path_buf()));
    let (moves, left, no) = if let Some(Asked { moves: m, .. }) = &asked {
        // 답을 받은 뒤에 달라진 것은 뺀다
        (m.iter().filter(|m| m.from.exists() && !m.to.exists() && !keep.contains(&m.from)).map(|m| Move { new_folder: !m.to.parent().is_some_and(Path::exists), ..m.clone() }).collect(), Left::default(), HashSet::new())
    } else {
        let (m, l) = plan(&dir, &Rule { english: crate::english(), level, keep, names: names(&app) }).map_err(|e| e.to_string())?; (m, l, kept(&app))
    };
    let rows = moves.iter().map(|m| Row {
        inside: m.from.is_dir().then(|| inside(&m.from)),
        kept: no.contains(&m.from), kind: kind_name(&m.from), named: m.why == NAMED,
        name: text(&m.from), folder: parent(&m.to), new_folder: m.new_folder, why: m.why.clone(),
        days: std::fs::metadata(&m.from).and_then(|x| x.modified()).ok().and_then(|t| now.duration_since(t).ok()).map_or(0, |d| d.as_secs() / 86400),
    }).collect();
    let gather = level == Level::Gather && asked.is_none(); let no = kept(&app); let files: Vec<_> = if gather { loose(&dir).iter().map(|f| (text(f), sort(f), no.contains(f))).collect() } else { vec![] };
    let wish = if practice().is_some() || !consent::agreed(&app) { None } else if let Some(a) = &asked { a.wish.clone() } else if gather { (!files.is_empty()).then(|| Wish::kinds(&[])) } else { (level == Level::Arrange).then(Wish::usual) };
    let id = stamp(); inner.plan = (id, moves.clone(), wish.clone()); drop(inner);
    let arrange = wish.map(|w| sketch(&app, w, &moves)).transpose()?;
    Ok(Plan { at: if gather { places_at(&app) } else { Places::new() }, files, arrange, id, can_move: may_move(), auto: AUTO.load(Relaxed) && auto_ok(), practice: practice().is_some(), folders: if moves.iter().any(|m| m.from.is_dir()) { look_over(&dir).map_or(0, |s| s.folders.len()) } else { 0 }, asked: asked.map(|a| (a.request, a.note)), rows, left, groups: if level == Level::Arrange { groups(&dir) } else { vec![] } })
}

/// AI의 계획을 계획 창에 띄운다. 옮기는 것은 사용자가 확인한 뒤다
pub fn asked(app: &AppHandle, a: Asked) -> Res<()> { lock(&app.state::<Tidy>())?.asked = Some(a); show(app, "plan"); Ok(()) }
/// AI 계획을 치우고 보통 계획으로 돌아간다
#[tauri::command]
pub async fn plan_usual(app: AppHandle, state: State<'_, Tidy>) -> Res<()> { lock(&state)?.asked = None; changed(&app); Ok(()) }

/// 종류마다 사용자가 정한 폴더 이름
fn names_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("folders.json")) }
fn names(app: &AppHandle) -> Names { names_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str::<Names>(&s).ok()).unwrap_or_default().into_iter().filter(|(_, v)| folder_name(v).is_ok()).collect() }
#[tauri::command]
pub async fn folder_names(app: AppHandle) -> Res<Vec<Place>> { Ok(places(&desk()?, &names(&app), crate::english())) }
/// 이름을 비우면 처음 이름으로 돌아간다. 있는 폴더의 이름은 바꾸지 않는다
#[tauri::command]
pub async fn folder_rename(app: AppHandle, state: State<'_, Tidy>, key: String, name: String) -> Res<()> {
    if !is_kind(&key) { return Err("없는 종류".into()); }
    let one = lock(&state)?; let (p, mut all) = (names_file(&app)?, names(&app));
    if name.trim().is_empty() { all.remove(&key); } else { all.insert(key, folder_name(&name)?); }
    let (tmp, e) = (p.with_extension("tmp"), |e: std::io::Error| format!("기록하지 못함 {e}"));
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    std::fs::write(&tmp, serde_json::to_string(&all).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&tmp, &p).map_err(e)?;
    drop(one); changed(&app); Ok(())
}

/// 목록에서 체크를 푼 파일. 다시 체크할 때까지 알아서 옮기지 않는다
fn kept_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("keep.json")) }
fn kept(app: &AppHandle) -> HashSet<PathBuf> { kept_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
/// 잠근 상태에서만 부른다
fn keep(app: &AppHandle, files: Vec<PathBuf>, on: bool) -> Res<()> {
    let (p, mut all) = (kept_file(app)?, kept(app));
    for f in files { if on { all.insert(f); } else { all.remove(&f); } }
    let (tmp, e) = (p.with_extension("tmp"), |e: std::io::Error| format!("기록하지 못함 {e}"));
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    std::fs::write(&tmp, serde_json::to_string(&all).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&tmp, &p).map_err(e)
}
#[tauri::command]
pub async fn tidy_keep(app: AppHandle, state: State<'_, Tidy>, names: Vec<String>, on: bool) -> Res<()> {
    let dir = desk()?; let _one = lock(&state)?;
    keep(&app, names.iter().map(|n| dir.join(n)).filter(|p| p.parent() == Some(dir.as_path())).collect(), on)
}

/// 1분 안에 생기거나 고친 파일인지. 내려받거나 저장하는 중일 수 있어 알아서 옮길 때만 잠시 기다린다
fn just_came(p: &Path, now: SystemTime) -> bool { std::fs::metadata(p).is_ok_and(|m| [m.created(), m.modified()].into_iter().flatten().any(|t| now.duration_since(t).is_ok_and(|d| d < Duration::from_secs(60)))) }
/// 켜 두면 알아서 하나씩 옮긴다. 옮길 것을 찾으면 go, 없으면 none, 지금은 때가 아니면 wait
#[tauri::command]
pub async fn tidy_auto(app: AppHandle, state: State<'_, Tidy>, level: usize) -> Res<&'static str> {
    if level == 4 { return gather_new(&app, &state); }
    let level = match level { 2 => Level::Existing, 3 => Level::Create, _ => return Ok("wait") };
    // 옮길 목록을 보며 고르는 동안에는 기다린다
    if !AUTO.load(Relaxed) || !auto_ok() || !may_move() || !consent::agreed(&app) || app.get_webview_window("plan").is_some() { return Ok("wait"); }
    let (dir, h, now) = (desk()?, history(&app)?, SystemTime::now());
    let mut i = lock(&state)?;
    if i.left() > 0 { return Ok("wait"); }
    let mut no = h.keep(); no.extend(i.waiting.iter().map(|w| w.0.now().to_path_buf()));
    no.extend(old(&app, &mut i).moves.iter().map(|l| l.go.from.clone())); // 이어서 할지 아직 답하지 않은 것은 건드리지 않는다
    let (moves, _) = plan(&dir, &Rule { english: crate::english(), level, keep: no, names: names(&app) }).map_err(|e| e.to_string())?;
    let (no, one) = (kept(&app), only());
    let Some(m) = moves.into_iter().find(|m| !no.contains(&m.from) && !i.skip.contains(&m.from) && one.as_ref().is_none_or(|n| text(&m.from) == *n) && (one.is_some() || practice().is_some() || !just_came(&m.from, now))) else { return Ok("none") };
    let batch = i.auto.filter(|a| a.1.elapsed() < Duration::from_secs(1800)).map_or_else(stamp, |a| a.0);
    i.auto = Some((batch, Instant::now())); i.run = Run { total: 1, ..Run::default() };
    i.queue.push_back(Task { id: stamp(), batch, what: What::Move(m), mark: None });
    drop(i); changed(&app); work(&app, false); Ok("go")
}
/// 한 번 모은 파일. 사용자가 다른 곳에 놓으면 알아서 다시 모으지 않는다
fn gathered_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("gathered.json")) }
fn gathered(app: &AppHandle) -> HashSet<PathBuf> { gathered_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default() }
fn mark_gathered(app: &AppHandle, w: &Wish) -> Res<()> {
    if !w.is_kinds() { return Ok(()); }
    let (dir, p, mut all) = (desk()?, gathered_file(app)?, gathered(app)); all.retain(|p| p.exists());
    all.extend(if w.pins.is_empty() { loose(&dir) } else { w.pins.iter().map(|n| dir.join(&n.name)).collect() });
    let e = |e: std::io::Error| format!("기록하지 못함 {e}"); if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    let tmp = p.with_extension("tmp"); std::fs::write(&tmp, serde_json::to_string(&all).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&tmp, &p).map_err(e)
}
/// 아직 모으지 않은 파일을 알아서 모은다. 한 번 모은 파일은 사용자가 옮겨도 다시 건드리지 않는다
fn gather_new(app: &AppHandle, state: &State<'_, Tidy>) -> Res<&'static str> {
    if !AUTO.load(Relaxed) || !auto_ok() || !may_move() || practice().is_some() || !consent::agreed(app) || app.get_webview_window("plan").is_some() { return Ok("wait"); }
    { let i = lock(state)?; if i.left() > 0 || i.after.is_some() { return Ok("wait"); } }
    let (now, done, no) = (SystemTime::now(), gathered(app), kept(app));
    let new: Vec<String> = loose(&desk()?).iter().filter(|f| !just_came(f, now) && !done.contains(*f) && !no.contains(*f)).map(|f| text(f)).collect();
    // Windows 자동 정렬이 켜져 있으면 놓은 자리가 풀린다. 묻지 않고 끄지는 않는다
    if new.is_empty() || desktop::com(|| Ok(desktop::View::open()?.auto_arrange()))? { return Ok("none"); }
    let n = settle(app, Wish::kinds(&new), vec![])?; changed(app); Ok(if n > 0 { "set" } else { "none" })
}
/// 사용자가 그림에서 누른 자리. 다음에도, 알아서 모을 때도 쓴다
fn places_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("places.json")) }
fn places_at(app: &AppHandle) -> Places { places_file(app).ok().and_then(|p| std::fs::read_to_string(p).ok()).and_then(|s| serde_json::from_str::<HashMap<String, Vec<f64>>>(&s).ok()).unwrap_or_default().into_iter().filter(|(_, v)| v.len() > 1).map(|(k, v)| (k, (v[0], v[1], v.get(2).map_or(0, |s| *s as u8 % spots::SHAPES)))).collect() }
/// 모을 자리를 정한다. what은 종류 이름이거나 "*"다. at이 없으면 정한 자리를 모두 지운다
#[tauri::command]
pub async fn tidy_place(app: AppHandle, state: State<'_, Tidy>, what: String, at: Option<(f64, f64)>, shape: Option<u8>) -> Res<()> {
    if what != spots::ALL && !SORTS.contains(&what.as_str()) { return Err("없는 종류".into()); }
    let _one = lock(&state)?; let (p, mut all) = (places_file(&app)?, places_at(&app)); if what == spots::ALL { all.clear(); }
    if let Some((x, y)) = at { if !x.is_finite() || !y.is_finite() { return Err("자리를 찾지 못함".into()); } all.insert(what, (x.clamp(0.0, 1.0), y.clamp(0.0, 1.0), shape.unwrap_or(0) % spots::SHAPES)); }
    let e = |e: std::io::Error| format!("기록하지 못함 {e}"); if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    let tmp = p.with_extension("tmp"); std::fs::write(&tmp, serde_json::to_string(&all).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&tmp, &p).map_err(e)
}
/// 켜고 끈다. 끄면 알아서 옮기려던 것도 그만둔다
#[tauri::command]
pub async fn mark_auto(app: AppHandle, state: State<'_, Tidy>, on: bool) -> Res<()> {
    AUTO.store(on, Relaxed); crate::check_auto(&app, on);
    if !on { let mut i = lock(&state)?; if let Some((b, _)) = i.auto.take() { let stay = |t: &Task| t.batch != b || matches!(t.what, What::Undo(_)); i.queue.retain(stay); i.waiting.retain(|w| stay(&w.0)); } drop(i); changed(&app); }
    Ok(())
}

/// 승인한 것만 할 일에 넣는다. 목록을 다시 만든 뒤라면 거절한다
#[tauri::command]
pub async fn tidy_apply(app: AppHandle, state: State<'_, Tidy>, id: u64, picks: Vec<usize>, arrange: Option<bool>) -> Res<()> {
    if !may_move() { return Err(BLOCKED.into()); }
    // 옮길 파일의 자리도 되돌릴 수 있게 옮기기 전에 읽어 둔다
    let was = if arrange == Some(true) && practice().is_none() { desktop::com(|| desktop::View::open()?.items())? } else { vec![] };
    let mut inner = lock(&state)?;
    if !consent::agreed(&app) { return Err(consent::NO.into()); }
    if inner.plan.0 != id { return Err("목록이 바뀌었습니다. 다시 확인하세요".into()); }
    let (batch, picks) = (stamp(), picks.into_iter().collect::<HashSet<_>>());
    if let Some(n) = only() { if picks.iter().any(|i| inner.plan.1.get(*i).is_none_or(|m| text(&m.from) != n)) { return Err("시험용으로 정한 파일이 아닙니다".into()); } }
    let (_, moves, wish) = std::mem::take(&mut inner.plan); inner.asked = None;
    let wish = wish.filter(|_| arrange == Some(true) && practice().is_none() && only().is_none());
    if inner.left() == 0 { inner.run = Run::default(); }
    inner.after = wish.map(|w| (batch, w, was)); let (later, go) = (inner.after.is_some(), !picks.is_empty());
    for (_, m) in moves.into_iter().enumerate().filter(|(i, _)| picks.contains(i)) {
        old(&app, &mut inner).moves.retain(|l| l.go.from != m.from); // 새로 승인한 쪽을 따른다
        let mark = mark(&m.from).or(Some(Mark { dir: false, len: 0, at: 0 }));
        inner.run.total += 1; inner.queue.push_back(Task { id: stamp(), batch, what: What::Move(m), mark });
    }
    drop(inner); changed(&app); if go { work(&app, true); } if later { settle_later(app, batch); } Ok(())
}

#[derive(Serialize)]
pub struct Progress { arranging: bool, left: usize, undoing: bool, waiting: Vec<String>, #[serde(flatten)] run: Run }
#[tauri::command]
pub async fn tidy_progress(state: State<'_, Tidy>) -> Res<Progress> {
    let i = lock(&state)?;
    Ok(Progress { arranging: i.after.is_some(), left: i.left(), undoing: i.queue.iter().chain(&i.hand).any(|t| matches!(t.what, What::Undo(_))), waiting: i.waiting.iter().map(|w| text(w.0.now())).collect(), run: i.run.clone() })
}

/// 동의를 거두면 옮기려던 것을 모두 그만둔다. 되돌리기는 사용자가 따로 부탁한 일이므로 남긴다
pub fn forget(app: &AppHandle, state: &State<'_, Tidy>) -> Res<()> {
    let undo = |t: &Task| matches!(t.what, What::Undo(_));
    let mut i = lock(state)?;
    i.plan = Default::default(); i.asked = None; i.after = None; i.queue.retain(undo); i.waiting.retain(|w| undo(&w.0)); let o = old(app, &mut i); o.moves.clear(); o.wish = None;
    drop(i); changed(app); work(app, false); Ok(())
}

// ── 아이콘 자리 ─────────────────────────────
/// 자리를 바꾸기 전의 모습. 마지막 한 번만 남긴다
#[derive(Serialize, Deserialize)]
struct Kept { at: u64, auto: bool, count: usize, items: Vec<desktop::Item> }
/// 계획 창에 그릴 배치. 주 모니터의 왼쪽 위가 0이다
#[derive(Serialize)]
pub struct Sketch { screen: (i32, i32), icon: i32, cells: Vec<(i32, i32, &'static str)>, counts: Vec<spots::Count>, pinned: usize, auto: bool }
fn spots_file(app: &AppHandle) -> Res<PathBuf> { Ok(history(app)?.path().with_file_name("spots.json")) }
fn kept_spots(p: &Path) -> Option<Kept> { serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok() }
fn full(app: &AppHandle) -> Res<Rect> { crate::screens(app).first().map(|r| (r.full.x, r.full.y, r.full.w, r.full.h)).ok_or("모니터를 찾지 못했습니다".into()) }
fn ground(v: &desktop::View, items: &[desktop::Item], full: Rect, rooms: Vec<Rect>) -> windows::core::Result<spots::Ground> {
    let (i, g) = v.metrics()?; let gap = (g.x.max(1), g.y.max(1)); let r = rooms.first().copied().unwrap_or(full);
    // 가장 많은 아이콘이 맞춰 선 칸을 기준으로 삼는다
    let mut n = HashMap::new(); for i in items.iter().filter(|i| i.x >= r.0 && i.x < r.0 + r.2 && i.y >= r.1 && i.y < r.1 + r.3) { *n.entry(((i.x - r.0).rem_euclid(gap.0), (i.y - r.1).rem_euclid(gap.1))).or_insert(0) += 1; }
    let b = n.into_iter().max_by_key(|(k, c)| (*c, std::cmp::Reverse(*k))).map_or((20, 2), |b| b.0);
    Ok(spots::Ground { full, rooms, gap, icon: (i as f64 * crate::scale()).round() as i32, base: (r.0 + b.0, r.1 + b.1), snap: v.snap() })
}
fn arrange(items: &[desktop::Item], w: &Wish, g: &spots::Ground, (mine, at): &Mine) -> spots::Layout { if w.is_kinds() { spots::gather(items, w, g, mine, at) } else { spots::lay(items, w, g) } }
/// 모을 파일의 종류와 사용자가 정한 자리
type Mine = (HashMap<String, &'static str>, Places);
fn mine(app: &AppHandle, w: &Wish) -> Res<Mine> { if !w.is_kinds() { return Ok(Mine::default()); } let no = kept(app); Ok((loose(&desk()?).iter().filter(|f| !no.contains(*f)).map(|f| (f.to_string_lossy().to_lowercase(), sort(f))).collect(), places_at(app))) }
/// 파일을 옮긴 뒤의 모습을 미리 계산한다. 아이콘은 건드리지 않는다
fn sketch(app: &AppHandle, w: Wish, moves: &[Move]) -> Res<Sketch> {
    let (full, rooms) = (full(app)?, rooms(app)); let mine = mine(app, &w)?; let gone: HashSet<String> = moves.iter().map(|m| m.from.to_string_lossy().to_lowercase()).collect();
    let new: HashSet<PathBuf> = moves.iter().filter(|m| m.new_folder).filter_map(|m| Some(m.to.parent()?.to_path_buf())).collect();
    desktop::com(move || {
        let v = desktop::View::open()?; let mut items = v.items()?; items.retain(|i| !gone.contains(&i.path.to_lowercase()));
        items.extend(new.iter().map(|p| desktop::Item { path: format!("{}\\", p.display()), x: full.0, y: full.1 }));
        let g = ground(&v, &items, full, rooms)?; let l = arrange(&items, &w, &g, &mine); let kind = |p: &str| mine.0.get(&p.to_lowercase()).copied().unwrap_or_else(|| spots::what(p));
        Ok(Sketch { screen: (full.2, full.3), icon: g.icon, cells: l.items.iter().map(|i| (i.x - full.0, i.y - full.1, kind(&i.path))).filter(|c| c.0 >= 0 && c.0 < full.2 && c.1 >= 0 && c.1 < full.3).collect(), counts: l.counts, pinned: l.pinned, auto: v.auto_arrange() })
    })
}
/// AI에 알려 줄 아이콘 개수와 화면에 들어가는 칸 수. 바로가기 이름은 담지 않는다
pub fn icons(app: &AppHandle) -> Res<serde_json::Value> {
    let (full, rooms) = (full(app)?, rooms(app));
    desktop::com(move || {
        let v = desktop::View::open()?; let items = v.items()?; let g = ground(&v, &items, full, rooms)?; let n = |w: &str| items.iter().filter(|i| spots::what(&i.path) == w).count();
        let main = g.rooms.first().copied().unwrap_or(full);
        Ok(serde_json::json!({ "folders": n("folders"), "files": n("files"), "shortcuts": n("shortcuts"), "system": items.iter().filter_map(|i| spots::token(&i.path)).collect::<Vec<_>>(), "columns": main.2 / g.gap.0, "rows": main.3 / g.gap.1, "screens": g.rooms.len() }))
    })
}
/// 한꺼번에 놓고 확인한다. 밀려난 아이콘은 다시 놓는다. 끝내 자리가 맞지 않은 개수를 돌려준다
fn put(v: &desktop::View, to: &[desktop::Item]) -> windows::core::Result<usize> {
    let want: HashMap<String, (i32, i32)> = to.iter().map(|i| (i.path.to_lowercase(), (i.x, i.y))).collect(); let gap = v.metrics()?.1;
    let off = || -> windows::core::Result<Vec<desktop::Item>> { Ok(v.items()?.iter().filter_map(|i| want.get(&i.path.to_lowercase()).filter(|w| (w.0 - i.x).abs() > gap.x / 4 || (w.1 - i.y).abs() > gap.y / 4).map(|w| desktop::Item { path: i.path.clone(), x: w.0, y: w.1 })).collect()) };
    let mut bad = off()?;
    for _ in 0..4 { if bad.is_empty() { break; } v.place_all(&bad)?; std::thread::sleep(Duration::from_millis(250)); bad = off()?; }
    Ok(bad.len())
}
/// 지금 자리를 적어 두고 새 자리로 옮긴다. 적지 못하면 옮기지 않는다
fn settle(app: &AppHandle, w: Wish, before: Vec<desktop::Item>) -> Res<usize> {
    let (full, rooms, p) = (full(app)?, rooms(app), spots_file(app)?);
    let (auto, items) = desktop::com(|| { let v = desktop::View::open()?; Ok((v.auto_arrange(), v.items()?)) })?;
    let mine = mine(app, &w)?; mark_gathered(app, &w)?;
    let old = items.clone(); let (to, snap) = desktop::com(move || { let v = desktop::View::open()?; let g = ground(&v, &old, full, rooms)?; Ok((arrange(&old, &w, &g, &mine).items, g.snap)) })?;
    let was: HashMap<&str, (i32, i32)> = items.iter().map(|i| (i.path.as_str(), (i.x, i.y))).collect(); let count = to.iter().filter(|i| was.get(i.path.as_str()) != Some(&(i.x, i.y))).count();
    if count == 0 { return Ok(0); }
    let e = |e: std::io::Error| format!("기록하지 못함 {e}"); let tmp = p.with_extension("tmp"); if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    let mut kept = before; let have: HashSet<String> = kept.iter().map(|i| i.path.to_lowercase()).collect(); kept.extend(items.into_iter().filter(|i| !have.contains(&i.path.to_lowercase())));
    let k = Kept { at: SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map_or(0, |d| d.as_secs()), auto, count, items: kept };
    std::fs::write(&tmp, serde_json::to_string(&k).map_err(|e| e.to_string())?).map_err(e)?; std::fs::rename(&tmp, &p).map_err(e)?;
    let off = desktop::com(move || { let v = desktop::View::open()?; if auto { v.set_auto(false)?; } put(&v, &to) })?;
    crate::note(&format!("자리 정돈 {count}개, 어긋남 {off}개, 자동 정렬 {auto}, 격자 {snap}")); Ok(count)
}
/// 할 일이 끝나기를 기다렸다가 자리를 맞춘다. 그사이 멈추거나 새로 승인하면 그만둔다
fn settle_later(app: AppHandle, id: u64) {
    std::thread::spawn(move || {
        let state = app.state::<Tidy>(); let mut waited = false;
        let w = loop {
            { let Ok(i) = state.0.lock() else { return }; match &i.after { Some((n, w, was)) if *n == id => if i.left() == 0 { break (w.clone(), was.clone()); }, _ => return } }
            waited = true; std::thread::sleep(Duration::from_millis(300));
        };
        if waited { std::thread::sleep(Duration::from_millis(1200)); } // 새 폴더의 아이콘이 나타날 시간을 준다
        let r = settle(&app, w.0, w.1); let Ok(mut i) = state.0.lock() else { return };
        if i.after.as_ref().is_some_and(|a| a.0 == id) { i.after = None; }
        match r { Ok(n) => i.run.placed = Some(n), Err(e) => { crate::note(&format!("자리를 맞추지 못함 {e}")); i.run.unplaced = Some(e); } }
        drop(i); changed(&app);
    });
}
/// 마지막 자리 정돈을 되돌린다. 그 뒤에 생긴 아이콘은 그대로 둔다
#[tauri::command]
pub async fn spots_undo(app: AppHandle, state: State<'_, Tidy>) -> Res<()> {
    if !may_move() || practice().is_some() { return Err(BLOCKED.into()); }
    { let i = lock(&state)?; if i.left() > 0 || i.after.is_some() { return Err("정리하뇽이 옮기는 중입니다. 끝난 뒤에 다시 하세요".into()); } }
    let p = spots_file(&app)?; let k = kept_spots(&p).ok_or("되돌릴 자리 기록이 없습니다")?;
    let off = desktop::com(move || { let v = desktop::View::open()?; if v.auto_arrange() { v.set_auto(false)?; } let off = put(&v, &k.items)?; if k.auto { v.set_auto(true)?; } Ok(off) })?;
    crate::note(&format!("자리 되돌림, 어긋남 {off}개")); std::fs::remove_file(&p).map_err(|e| format!("기록하지 못함 {e}"))?; changed(&app); Ok(())
}

// ── 히스토리 창 ─────────────────────────────
#[derive(Serialize)]
pub struct Past { whole: bool, id: u64, batch: u64, at: u64, name: String, was: String, folder: String, undone: bool, undoing: bool, error: Option<String> }
#[derive(Serialize)]
pub struct Records { /** 지난번에 끝내지 못한 일 */ rest: usize, spots: Option<(u64, usize)>, items: Vec<Past>, waiting: Vec<(u64, String, String)>, practice: bool, left: usize }
#[tauri::command]
pub async fn tidy_history(app: AppHandle, state: State<'_, Tidy>) -> Res<Records> {
    let mut inner = lock(&state)?; let rest = { let o = old(&app, &mut inner); o.moves.len() + o.undos.len() + o.wish.is_some() as usize };
    let home = desk()?;
    let undoing: HashSet<u64> = inner.queue.iter().chain(&inner.hand).chain(inner.waiting.iter().map(|w| &w.0)).filter_map(|t| if let What::Undo(d) = &t.what { Some(d.id) } else { None }).collect();
    let items = history(&app)?.list().into_iter().map(|d| Past {
        whole: d.to.is_dir() || d.from.is_dir(), id: d.id, batch: d.batch, at: d.at, name: text(&d.to), was: if d.from.parent() == Some(home.as_path()) { "바탕화면".into() } else { parent(&d.from) },
        folder: parent(&d.to), undone: d.undone, undoing: undoing.contains(&d.id), error: inner.errors.get(&d.id).cloned(),
    }).collect();
    let waiting = inner.waiting.iter().filter_map(|w| if let What::Move(m) = &w.0.what { Some((w.0.id, text(&m.from), parent(&m.to))) } else { None }).collect();
    Ok(Records { rest, spots: spots_file(&app).ok().and_then(|p| kept_spots(&p)).filter(|_| practice().is_none()).map(|k| (k.at, k.count)), items, waiting, practice: practice().is_some(), left: inner.left() })
}

/// 되돌릴 것을 할 일에 넣는다
#[tauri::command]
pub async fn tidy_undo(app: AppHandle, state: State<'_, Tidy>, ids: Vec<u64>) -> Res<()> {
    if !may_move() { return Err(BLOCKED.into()); }
    let all = history(&app)?.list();
    let mut inner = lock(&state)?;
    if inner.left() == 0 { inner.run = Run::default(); }
    for id in ids.into_iter().rev() {
        inner.errors.remove(&id);
        let same = |t: &Task| matches!(&t.what, What::Undo(d) if d.id == id);
        if inner.queue.iter().chain(&inner.hand).any(same) { continue; }
        if let Some(d) = all.iter().find(|d| d.id == id && !d.undone) { inner.run.total += 1; inner.queue.push_back(Task { id: stamp(), batch: d.batch, what: What::Undo(d.clone()), mark: None }); }
    }
    drop(inner); changed(&app); work(&app, true); Ok(())
}
/// 닫히기를 기다리던 파일을 옮기지 않기로 한다
#[tauri::command]
pub async fn tidy_drop(app: AppHandle, state: State<'_, Tidy>, id: u64) -> Res<()> {
    let mut i = lock(&state)?;
    let no = i.waiting.iter().filter(|w| w.0.id == id && matches!(w.0.what, What::Move(_))).map(|w| w.0.now().to_path_buf()).collect();
    i.waiting.retain(|w| w.0.id != id); keep(&app, no, true)?; drop(i); changed(&app); Ok(())
}
/// 남은 일을 그만둔다. 아직 들지 않은 파일은 그대로 있다
#[tauri::command]
pub async fn tidy_stop(app: AppHandle, state: State<'_, Tidy>) -> Res<()> {
    let mut i = lock(&state)?; let moving = i.queue.iter().any(|t| matches!(t.what, What::Move(_)));
    i.queue.clear(); i.after = None; drop(i); changed(&app); work(&app, false);
    if moving && AUTO.load(Relaxed) { let _ = app.emit("auto", false); } // 멈추라고 했으면 알아서 옮기는 것도 끈다
    Ok(())
}
/// 남은 일을 정리하뇽을 기다리지 않고 바로 끝낸다
#[tauri::command]
pub async fn tidy_flush(app: AppHandle, state: State<'_, Tidy>) -> Res<()> {
    if !may_move() { return Err(BLOCKED.into()); }
    let h = history(&app)?;
    let real = if practice().is_none() { Some(real()?) } else { None };
    let mut inner = lock(&state)?; let mut back = vec![];
    while let Some(t) = inner.queue.pop_front() {
        let spot = real.as_ref().map_or_else(|| spot_of(&inner, t.now()), |r| r.at(t.now()));
        let home = match &t.what { What::Undo(d) => d.spot.map(|s| (d.from.clone(), s)), _ => None };
        if act(&h, &mut inner, t, spot).is_ok() { back.extend(home); }
    }
    // 되돌린 아이콘은 나타나는 대로 원래 자리에 놓는다
    if real.is_some() { std::thread::spawn(crate::skin::fresh); }
    if real.is_some() && !back.is_empty() { let rooms = rooms(&app); std::thread::spawn(move || { let _ = desktop::com(move || { let v = desktop::View::open()?; for (p, s) in back { v.wait(&p, true, SHOW); if look(&v)?.open(&rooms, s, &p) { v.place(&p, s.0, s.1)?; } } Ok(()) }); }); }
    drop(inner); changed(&app); work(&app, false); Ok(())
}

/// 실제로 옮기거나 되돌리고 결과를 적는다
fn act(h: &History, i: &mut Inner, t: Task, spot: Option<(i32, i32)>) -> Res<()> {
    let whole = t.now().is_dir();
    let r = match &t.what { What::Move(m) => h.apply(m, spot, t.batch).map(|_| { i.run.moved += 1; i.run.merged += whole as usize; }), What::Undo(d) => h.undo(d.id).map(|_| i.run.undone += 1) };
    if let Err(e) = &r { failed(i, t, e); }
    r
}
fn failed(i: &mut Inner, t: Task, e: &str) {
    if e == BUSY { i.waiting.push((t, 0)); return; }
    match &t.what { What::Undo(d) => { i.errors.insert(d.id, e.into()); } What::Move(m) => { i.skip.insert(m.from.clone()); } }
    i.run.failed.push((text(t.now()), e.into()));
}

/// 사용 중이던 파일이 닫혔는지 4초마다 본다. 두 번 연속 닫혀 있으면 할 일에 다시 넣는다
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(4));
        let state = app.state::<Tidy>();
        let Ok(mut inner) = state.0.lock() else { continue };
        let (n, mut ready) = (inner.waiting.len(), vec![]);
        inner.waiting.retain_mut(|(t, free)| {
            if !t.now().exists() { return false; }
            *free = if desktop::in_use(t.now()) { 0 } else { *free + 1 };
            if *free < 2 { return true; }
            ready.push(t.clone()); false
        });
        let (gone, go) = (inner.waiting.len() != n, !ready.is_empty());
        inner.queue.extend(ready);
        drop(inner);
        if gone { changed(&app); }
        if go { work(&app, false); }
    });
}

// ── 정리하뇽이 하나씩 옮기기 ───────────────────
#[derive(Serialize)]
pub struct Carry { id: u64, undo: bool, from: (i32, i32), to: (i32, i32), bytes: u64, picture: Picture, theme: Option<String>, preview: Option<Preview>, more: bool }

/// 실제 바탕화면의 아이콘 자리. 화면 px
struct Real { icon: i32, gap: (i32, i32), items: Vec<desktop::Item> }
type Rect = (i32, i32, i32, i32);
const SHOW: Duration = Duration::from_secs(3);
fn look(v: &desktop::View) -> windows::core::Result<Real> { let (i, g) = v.metrics()?; Ok(Real { icon: (i as f64 * crate::scale()).round() as i32, gap: (g.x.max(1), g.y.max(1)), items: v.items()? }) }
fn real() -> Res<Real> { desktop::com(|| look(&desktop::View::open()?)) }
/// 모니터마다 아이콘을 놓을 수 있는 영역. 주 모니터가 앞에 온다
fn rooms(app: &AppHandle) -> Vec<Rect> { crate::screens(app).iter().map(|r| (r.work.x, r.work.y, r.work.w, r.work.h)).collect() }
impl Real {
    fn at(&self, p: &Path) -> Option<(i32, i32)> { let w = p.to_string_lossy().to_lowercase(); self.items.iter().find(|i| i.path.to_lowercase() == w).map(|i| (i.x, i.y)) }
    /// 화면 안이고 다른 아이콘이 없는 자리인지 본다
    fn open(&self, rooms: &[Rect], s: (i32, i32), me: &Path) -> bool {
        let me = me.to_string_lossy().to_lowercase();
        rooms.iter().any(|r| s.0 >= r.0 && s.1 >= r.1 && s.0 + self.icon <= r.0 + r.2 && s.1 + self.icon <= r.1 + r.3)
            && self.items.iter().all(|i| i.path.to_lowercase() == me || (i.x - s.0).abs() >= self.gap.0 * 2 / 3 || (i.y - s.1).abs() >= self.gap.1 * 2 / 3)
    }
    /// 기존 아이콘과 줄이 맞는 빈 칸 가운데 가장 가까운 곳
    fn near(&self, rooms: &[Rect], s: (i32, i32), me: &Path) -> Option<(i32, i32)> {
        let r = rooms.iter().find(|r| s.0 >= r.0 && s.0 < r.0 + r.2 && s.1 >= r.1 && s.1 < r.1 + r.3).or(rooms.first())?;
        let b = self.items.first().map_or((r.0 + 20, r.1 + 2), |i| (i.x, i.y));
        let (x0, y0) = (r.0 + (b.0 - r.0).rem_euclid(self.gap.0), r.1 + (b.1 - r.1).rem_euclid(self.gap.1));
        (0..r.2 / self.gap.0).flat_map(|c| (0..r.3 / self.gap.1).map(move |n| (c, n))).map(|(c, n)| (x0 + c * self.gap.0, y0 + n * self.gap.1))
            .filter(|p| p.1 + self.gap.1 <= r.1 + r.3 && self.open(rooms, *p, me)).min_by_key(|p| ((p.0 - s.0) as i64).pow(2) + ((p.1 - s.1) as i64).pow(2))
    }
}

/// 다음에 옮길 것을 알려 준다. 들기 전까지는 할 일에서 빼지 않는다
#[tauri::command]
pub async fn carry_next(app: AppHandle, state: State<'_, Tidy>) -> Res<Option<Carry>> {
    if lock(&state)?.queue.is_empty() { lock(&state)?.hand = None; return Ok(None); }
    let board = if practice().is_some() { let Some(b) = BOARD.get() else { return Ok(None) }; Some(b) } else { None };
    let mut real = if board.is_none() { Some(real()?) } else { None };
    // 방금 만든 파일은 아이콘이 늦게 나타난다. 2초까지 기다린다
    let first = lock(&state)?.queue.front().map(|t| match &t.what { What::Move(m) => m.from.clone(), What::Undo(d) => d.to.parent().unwrap_or(&d.to).to_path_buf() });
    if let (Some(r), Some(p)) = (&mut real, first) { for _ in 0..8 { if r.at(&p).is_some() || !p.exists() { break; } desktop::notify_new(&p, p.is_dir()); std::thread::sleep(Duration::from_millis(250)); *r = self::real()?; } }
    let (task, from, to, more) = {
        let mut i = lock(&state)?; i.hand = None;
        loop {
            let Some(t) = i.queue.front().cloned() else { drop(i); changed(&app); return Ok(None) }; // 남은 것을 모두 옮기지 못했을 때도 창과 저장한 목록을 맞춘다
            if !t.now().exists() { i.queue.pop_front(); failed(&mut i, t, "파일이 없음"); continue; }
            // 도착할 곳의 칸을 잡아 둔다
            let (a, z, want) = match &t.what { What::Move(m) => (m.from.clone(), m.to.parent().unwrap_or(&m.to).to_path_buf(), None), What::Undo(d) => (d.to.parent().unwrap_or(&d.to).to_path_buf(), d.from.clone(), d.spot) };
            let ends = if let Some(b) = board {
                sync(&mut i, b, Some((&z, want)));
                let at = |p: &Path| i.cells.get(p).map(|c| b.at(*c));
                (at(&a), at(&z))
            } else if let Some(r) = &real {
                // 되돌릴 때는 원래 자리로, 새 폴더는 파일 가까이로 간다
                let rooms = rooms(&app);
                // 아이콘을 끝내 찾지 못해도 파일은 옮긴다. 이때는 화면 가운데에서 출발한다
                let from = r.at(&a).or_else(|| rooms.first().map(|m| (m.0 + m.2 / 2, m.1 + m.3 / 2)));
                let to = r.at(&z).or_else(|| want.filter(|s| r.open(&rooms, *s, &z))).or_else(|| r.near(&rooms, want.or(from)?, &z)).or(want).or(from);
                i.aim = to; (from, to)
            } else { (None, None) };
            match ends { (Some(x), Some(y)) => break (t, x, y, i.queue.len() > 1), _ => { i.queue.pop_front(); failed(&mut i, t, "자리를 찾지 못함"); } }
        }
    };
    changed(&app);
    let (p, size) = (task.now().to_path_buf(), board.map(|b| b.icon).or(real.map(|r| r.icon)).unwrap_or(48));
    let theme = practice().filter(|_| !p.is_dir()).map(|_| text(&p)); // 새 아이콘은 연습용 바탕화면에서만 쓴다
    let preview = if theme.is_some() { peek(&p, size * 2) } else { None };
    let bytes = std::fs::metadata(&p).map_or(0, |m| m.len());
    // 그림을 읽지 못해도 옮기기는 이어 간다
    let (w, h, px) = desktop::com(move || desktop::picture(&p, size)).unwrap_or((1, 1, vec![0; 4]));
    Ok(Some(Carry { id: task.id, undo: matches!(task.what, What::Undo(_)), from, to, bytes, picture: Picture { w, h, px }, theme, preview, more }))
}

/// 드는 순간. 옮길 때는 이때 실제 파일을 옮기고, 되돌릴 때는 되돌릴 수 있는지만 본다
#[tauri::command]
pub async fn carry_lift(app: AppHandle, state: State<'_, Tidy>, id: u64) -> Res<Option<(i32, i32)>> {
    if !may_move() { return Err(BLOCKED.into()); }
    let h = history(&app)?;
    let real = if practice().is_none() { Some(real()?) } else { None };
    let mut i = lock(&state)?;
    let t = match i.queue.pop_front() { Some(t) if t.id == id => t, Some(t) => { i.queue.push_front(t); return Err(GONE.into()); } None => return Err(GONE.into()) };
    let mut moved = None;
    let r = match &t.what {
        What::Undo(d) => match h.can_undo(d.id) { Ok(_) => { i.hand = Some(t); Ok(()) } Err(e) => { failed(&mut i, t, &e); Err(e) } },
        What::Move(_) if !consent::agreed(&app) => return Err(GONE.into()),
        What::Move(m) => {
            let s = real.as_ref().map_or_else(|| spot_of(&i, t.now()), |r| r.at(t.now()));
            if let (Some(_), Some(dir)) = (&real, m.to.parent()) { moved = Some((m.from.clone(), dir.to_path_buf(), i.aim.filter(|_| !dir.exists()))); }
            act(&h, &mut i, t, s)
        }
    };
    drop(i); changed(&app); r?;
    // 바탕화면에서 아이콘이 사라진 뒤에 움직인다. 자동 정렬로 폴더가 밀렸으면 새 자리를 알려 준다
    let Some((from, dir, new)) = moved else { return Ok(None) };
    Ok(desktop::com(move || {
        let v = desktop::View::open()?;
        v.wait(&from, false, SHOW);
        if let Some((x, y)) = new { if v.wait(&dir, true, SHOW) { v.place(&dir, x, y)?; } std::thread::spawn(crate::skin::fresh); }
        Ok(v.find(&dir).map(|i| (i.x, i.y)))
    }).unwrap_or(None))
}
/// 내려놓는 순간. 되돌릴 때는 이때 실제 파일을 옮긴다
#[tauri::command]
pub async fn carry_drop(app: AppHandle, state: State<'_, Tidy>, id: u64) -> Res<()> {
    let h = history(&app)?;
    let mut i = lock(&state)?;
    let (t, aim) = match i.hand.take() { Some(t) if t.id == id => (t, i.aim), _ => return Ok(()) };
    let back = if let What::Undo(d) = &t.what { Some(d.from.clone()) } else { None };
    let whole = t.now().is_dir(); let r = act(&h, &mut i, t, None);
    drop(i); changed(&app);
    if practice().is_none() {
        // 실제 아이콘이 원래 자리에 나타난 뒤에 손을 뗀다
        if let (Ok(()), Some(p), Some((x, y))) = (&r, back, aim) { let _ = desktop::com(move || { let v = desktop::View::open()?; if v.wait(&p, true, SHOW) { v.place(&p, x, y)?; } Ok(()) }); }
        if r.is_ok() && whole { std::thread::spawn(crate::skin::fresh); } // 돌아온 폴더에 테마를 다시 입힌다
        return r;
    }
    std::thread::sleep(Duration::from_millis(120)); // 판에 아이콘이 나타난 뒤에 손을 뗀다
    r
}

// ── 연습용 바탕화면 ─────────────────────────
/// 판의 자리와 칸. 모두 화면 px
#[derive(Clone, Copy, Debug)]
pub struct Board { x: i32, y: i32, cols: i32, rows: i32, gap: (i32, i32), icon: i32, scale: f64 }
static BOARD: OnceLock<Board> = OnceLock::new();
const PAD: i32 = 16;
const HEAD: i32 = 40;
impl Board {
    fn pad(&self) -> i32 { (PAD as f64 * self.scale) as i32 }
    fn head(&self) -> i32 { (HEAD as f64 * self.scale) as i32 }
    pub fn size(&self) -> (i32, i32) { (self.cols * self.gap.0 + self.pad() * 2, self.rows * self.gap.1 + self.head() + self.pad()) }
    pub fn pos(&self) -> (i32, i32) { (self.x, self.y) }
    /// 칸 안 아이콘의 왼쪽 위
    fn at(&self, c: usize) -> (i32, i32) {
        let (col, row) = (c as i32 / self.rows, c as i32 % self.rows);
        (self.x + self.pad() + col * self.gap.0 + (self.gap.0 - self.icon) / 2, self.y + self.head() + row * self.gap.1 + 4)
    }
    fn cell(&self, p: (i32, i32)) -> Option<usize> { (0..(self.cols * self.rows) as usize).find(|c| self.at(*c) == p) }
}

/// 연습용 폴더를 지정했을 때 판의 크기와 자리를 정한다. 바탕화면 아이콘을 가장 덜 가리는 곳에 둔다
pub fn board(work: (i32, i32, i32, i32), scale: f64) -> Option<Board> {
    let dir = practice()?;
    // 폴더 안에서 되돌아올 파일의 칸도 남겨 둔다
    let n = std::fs::read_dir(&dir).ok()?.flatten().map(|e| 1 + std::fs::read_dir(e.path()).map_or(0, |r| r.count())).sum::<usize>() as i32 + 2;
    let (icon, gap, icons) = desktop::com(|| { let v = desktop::View::open()?; let (i, g) = v.metrics()?; Ok((i, (g.x, g.y), v.items()?)) }).ok()?;
    let mut b = Board { x: 0, y: 0, cols: 6, rows: (n + 5) / 6, gap, icon: (icon as f64 * scale).round() as i32, scale };
    while b.size().1 > work.3 - 40 && b.rows > 1 { b.rows -= 1; b.cols = (n + b.rows - 1) / b.rows; }
    let (w, h) = b.size();
    b.y = work.1 + (work.3 - h) / 2;
    let hidden = |x: i32| icons.iter().filter(|i| i.x + gap.0 > x && i.x < x + w && i.y + gap.1 > b.y && i.y < b.y + h).count();
    b.x = (0..).map(|k| work.0 + work.2 - w - 40 - k * 40).take_while(|x| *x >= work.0).min_by_key(|x| hidden(*x))?;
    let _ = BOARD.set(b); Some(b)
}

/// 파일마다 칸을 준다. 있던 것은 자리를 지키고, 새로 생긴 것은 뒤쪽 빈 칸에 둔다
fn sync(i: &mut Inner, b: &Board, hold: Option<(&Path, Option<(i32, i32)>)>) {
    let Some(dir) = practice() else { return };
    let mut now: Vec<PathBuf> = std::fs::read_dir(&dir).into_iter().flatten().flatten().map(|e| e.path()).collect();
    now.sort_by_key(|p| (!p.is_dir(), text(p).to_lowercase()));
    let first = i.cells.is_empty();
    // 지금 하는 일의 도착 칸은 파일이 아직 없어도 남겨 둔다
    let next: Option<PathBuf> = hold.map(|h| h.0.to_path_buf()).or_else(|| i.hand.as_ref().or(i.queue.front()).map(|t| match &t.what { What::Move(m) => m.to.parent().unwrap_or(&m.to).to_path_buf(), What::Undo(d) => d.from.clone() }));
    i.cells.retain(|p, _| now.contains(p) || next.as_ref() == Some(p));
    let all = (b.cols * b.rows) as usize;
    if let Some((p, want)) = hold { if !now.iter().any(|n| n == p) { now.push(p.to_path_buf()); if let Some(c) = want.and_then(|w| b.cell(w)) { if !i.cells.values().any(|v| *v == c) { i.cells.insert(p.to_path_buf(), c); } } } }
    for p in now {
        if i.cells.contains_key(&p) { continue; }
        let used: HashSet<usize> = i.cells.values().copied().collect();
        let after = if first { 0 } else { used.iter().max().map_or(0, |m| m + 1) };
        if let Some(c) = (after..all).chain(0..all).find(|c| !used.contains(c)) { i.cells.insert(p, c); }
    }
}
fn spot_of(i: &Inner, p: &Path) -> Option<(i32, i32)> { Some(BOARD.get()?.at(*i.cells.get(p)?)) }

#[derive(Serialize)]
pub struct Shown { icon: i32, gap: (i32, i32), items: Vec<(String, i32, i32, bool)> }
/// 판에 그릴 아이콘 목록. 좌표는 판 기준이다
#[tauri::command]
pub async fn board_items(state: State<'_, Tidy>) -> Res<Shown> {
    let b = BOARD.get().ok_or("연습용 바탕화면이 없음")?;
    let mut i = lock(&state)?; sync(&mut i, b, None);
    let items = i.cells.iter().filter(|(p, _)| p.exists()).map(|(p, c)| { let (x, y) = b.at(*c); (text(p), x - b.x, y - b.y, p.is_dir()) }).collect();
    Ok(Shown { icon: b.icon, gap: b.gap, items })
}
#[tauri::command]
pub async fn board_picture(name: String) -> Res<Picture> {
    let (dir, b) = (practice().ok_or(BLOCKED)?, BOARD.get().ok_or("연습용 바탕화면이 없음")?);
    let p = dir.join(&name); if p.parent() != Some(dir.as_path()) { return Err("없는 이름".into()); }
    let size = b.icon; let (w, h, px) = desktop::com(move || desktop::picture(&p, size))?;
    Ok(Picture { w, h, px })
}

/// 사진과 영상의 미리보기. 사용자가 끄면 새 아이콘을 쓴다
#[derive(Serialize)]
pub struct Preview { w: i32, h: i32, px: Vec<u8>, film: bool }
static PEEK: AtomicBool = AtomicBool::new(true);
fn peek(p: &Path, size: i32) -> Option<Preview> {
    if !PEEK.load(Relaxed) { return None; }
    let (film, p) = (crate::tidy::film(p)?, p.to_path_buf());
    desktop::com(move || desktop::preview(&p, size)).ok().map(|(w, h, px)| Preview { w, h, px, film })
}
#[tauri::command]
pub async fn board_preview(name: String) -> Res<Option<Preview>> {
    let (dir, b) = (practice().ok_or(BLOCKED)?, BOARD.get().ok_or("연습용 바탕화면이 없음")?);
    let p = dir.join(&name); if p.parent() != Some(dir.as_path()) { return Err("없는 이름".into()); }
    Ok(peek(&p, b.icon * 2))
}
pub fn set_peek(app: &AppHandle, on: bool) { if PEEK.swap(on, Relaxed) != on { let _ = app.emit("look", ()); } }

/// 창 제목을 지금 언어로 정한다
pub fn title(which: &str) -> &'static str {
    match (which, crate::english()) {
        ("plan", false) => "정리하뇽 · 정리 시작", ("plan", true) => "Deskling · Start tidying", ("history", false) => "정리하뇽 · 옮긴 기록", ("history", true) => "Deskling · History", ("welcome", false) => "정리하뇽 시작하기", ("welcome", true) => "Get started with Deskling",
        ("ai", false) => "정리하뇽 · AI로 정리 요청", ("ai", true) => "Deskling · Ask AI to tidy", ("dupes", false) => "정리하뇽 · 똑같은 파일", ("dupes", true) => "Deskling · Identical files", ("folders", false) => "정리하뇽 · 폴더 이름", ("folders", true) => "Deskling · Folder names", ("skin", false) => "정리하뇽 · 바탕화면 테마", ("skin", true) => "Deskling · Desktop theme",
        ("contact", false) => "정리하뇽 · 개발자 문의", ("contact", true) => "Deskling · Contact the developer",
        ("resume", false) => "정리하뇽 · 이어서 하기", ("resume", true) => "Deskling · Pick up where you left off",
        (_, false) => "정리하뇽 정보", (_, true) => "About Deskling",
    }
}

const MAIL: &str = "sungchan@seoultech.ac.kr";
fn encode(s: &str) -> String {
    s.replace("\r\n", "\n").replace('\n', "\r\n").bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}
fn letter(subject: &str, body: &str) -> String { format!("mailto:{MAIL}?subject={}&body={}", encode(subject), encode(body)) }
/// 누르면 개발자와 나누는 DM 창이 열린다. 로그인하지 않았으면 인스타그램이 로그인부터 묻는다
const DM: &str = "https://ig.me/m/sungchan.design";
/// 메일 창이나 인스타그램 DM 창을 연다. 보내기는 사용자가 누른다. 받는 곳은 여기서만 정한다
#[tauri::command]
pub async fn contact(subject: String, body: String, dm: bool) -> Res<()> {
    if !dm && !desktop::mail_app() { crate::note("문의 주소 복사"); return if std::env::var_os("TECHNYONG_DRY").is_some() { Ok(()) } else { desktop::com(|| desktop::copy(MAIL)) }; }
    let url = if dm { DM.into() } else { letter(&subject, &body) };
    if std::env::var_os("TECHNYONG_DRY").is_some() { crate::note(&format!("문의 {url}")); return Ok(()); } // 시험할 때는 열지 않는다
    desktop::com(move || desktop::open_url(&url))
}

/// 메일을 메일 앱에서 쓸 수 있는지 본다
#[tauri::command]
pub fn mail_app() -> bool { desktop::mail_app() }

/// 창을 연다. 이미 열려 있으면 앞으로 가져온다
pub fn open(app: &AppHandle, which: &'static str) {
    if which == "plan" { if let Ok(mut i) = app.state::<Tidy>().0.lock() { i.asked = None; } } // 메뉴에서 열면 보통 계획을 보인다
    show(app, which);
}
/// 제목 표시줄을 창 바탕과 같은 색으로 칠한다. Windows 10에서는 원래 색 그대로다
fn tint(w: &tauri::WebviewWindow) {
    use windows::Win32::{Foundation::HWND, Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR}};
    let (Ok(h), dark) = (w.hwnd(), matches!(w.theme(), Ok(tauri::Theme::Dark))) else { return };
    let c: u32 = if dark { 0x0d0c0c } else { 0xf8f7f7 }; // 파랑, 초록, 빨강 순서다
    unsafe { let _ = DwmSetWindowAttribute(HWND(h.0 as _), DWMWA_CAPTION_COLOR, &c as *const _ as _, 4); }
}
fn show(app: &AppHandle, which: &'static str) {
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(w) = app.get_webview_window(which) { if !crate::unseen() { let _ = w.unminimize(); let _ = w.set_focus(); } let _ = app.emit("refresh", which); return; }
        // 화면이 낮은 노트북에서도 버튼이 보이게 작업 영역 안에 맞춘다
        let room = app.primary_monitor().ok().flatten().map_or(900.0, |m| m.work_area().size.height as f64 / m.scale_factor());
        let tall = f64::min(match which { "welcome" => 800.0, "folders" | "ai" => 800.0, "resume" => 640.0, "about" => 440.0, "skin" => 680.0, "contact" => 360.0, _ => 720.0 }, room - 48.0);
        let _ = app.run_on_main_thread(|| crate::wake(true));
        let b = WebviewWindowBuilder::new(&app, which, WebviewUrl::App("panel.html".into())).title(title(which))
            .inner_size(match which { "welcome" => 760.0, "plan" => 680.0, "skin" | "contact" => 480.0, "about" => 520.0, _ => 600.0 }, tall).min_inner_size(440.0, 360.0).additional_browser_args(crate::BROWSER);
        let b = b.center();
        let r = if crate::unseen() { b.visible(false).focused(false).skip_taskbar(true).build().inspect(crate::vanish) } else { b.build() };
        if let Ok(w) = &r { tint(w); let x = w.clone(); w.on_window_event(move |e| if matches!(e, tauri::WindowEvent::ThemeChanged(_)) { tint(&x); }); }
        let _ = app.run_on_main_thread(|| crate::wake(false));
        if let Err(e) = r { crate::note(&format!("창을 열지 못함 {e}")); }
    });
}
#[tauri::command]
pub fn panel(app: AppHandle, which: String) { open(&app, match which.as_str() { "plan" => "plan", "about" => "about", "contact" => "contact", "welcome" => "welcome", "dupes" => "dupes", "skin" => "skin", "ai" => "ai", "folders" => "folders", "resume" => "resume", _ => "history" }); }

#[cfg(test)]
mod tests {
    use super::*;
    /// 이어서 할 때 없어지거나 달라진 파일, 바탕화면 밖으로 가는 길은 뺀다
    #[test] fn resume_checks_again() {
        let d = std::env::temp_dir().join(format!("technyong-rest-{}", std::process::id())); std::fs::create_dir_all(d.join("Image")).unwrap(); std::fs::write(d.join("a.png"), "a").unwrap(); std::fs::create_dir_all(d.join("논문")).unwrap();
        let later = |n: &str, to: &str, new_folder| Later { batch: 7, mark: mark(&d.join(n)).unwrap(), go: Move { from: d.join(n), to: d.join(to).join(n), new_folder, why: String::new() } };
        let (a, f) = (later("a.png", "Image", false), later("논문", "연구", true));
        let r = Rest { moves: vec![a.clone(), f.clone()], undos: vec![3], wish: Some(Wish::usual()) }; assert_eq!(serde_json::from_str::<Rest>(&serde_json::to_string(&r).unwrap()).unwrap(), r);
        assert!(still(&d, &a).is_ok() && still(&d, &f).is_ok_and(|m| m.new_folder)); std::fs::write(d.join("논문/b.txt"), "b").unwrap(); assert!(still(&d, &f).is_ok());
        assert_eq!(still(&d, &later("a.png", "없는 폴더", false)), Err("넣을 폴더가 없음"));
        assert_eq!(still(&d, &later("a.png", "../밖", true)), Err("폴더를 알 수 없음")); assert_eq!(still(&d, &later("a.png", "Image/안", true)), Err("폴더를 알 수 없음")); assert_eq!(still(&d.join("Image"), &a), Err("폴더를 알 수 없음"));
        std::fs::write(d.join("Image/a.png"), "z").unwrap(); assert_eq!(still(&d, &a), Err("같은 이름의 파일이 있음")); std::fs::remove_file(d.join("Image/a.png")).unwrap();
        std::fs::write(d.join("a.png"), "ab").unwrap(); assert_eq!(still(&d, &a), Err("그사이 내용이 달라짐")); std::fs::remove_file(d.join("a.png")).unwrap(); assert_eq!(still(&d, &a), Err("파일이 없음"));
        std::fs::remove_dir_all(&d).unwrap();
    }
    #[test] fn new_arrivals_wait_a_minute() {
        let p = std::env::temp_dir().join(format!("technyong-came-{}", std::process::id())); std::fs::write(&p, "a").unwrap(); let now = SystemTime::now();
        assert!(just_came(&p, now) && !just_came(&p, now + Duration::from_secs(61))); std::fs::remove_file(&p).unwrap();
    }
    /// 문의 글에 특수 문자가 있어도 받는 주소나 다른 칸이 바뀌지 않는다
    #[test] fn letters() {
        let u = letter("[정리하뇽] 문의", "가 & b?c=d#e\n&bcc=x@y.z \"%0A");
        assert!(u.starts_with("mailto:sungchan@seoultech.ac.kr?subject=%5B%EC%A0%95") && u.is_ascii());
        assert_eq!((u.matches('&').count(), u.matches('?').count(), u.matches('@').count(), u.contains('#') || u.contains('"') || u.contains(' ')), (1, 1, 1, false));
        assert!(u.contains("%0D%0A%26bcc%3Dx%40y.z") && u.ends_with("%22%250A"));
    }
}
