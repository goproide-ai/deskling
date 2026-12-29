//! 바탕화면 아이콘을 읽고 놓는다. 파일은 덮어쓰지 않고 옮긴다
use serde::{Deserialize, Serialize};
use std::{os::windows::ffi::OsStrExt, path::{Path, PathBuf}, time::{Duration, Instant}};
use windows::{
    core::{w, Interface, Result, PCWSTR},
    Win32::{
        Foundation::{CloseHandle, ERROR_LOCK_VIOLATION, ERROR_SHARING_VIOLATION, HWND, POINT, SIZE},
        Graphics::Gdi::*,
        Storage::FileSystem::*,
        System::{Com::*, Variant::VARIANT},
        UI::{Shell::*, WindowsAndMessaging::*},
    },
};

pub struct View { fv: IFolderView2, list: HWND }

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Item { pub path: String, pub x: i32, pub y: i32 }

/// 셸 COM은 전용 스레드에서 부른다
pub fn com<T: Send + 'static>(f: impl FnOnce() -> Result<T> + Send + 'static) -> std::result::Result<T, String> {
    std::thread::spawn(move || unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok().map_err(|e| e.to_string())?;
        let r = f().map_err(|e| e.to_string());
        CoUninitialize();
        r
    }).join().map_err(|_| "셸 스레드가 멈췄습니다".to_string())?
}

pub fn wide(p: &Path) -> Vec<u16> { p.as_os_str().encode_wide().chain([0]).collect() }

pub fn folder() -> Result<PathBuf> {
    unsafe {
        let p = SHGetKnownFolderPath(&FOLDERID_Desktop, KF_FLAG_DEFAULT, None)?;
        let s = p.to_string().unwrap_or_default();
        CoTaskMemFree(Some(p.0 as _));
        Ok(PathBuf::from(s))
    }
}

