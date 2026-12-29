//! 주 모니터에 보이는 배경화면을 작은 JPEG로 만든다. 화면을 찍지 않고 그림 파일만 읽으므로 아이콘과 창은 담기지 않는다
use windows::{
    core::{Interface, Error, Result, GUID, PCWSTR},
    Win32::{
        Foundation::{E_FAIL, GENERIC_READ, HGLOBAL, RECT},
        Graphics::Imaging::*,
        System::Com::{StructuredStorage::CreateStreamOnHGlobal, *},
        UI::Shell::*,
    },
};

pub const NONE: &str = "배경화면이 그림이 아니어서 맞출 수 없습니다";
const WIDE: f64 = 1280.0;

/// 배경화면의 방식대로 그림을 놓을 자리. 모니터 기준 왼쪽, 위, 폭, 높이
fn fit(how: DESKTOP_WALLPAPER_POSITION, img: (f64, f64), mon: RECT, all: RECT) -> (f64, f64, f64, f64) {
    let r = if how == DWPOS_SPAN { all } else { mon };
    let (w, h) = ((r.right - r.left) as f64, (r.bottom - r.top) as f64); let (a, b) = (w / img.0, h / img.1);
    let (sx, sy) = match how { DWPOS_STRETCH => (a, b), DWPOS_FIT => (a.min(b), a.min(b)), DWPOS_CENTER | DWPOS_TILE => (1.0, 1.0), _ => (a.max(b), a.max(b)) };
    let (dw, dh) = (img.0 * sx, img.1 * sy); let k = if how == DWPOS_TILE { 0.0 } else { 0.5 };
    ((r.left - mon.left) as f64 + (w - dw) * k, (r.top - mon.top) as f64 + (h - dh) * k, dw, dh)
}

