//! 파일 이동 동의. 동의가 없으면 구경만 한다. 화면이 아니라 여기 적힌 답을 기준으로 막는다
use serde::{Deserialize, Serialize};
use std::{path::{Path, PathBuf}, sync::atomic::{AtomicUsize, Ordering::Relaxed}, time::{SystemTime, UNIX_EPOCH}};
use tauri::{AppHandle, Emitter, Manager, State};

/// 동의 화면의 내용이 달라지면 올린다. 이전 동의는 쓰지 않고 다시 묻는다
const VERSION: u32 = 4;
pub const NO: &str = "동의하기 전에는 파일을 옮기지 않습니다";

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Debug)]
struct Answer { version: u32, agreed: bool, at: u64 }

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(p) = std::env::var_os("TECHNYONG_CONSENT") { return Ok(p.into()); } // 시험용
    Ok(match crate::panel::practice() {
        Some(p) => p.with_file_name("consent.json"),
        None => app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("consent.json"),
    })
}
/// 답이 없거나 읽을 수 없으면 묻지 않은 것으로 본다
fn load(p: &Path) -> Option<Answer> { serde_json::from_str::<Answer>(&std::fs::read_to_string(p).ok()?).ok().filter(|a| a.version == VERSION) }
fn save(p: &Path, agreed: bool) -> Result<(), String> {
    let at = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let e = |e: std::io::Error| format!("동의를 저장하지 못함 {e}");
    if let Some(d) = p.parent() { std::fs::create_dir_all(d).map_err(e)?; }
    let tmp = p.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_string(&Answer { version: VERSION, agreed, at }).map_err(|e| e.to_string())?).map_err(e)?;
    std::fs::rename(&tmp, p).map_err(e)
}
fn answer(app: &AppHandle) -> Option<Answer> { load(&path(app).ok()?) }
pub fn agreed(app: &AppHandle) -> bool { answer(app).is_some_and(|a| a.agreed) }
pub fn asked(app: &AppHandle) -> bool { answer(app).is_some() }

/// 동의 화면에 미리 표시할 수준. 다른 창에서 고르고 넘어왔을 때만 있다
static WANT: AtomicUsize = AtomicUsize::new(NONE);
const NONE: usize = 9;

#[derive(Serialize)]
pub struct Consent { asked: bool, agreed: bool, at: u64, want: Option<usize>, can_move: bool }
#[tauri::command]
pub fn consent_state(app: AppHandle) -> Consent {
    let a = answer(&app); let want = WANT.load(Relaxed);
    Consent { asked: a.is_some(), agreed: a.is_some_and(|a| a.agreed), at: a.map_or(0, |a| a.at), want: (want < 5).then_some(want), can_move: crate::panel::may_move() }
}

/// 메뉴나 승인 창에서 수준을 고른다. 동의가 없으면 바꾸지 않고 동의 화면을 연다
pub fn pick(app: &AppHandle, level: usize) {
    if level > 4 { return; }
    if level > 0 && !agreed(app) { let _ = app.emit("level", 0); ask(app, level); return; }
    let _ = app.emit("level", level);
}
/// 정리 시작을 눌렀다가 동의 화면으로 온 경우. 동의하면 계획을 이어서 연다
pub static THEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub fn ask(app: &AppHandle, level: usize) { WANT.store(level, Relaxed); crate::panel::open(app, "welcome"); }
#[tauri::command]
pub fn pick_level(app: AppHandle, level: usize) { pick(&app, level); }

/// 동의 화면의 답을 저장한다. 0은 구경만 하겠다는 뜻이고, 동의를 거둘 때도 쓴다. free가 참이면 Windows의 아이콘 자동 정렬을 끈다
#[tauri::command]
pub async fn consent_set(app: AppHandle, state: State<'_, crate::panel::Tidy>, level: usize, free: Option<bool>) -> Result<(), String> {
    if level > 4 { return Err("없는 정리 수준".into()); }
    save(&path(&app)?, level > 0)?;
    WANT.store(NONE, Relaxed);
    if level == 0 { crate::panel::forget(&app, &state)?; } else { crate::begin_skin(&app); if free == Some(true) { if let Err(e) = crate::hold(&app, true) { crate::note(&format!("자동 정렬을 끄지 못함 {e}")); } } }
    crate::note(&format!("동의 {}", level > 0));
    let _ = app.emit("level", level); let _ = app.emit("consent", ());
    if THEN.swap(false, Relaxed) && level > 1 { crate::panel::open(&app, "plan"); }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn only_a_clear_yes_counts() {
        let d = std::env::temp_dir().join(format!("technyong-consent-{}", std::process::id())); let p = d.join("consent.json");
        assert!(load(&p).is_none());
        save(&p, true).unwrap(); assert!(load(&p).unwrap().agreed && load(&p).unwrap().at > 0);
        save(&p, false).unwrap(); assert!(!load(&p).unwrap().agreed);
        for s in ["", "true", "{\"agreed\":true}", "{\"version\":1,\"agreed\":true,\"at\":1}"] { std::fs::write(&p, s).unwrap(); assert!(load(&p).is_none(), "{s}"); }
        std::fs::remove_dir_all(d).unwrap();
    }
}