impl View {
    pub fn open() -> Result<Self> {
        unsafe {
            let wins: IShellWindows = CoCreateInstance(&ShellWindows, None, CLSCTX_LOCAL_SERVER)?;
            let mut h = 0i32;
            let disp = wins.FindWindowSW(&VARIANT::from(CSIDL_DESKTOP as i32), &VARIANT::default(), SWC_DESKTOP, &mut h, SWFO_NEEDDISPATCH)?;
            let br: IShellBrowser = disp.cast::<IServiceProvider>()?.QueryService(&SID_STopLevelBrowser)?;
            let sv = br.QueryActiveShellView()?;
            let list = FindWindowExW(Some(sv.GetWindow()?), None, w!("SysListView32"), PCWSTR::null())?;
            Ok(Self { fv: sv.cast()?, list })
        }
    }
    /// 아이콘이 들어 있는 최상위 창
    pub fn root(&self) -> isize { unsafe { GetAncestor(self.list, GA_ROOT).0 as isize } }
    /// 아이콘 크기(배율 적용 전)와 칸 간격
    pub fn metrics(&self) -> Result<(i32, POINT)> {
        unsafe {
            let (mut mode, mut size, mut gap) = (FOLDERVIEWMODE(0), 0i32, POINT::default());
            self.fv.GetViewModeAndIconSize(&mut mode, &mut size)?;
            self.fv.GetSpacing(&mut gap)?;
            Ok((size, gap))
        }
    }
    pub fn auto_arrange(&self) -> bool { unsafe { self.fv.GetCurrentFolderFlags().is_ok_and(|f| f & FWF_AUTOARRANGE.0 as u32 != 0) } }
    /// 아이콘 자동 정렬을 켜고 끈다. 켜져 있으면 자리를 정할 수 없다
    pub fn set_auto(&self, on: bool) -> Result<()> { let f = FWF_AUTOARRANGE.0 as u32; unsafe { self.fv.SetCurrentFolderFlags(f, if on { f } else { 0 }) } }
    pub fn snap(&self) -> bool { unsafe { self.fv.GetCurrentFolderFlags().is_ok_and(|f| f & FWF_SNAPTOGRID.0 as u32 != 0) } }
    /// 여러 아이콘을 한꺼번에 놓는다. 없는 아이콘은 건너뛴다
    pub fn place_all(&self, to: &[Item]) -> Result<()> {
        let want: std::collections::HashMap<String, POINT> = to.iter().map(|i| { let mut p = POINT { x: i.x, y: i.y }; unsafe { let _ = ScreenToClient(self.list, &mut p); } (i.path.to_lowercase(), p) }).collect();
        let (mut ids, mut at) = (vec![], vec![]);
        unsafe {
            for i in 0..self.fv.ItemCount(SVGIO_ALLVIEW)? {
                let Ok(name) = self.fv.GetItem::<IShellItem>(i).and_then(|s| s.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)) else { continue };
                let k = name.to_string().unwrap_or_default().to_lowercase(); CoTaskMemFree(Some(name.0 as _));
                if let (Some(p), Ok(id)) = (want.get(&k), self.fv.Item(i)) { ids.push(id as *const _); at.push(*p); }
            }
            let r = if ids.is_empty() { Ok(()) } else { self.fv.SelectAndPositionItems(ids.len() as u32, ids.as_ptr(), Some(at.as_ptr()), SVSI_POSITIONITEM.0 as u32) };
            for i in ids { CoTaskMemFree(Some(i as _)); }
            r
        }
    }
    pub fn items(&self) -> Result<Vec<Item>> {
        unsafe {
            let n = self.fv.ItemCount(SVGIO_ALLVIEW)?;
            let mut out = vec![];
            for i in 0..n {
                let (Ok(pidl), Ok(si)) = (self.fv.Item(i), self.fv.GetItem::<IShellItem>(i)) else { continue };
                let pos = self.fv.GetItemPosition(pidl);
                CoTaskMemFree(Some(pidl as _));
                let (Ok(mut p), Ok(name)) = (pos, si.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)) else { continue };
                let _ = ClientToScreen(self.list, &mut p);
                out.push(Item { path: name.to_string().unwrap_or_default(), x: p.x, y: p.y });
                CoTaskMemFree(Some(name.0 as _));
            }
            Ok(out)
        }
    }
    /// 화면에 노란 기본 폴더로 그려진 항목. 창에 가려져 있어도 아이콘 창만 따로 그려서 본다
    pub fn yellow(&self) -> Result<Vec<PathBuf>> {
        unsafe {
            let (mut r, mut o) = (Default::default(), POINT::default()); GetClientRect(self.list, &mut r)?; let _ = ClientToScreen(self.list, &mut o);
            let (w, h) = (r.right, r.bottom); if w <= 0 || h <= 0 { return Ok(vec![]); }
            let items = self.items()?; let size = self.metrics()?.0 * windows::Win32::UI::HiDpi::GetDpiForWindow(self.list).max(96) as i32 / 96;
            let info = BITMAPINFO { bmiHeader: BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() }, ..Default::default() };
            let dc = CreateCompatibleDC(None); let mut bits = std::ptr::null_mut();
            let bmp = match CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) { Ok(b) => b, Err(e) => { let _ = DeleteDC(dc); return Err(e); } };
            let old = SelectObject(dc, bmp.into()); let drawn = windows::Win32::Storage::Xps::PrintWindow(self.list, dc, windows::Win32::Storage::Xps::PRINT_WINDOW_FLAGS(3)).as_bool(); let _ = GdiFlush();
            let px = std::slice::from_raw_parts(bits as *const [u8; 4], (w * h) as usize);
            let out = if !drawn { vec![] } else { items.into_iter().filter(|i| {
                let (x, y) = (i.x - o.x, i.y - o.y); let (mut n, mut hit) = (0, 0);
                for b in (y.max(0)..(y + size).min(h)).step_by(2) { for a in (x.max(0)..(x + size).min(w)).step_by(2) { let [b, g, r, _] = px[(b * w + a) as usize]; n += 1; hit += (r > 220 && g > 160 && b < 190 && r as i32 - b as i32 > 60) as i32; } }
                n > 0 && hit * 8 > n
            }).map(|i| PathBuf::from(i.path)).collect() };
            SelectObject(dc, old); let _ = DeleteObject(bmp.into()); let _ = DeleteDC(dc); Ok(out)
        }
    }
    pub fn find(&self, path: &Path) -> Option<Item> {
        let want = path.to_string_lossy().to_lowercase();
        self.items().ok()?.into_iter().find(|i| i.path.to_lowercase() == want)
    }
    /// 화면 좌표 자리에 놓는다. 선택 상태는 바꾸지 않는다
    pub fn place(&self, path: &Path, x: i32, y: i32) -> Result<()> {
        unsafe {
            let mut p = POINT { x, y };
            let _ = ScreenToClient(self.list, &mut p);
            for i in 0..self.fv.ItemCount(SVGIO_ALLVIEW)? {
                let si: IShellItem = self.fv.GetItem(i)?;
                let name = si.GetDisplayName(SIGDN_DESKTOPABSOLUTEPARSING)?;
                let same = name.to_string().unwrap_or_default().eq_ignore_ascii_case(&path.to_string_lossy());
                CoTaskMemFree(Some(name.0 as _));
                if same {
                    let pidl = self.fv.Item(i)?;
                    let r = self.fv.SelectAndPositionItems(1, &(pidl as *const _), Some(&p), SVSI_POSITIONITEM.0 as u32);
                    CoTaskMemFree(Some(pidl as _));
                    return r;
                }
            }
            Ok(())
        }
    }
    pub fn count(&self) -> i32 { unsafe { self.fv.ItemCount(SVGIO_ALLVIEW).unwrap_or(-1) } }
    /// 아이콘 수가 줄 때까지 기다린다. 전체 목록을 읽는 것보다 빠르다
    pub fn wait_less(&self, n: i32, limit: Duration) -> bool {
        let t = Instant::now();
        while t.elapsed() < limit { if self.count() < n { return true; } std::thread::sleep(Duration::from_millis(5)); }
        false
    }
    pub fn wait(&self, path: &Path, shown: bool, limit: Duration) -> bool {
        let t = Instant::now();
        while t.elapsed() < limit {
            if self.find(path).is_some() == shown { return true; }
            std::thread::sleep(Duration::from_millis(8));
        }
        false
    }
}