/// com() 안에서 부른다
pub fn jpeg() -> Result<Vec<u8>> {
    unsafe {
        let none = || Error::new(E_FAIL, NONE);
        let d: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL)?;
        let (mut main, mut all) = (None, RECT::default());
        for i in 0..d.GetMonitorDevicePathCount()? {
            let id = d.GetMonitorDevicePathAt(i)?;
            if let Ok(r) = d.GetMonitorRECT(PCWSTR(id.0)) { if r.right > r.left {
                all = if all.right == all.left { r } else { RECT { left: all.left.min(r.left), top: all.top.min(r.top), right: all.right.max(r.right), bottom: all.bottom.max(r.bottom) } };
                if (r.left, r.top) == (0, 0) { if let Ok(p) = d.GetWallpaper(PCWSTR(id.0)) { main = Some((r, p.to_string().unwrap_or_default())); CoTaskMemFree(Some(p.0 as _)); } }
            } }
            CoTaskMemFree(Some(id.0 as _));
        }
        let (mon, path) = main.filter(|m| !m.1.is_empty()).ok_or_else(none)?;
        let f: IWICImagingFactory = CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
        // 원본이 지워졌으면 Windows가 만들어 둔 사본을 읽는다
        let copy = format!("{}\\Microsoft\\Windows\\Themes\\TranscodedWallpaper", std::env::var("APPDATA").unwrap_or_default());
        let img = [path, copy].iter().find_map(|p| f.CreateDecoderFromFilename(PCWSTR(crate::desktop::wide(std::path::Path::new(p)).as_ptr()), None, GENERIC_READ, WICDecodeMetadataCacheOnDemand).and_then(|d| d.GetFrame(0)).ok()).ok_or_else(none)?;
        let (mut w, mut h) = (0, 0); img.GetSize(&mut w, &mut h)?; if w == 0 || h == 0 { return Err(none()); }
        let (mw, mh) = ((mon.right - mon.left) as f64, (mon.bottom - mon.top) as f64); let k = (WIDE / mw).min(1.0);
        let (x, y, dw, dh) = fit(d.GetPosition()?, (w as f64, h as f64), mon, all);
        let (ow, oh) = ((mw * k).round() as i32, (mh * k).round() as i32); let (sw, sh) = (((dw * k).round() as u32).clamp(1, 8192), ((dh * k).round() as u32).clamp(1, 8192)); let (ox, oy) = ((x * k).round() as i32, (y * k).round() as i32);
        let small = f.CreateBitmapScaler()?; small.Initialize(&img, sw, sh, WICBitmapInterpolationModeFant)?;
        let flat = WICConvertBitmapSource(&GUID_WICPixelFormat24bppBGR, &small)?;
        let (line, step) = (sw as usize * 3, (ow as usize * 3).next_multiple_of(4)); let mut src = vec![0u8; line * sh as usize]; flat.CopyPixels(std::ptr::null(), line as u32, &mut src)?;
        // 모니터에 보이는 부분만 옮겨 담는다
        let mut px = vec![0u8; step * oh as usize]; let (l, r) = (ox.max(0), (ox + sw as i32).min(ow));
        if r > l { for n in oy.max(0)..(oy + sh as i32).min(oh) { let (a, b) = (n as usize * step + l as usize * 3, (n - oy) as usize * line + (l - ox) as usize * 3); let c = (r - l) as usize * 3; px[a..a + c].copy_from_slice(&src[b..b + c]); } }
        let s = CreateStreamOnHGlobal(HGLOBAL::default(), true)?;
        let e = f.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null())?; e.Initialize(&s, WICBitmapEncoderNoCache)?;
        let (mut frame, mut more) = (None, None); e.CreateNewFrame(&mut frame, &mut more)?; let frame = frame.ok_or_else(none)?;
        frame.Initialize(more.as_ref())?; frame.SetSize(ow as u32, oh as u32)?; let mut kind: GUID = GUID_WICPixelFormat24bppBGR; frame.SetPixelFormat(&mut kind)?; if kind != GUID_WICPixelFormat24bppBGR { return Err(none()); }
        frame.WritePixels(oh as u32, step as u32, &px)?; frame.Commit()?; e.Commit()?;
        let s: IStream = s.cast()?; let mut n = 0; s.Seek(0, STREAM_SEEK_END, Some(&mut n))?; s.Seek(0, STREAM_SEEK_SET, None)?;
        let mut out = vec![0u8; n as usize]; let mut got = 0; s.Read(out.as_mut_ptr() as _, n as u32, Some(&mut got)).ok()?; out.truncate(got as usize); Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn fits() {
        let m = RECT { left: 0, top: 0, right: 2880, bottom: 1800 }; let all = RECT { left: 0, top: -1440, right: 2880, bottom: 1800 };
        let fit = |a, b, c, d| { let v = super::fit(a, b, c, d); (v.0.round(), v.1.round(), v.2.round(), v.3.round()) };
        assert_eq!(fit(DWPOS_FILL, (5000.0, 3125.0), m, all), (0.0, 0.0, 2880.0, 1800.0));
        assert_eq!(fit(DWPOS_FILL, (1000.0, 1000.0), m, all), (0.0, -540.0, 2880.0, 2880.0));
        assert_eq!(fit(DWPOS_FIT, (1000.0, 1000.0), m, all), (540.0, 0.0, 1800.0, 1800.0));
        assert_eq!(fit(DWPOS_STRETCH, (10.0, 10.0), m, all), (0.0, 0.0, 2880.0, 1800.0));
        assert_eq!(fit(DWPOS_SPAN, (2880.0, 3240.0), m, all), (0.0, -1440.0, 2880.0, 3240.0));
    }
    /// 지금 배경화면을 그림 파일로 만들어 본다
    #[test] #[ignore] fn picture() { let v = crate::desktop::com(jpeg).unwrap(); assert!(v.starts_with(&[0xff, 0xd8])); std::fs::write(std::env::var("WALL_OUT").unwrap(), &v).unwrap(); println!("{}바이트", v.len()); }
}