/// 다른 프로그램이 파일을 열어 두었는지 본다. 옮길 권한으로 열어 보고 바로 닫는다
pub fn in_use(p: &Path) -> bool {
    // Office는 열어 둔 문서 옆에 ~$로 시작하는 파일을 둔다
    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
        let cut: String = name.chars().skip(2).collect();
        if p.with_file_name(format!("~${name}")).exists() || p.with_file_name(format!("~${cut}")).exists() { return true; }
    }
    let a = wide(p);
    unsafe {
        match CreateFileW(PCWSTR(a.as_ptr()), DELETE.0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, None, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, None) {
            Ok(h) => { let _ = CloseHandle(h); false }
            Err(e) => [ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION].iter().any(|c| e.code() == c.to_hresult()),
        }
    }
}

/// 같은 이름이 있거나 다른 드라이브면 실패한다. 덮어쓰지 않는다
pub fn move_new(from: &Path, to: &Path) -> Result<()> {
    let (a, b, what) = (wide(from), wide(to), if from.is_dir() { SHCNE_RENAMEFOLDER } else { SHCNE_RENAMEITEM });
    unsafe {
        MoveFileExW(PCWSTR(a.as_ptr()), PCWSTR(b.as_ptr()), MOVE_FILE_FLAGS(0))?;
    }
    // FLUSH를 써야 아이콘이 바로 사라진다. 호출이 1초쯤 걸려 따로 보낸다
    std::thread::spawn(move || unsafe { SHChangeNotify(what, SHCNF_PATHW | SHCNF_FLUSH, Some(a.as_ptr() as _), Some(b.as_ptr() as _)) });
    Ok(())
}
pub fn notify_new(p: &Path, dir: bool) {
    let a = wide(p);
    unsafe { SHChangeNotify(if dir { SHCNE_MKDIR } else { SHCNE_CREATE }, SHCNF_PATHW, Some(a.as_ptr() as _), None) }
}
/// 치운 폴더의 아이콘이 화면에 남지 않게 탐색기에 알린다
pub fn notify_gone(dir: &Path) { let a = wide(dir); unsafe { SHChangeNotify(SHCNE_RMDIR, SHCNF_PATHW, Some(a.as_ptr() as _), None) } }

/// 바탕화면에 보이는 것과 같은 아이콘 그림. RGBA
pub fn picture(path: &Path, size: i32) -> Result<(i32, i32, Vec<u8>)> { image(path, size, if crate::skin::peek() { SIIGBF_RESIZETOFIT } else { SIIGBF_RESIZETOFIT | SIIGBF_ICONONLY }) }
/// 사진과 영상의 미리보기. 만들 수 없으면 오류를 준다
pub fn preview(path: &Path, size: i32) -> Result<(i32, i32, Vec<u8>)> {
    let mut r = image(path, size, SIIGBF_RESIZETOFIT | SIIGBF_THUMBNAILONLY)?;
    if r.2.chunks_exact(4).all(|p| p[3] == 0) { for p in r.2.chunks_exact_mut(4) { p[3] = 255; } } // 투명도 값이 없는 그림
    Ok(r)
}
fn image(path: &Path, size: i32, how: SIIGBF) -> Result<(i32, i32, Vec<u8>)> {
    unsafe {
        let a = wide(path);
        let f: IShellItemImageFactory = SHCreateItemFromParsingName(PCWSTR(a.as_ptr()), None)?;
        let bmp = f.GetImage(SIZE { cx: size, cy: size }, how)?;
        let mut info = BITMAP::default();
        GetObjectW(bmp.into(), size_of::<BITMAP>() as i32, Some(&mut info as *mut _ as _));
        let (w, h) = (info.bmWidth, info.bmHeight.abs());
        let mut head = BITMAPINFO::default();
        head.bmiHeader = BITMAPINFOHEADER { biSize: size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, ..Default::default() };
        let mut px = vec![0u8; (w * h * 4) as usize];
        let dc = CreateCompatibleDC(None);
        GetDIBits(dc, bmp, 0, h as u32, Some(px.as_mut_ptr() as _), &mut head, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(bmp.into());
        for p in px.chunks_exact_mut(4) {
            p.swap(0, 2);
            let a = p[3] as u32;
            if a > 0 && a < 255 { for c in &mut p[..3] { *c = ((*c as u32 * 255 + a / 2) / a).min(255) as u8; } }
        }
        Ok((w, h, px))
    }
}

/// 주소를 기본 앱으로 연다
pub fn open_url(url: &str) -> windows::core::Result<()> {
    use windows::{core::{w, HSTRING}, Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL}};
    let r = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(url), None, None, SW_SHOWNORMAL) };
    if r.0 as isize > 32 { Ok(()) } else { Err(windows::core::Error::new(windows::Win32::Foundation::E_FAIL, "메일 창을 열지 못함")) }
}
/// 메일 주소를 여는 기본 앱이 메일 앱인지 본다. 브라우저로 정해져 있으면 엉뚱한 로그인 화면이 열린다
pub fn mail_app() -> bool {
    if let Ok(v) = std::env::var("TECHNYONG_MAIL") { return v == "1"; } // 자동 시험에서만 쓴다
    use windows::{core::{w, PWSTR}, Win32::UI::Shell::{AssocQueryStringW, ASSOCF_IS_PROTOCOL, ASSOCSTR_PROGID}};
    let (mut b, mut n) = ([0u16; 260], 260u32);
    if unsafe { AssocQueryStringW(ASSOCF_IS_PROTOCOL, ASSOCSTR_PROGID, w!("mailto"), None, Some(PWSTR(b.as_mut_ptr())), &mut n) }.is_err() { return false; }
    is_mail_app(&String::from_utf16_lossy(&b[..b.iter().position(|c| *c == 0).unwrap_or(b.len())]))
}
fn is_mail_app(id: &str) -> bool {
    let id = id.to_lowercase();
    !id.is_empty() && !["chrome", "edge", "firefox", "whale", "opera", "brave", "vivaldi", "chromium"].iter().any(|b| id.contains(b)) && !["arc", "ie."].iter().any(|b| id.starts_with(b))
}
/// 글을 클립보드에 넣는다
pub fn copy(text: &str) -> windows::core::Result<()> {
    use windows::Win32::{Foundation::{GlobalFree, HANDLE}, System::{DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData}, Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE}}};
    let t: Vec<u16> = text.encode_utf16().chain([0]).collect();
    unsafe {
        // 다른 프로그램이 잠깐 쓰고 있을 수 있어 몇 번 다시 연다
        let mut tries = 0; while let Err(e) = OpenClipboard(None) { tries += 1; if tries > 10 { return Err(e); } std::thread::sleep(std::time::Duration::from_millis(30)); }
        let done = (|| {
            let m = GlobalAlloc(GMEM_MOVEABLE, t.len() * 2)?; let p = GlobalLock(m) as *mut u16;
            if p.is_null() { let _ = GlobalFree(Some(m)); return Err(windows::core::Error::from_win32()); }
            std::ptr::copy_nonoverlapping(t.as_ptr(), p, t.len()); let _ = GlobalUnlock(m);
            let r = EmptyClipboard().and_then(|_| SetClipboardData(13, Some(HANDLE(m.0)))); if r.is_err() { let _ = GlobalFree(Some(m)); } r.map(|_| ()) // 13은 유니코드 글
        })();
        let _ = CloseClipboard(); done
    }
}
#[cfg(test)]
mod mail {
    #[test] fn browsers_are_not_mail_apps() {
        for id in ["ChromeHTML", "MSEdgeHTM", "FirefoxURL-308046B0AF4A39CB", "WhaleHTM", "IE.HTTP", ""] { assert!(!super::is_mail_app(id), "{id}"); }
        for id in ["Outlook.URL.mailto.15", "AppXbx2ce4vcxjdhff3d1ms66qqzk12zn827", "Thunderbird.Url.mailto", "eM Client.mailto"] { assert!(super::is_mail_app(id), "{id}"); }
    }
    /// 클립보드가 따로인 공간을 만들어 시험한다. 사용자가 복사해 둔 것은 건드리지 않는다
    #[test] #[ignore] fn copies() {
        use std::ffi::c_void as V;
        #[link(name = "user32")] extern "system" { fn CreateWindowStationW(n: *const u16, f: u32, a: u32, s: *const V) -> *mut V; fn SetProcessWindowStation(h: *mut V) -> i32; fn OpenClipboard(h: *mut V) -> i32; fn GetClipboardData(f: u32) -> *mut V; fn CloseClipboard() -> i32; }
        unsafe {
            let h = CreateWindowStationW(std::ptr::null(), 0, 0x37f, std::ptr::null()); assert!(!h.is_null()); assert!(SetProcessWindowStation(h) != 0);
            super::copy("sungchan@seoultech.ac.kr").unwrap(); assert!(OpenClipboard(std::ptr::null_mut()) != 0);
            let p = GetClipboardData(13); assert!(!p.is_null()); let t = windows::core::PCWSTR(windows::Win32::System::Memory::GlobalLock(windows::Win32::Foundation::HGLOBAL(p)) as _).to_string().unwrap(); CloseClipboard();
            println!("복사한 글 {t}"); assert_eq!(t, "sungchan@seoultech.ac.kr");
        }
    }
    #[test] #[ignore] fn this_pc() { println!("메일 앱 {}", super::mail_app()); }
}
