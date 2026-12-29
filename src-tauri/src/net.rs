//! HTTPS 요청과 암호 기능. Windows에 들어 있는 것만 쓴다
use std::ffi::c_void;
use windows::{core::{w, HSTRING, PCWSTR}, Win32::{Foundation::{LocalFree, HLOCAL}, Networking::WinHttp::*, Security::Cryptography::*}};

pub const OFFLINE: &str = "인터넷에 연결하지 못했습니다";
const MOST: usize = 8 << 20;
pub struct Reply { pub status: u16, pub body: String }

struct Handle(*mut c_void);
impl Drop for Handle { fn drop(&mut self) { if !self.0.is_null() { unsafe { let _ = WinHttpCloseHandle(self.0); } } } }
fn got(h: *mut c_void) -> Result<Handle, String> { if h.is_null() { Err(OFFLINE.into()) } else { Ok(Handle(h)) } }

/// 시험용 가짜 서버. 이 PC 안의 주소만 받는다
pub fn fake() -> Option<String> {
    let s = std::env::var("TECHNYONG_AI").ok()?; let port = s.strip_prefix("http://127.0.0.1:")?;
    port.parse::<u16>().ok().map(|p| format!("http://127.0.0.1:{p}"))
}
/// 주소를 나눈다. https만 받고, http는 시험용 가짜 서버일 때만 받는다
fn split(url: &str) -> Result<(bool, String, u16, String), String> {
    let bad = || "잘못된 주소".to_string();
    let (safe, rest) = if let Some(r) = url.strip_prefix("https://") { (true, r) } else if fake().is_some_and(|f| url.starts_with(&format!("{f}/"))) { (false, &url[7..]) } else { return Err(bad()) };
    let (host, path) = rest.split_once('/').ok_or_else(bad)?;
    let (host, port) = match host.split_once(':') { Some((h, p)) => (h, p.parse().map_err(|_| bad())?), None => (host, 443) };
    Ok((safe, host.into(), port, format!("/{path}")))
}

/// 답을 끝까지 받는다. 다른 주소로 넘기라는 답은 따르지 않는다. 키가 다른 곳으로 가지 않게 한다
pub fn send(method: &str, url: &str, headers: &[(&str, &str)], body: &[u8]) -> Result<Reply, String> {
    let (safe, host, port, path) = split(url)?;
    if headers.iter().any(|(_, v)| !v.bytes().all(|b| (b' '..=b'~').contains(&b))) { return Err("키에 쓸 수 없는 글자가 있습니다".into()); }
    let lines: Vec<u16> = headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect::<String>().encode_utf16().collect();
    let off = |_| OFFLINE.to_string();
    unsafe {
        let s = got(WinHttpOpen(w!("Deskling"), if safe { WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY } else { WINHTTP_ACCESS_TYPE_NO_PROXY }, PCWSTR::null(), PCWSTR::null(), 0))?;
        WinHttpSetTimeouts(s.0, 10_000, 15_000, 30_000, 240_000).map_err(off)?;
        let c = got(WinHttpConnect(s.0, &HSTRING::from(host), port, 0))?;
        let r = got(WinHttpOpenRequest(c.0, &HSTRING::from(method), &HSTRING::from(path), PCWSTR::null(), PCWSTR::null(), std::ptr::null(), if safe { WINHTTP_FLAG_SECURE } else { WINHTTP_OPEN_REQUEST_FLAGS(0) }))?;
        WinHttpSetOption(Some(r.0 as _), WINHTTP_OPTION_REDIRECT_POLICY, Some(&WINHTTP_OPTION_REDIRECT_POLICY_NEVER.to_ne_bytes())).map_err(off)?;
        let n = body.len() as u32;
        WinHttpSendRequest(r.0, (!lines.is_empty()).then_some(&lines[..]), (n > 0).then_some(body.as_ptr() as _), n, n, 0).map_err(off)?;
        WinHttpReceiveResponse(r.0, std::ptr::null_mut()).map_err(off)?;
        let (mut code, mut size) = (0u32, 4u32);
        WinHttpQueryHeaders(r.0, WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER, PCWSTR::null(), Some(&mut code as *mut u32 as _), &mut size, std::ptr::null_mut()).map_err(off)?;
        let (mut out, mut part) = (vec![], vec![0u8; 16384]);
        loop {
            let mut n = 0u32; WinHttpReadData(r.0, part.as_mut_ptr() as _, part.len() as u32, &mut n).map_err(off)?;
            if n == 0 { break; }
            out.extend_from_slice(&part[..n as usize]); if out.len() > MOST { return Err("답이 너무 깁니다".into()); }
        }
        Ok(Reply { status: code as u16, body: String::from_utf8_lossy(&out).into_owned() })
    }
}

/// 지금 Windows 사용자만 풀 수 있게 잠근다
pub fn seal(plain: &[u8]) -> Result<Vec<u8>, String> { lock(plain, true) }
pub fn open(sealed: &[u8]) -> Result<Vec<u8>, String> { lock(sealed, false) }
fn lock(data: &[u8], on: bool) -> Result<Vec<u8>, String> {
    let (a, mut z) = (CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as _ }, CRYPT_INTEGER_BLOB::default());
    unsafe {
        if on { CryptProtectData(&a, w!("Deskling"), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut z) } else { CryptUnprotectData(&a, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut z) }.map_err(|e| e.message())?;
        let v = std::slice::from_raw_parts(z.pbData, z.cbData as usize).to_vec();
        std::ptr::write_bytes(z.pbData, 0, z.cbData as usize); LocalFree(Some(HLOCAL(z.pbData as _))); Ok(v)
    }
}

pub fn random<const N: usize>() -> Result<[u8; N], String> { let mut b = [0; N]; unsafe { BCryptGenRandom(None, &mut b, BCRYPT_USE_SYSTEM_PREFERRED_RNG) }.ok().map_err(|e| e.message())?; Ok(b) }
pub fn sha256(data: &[u8]) -> Result<[u8; 32], String> { let mut h = [0; 32]; unsafe { BCryptHash(BCRYPT_SHA256_ALG_HANDLE, None, data, &mut h) }.ok().map_err(|e| e.message())?; Ok(h) }

/// RS256 서명이 맞는지 본다. n과 e는 공개 키다
pub fn signed(n: &[u8], e: &[u8], data: &[u8], sign: &[u8]) -> bool {
    if n.len() < 256 || e.is_empty() || e.len() > 8 { return false; }
    let Ok(hash) = sha256(data) else { return false };
    let head = [BCRYPT_RSAPUBLIC_MAGIC.0, n.len() as u32 * 8, e.len() as u32, n.len() as u32, 0, 0];
    let blob: Vec<u8> = head.iter().flat_map(|v| v.to_le_bytes()).chain(e.iter().copied()).chain(n.iter().copied()).collect();
    let pad = BCRYPT_PKCS1_PADDING_INFO { pszAlgId: BCRYPT_SHA256_ALGORITHM };
    unsafe {
        let mut key = BCRYPT_KEY_HANDLE::default();
        if BCryptImportKeyPair(BCRYPT_RSA_ALG_HANDLE, None, BCRYPT_RSAPUBLIC_BLOB, &mut key, &blob, 0).is_err() { return false; }
        let ok = BCryptVerifySignature(key, Some(&pad as *const _ as _), &hash, sign, BCRYPT_PAD_PKCS1).is_ok();
        let _ = BCryptDestroyKey(key); ok
    }
}

const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/// 주소에 쓸 수 있는 base64. 끝의 =는 붙이지 않는다
pub fn b64(d: &[u8]) -> String {
    d.chunks(3).flat_map(|c| { let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32; (0..=c.len()).map(move |i| ABC[(v >> (18 - 6 * i)) as usize & 63] as char) }).collect()
}
pub fn unb64(s: &str) -> Option<Vec<u8>> {
    let (mut out, mut v, mut bits) = (vec![], 0u32, 0);
    for b in s.trim_end_matches('=').bytes() { v = v << 6 | ABC.iter().position(|a| *a == b)? as u32; bits += 6; if bits >= 8 { bits -= 8; out.push((v >> bits) as u8); v &= (1 << bits) - 1; } }
    Some(out)
}
pub fn encode(s: &str) -> String { s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect() }
pub fn decode(s: &str) -> Option<String> {
    let (b, mut out, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() { match b[i] { b'%' => { out.push(u8::from_str_radix(std::str::from_utf8(b.get(i + 1..i + 3)?).ok()?, 16).ok()?); i += 2; } b'+' => out.push(b' '), c => out.push(c) } i += 1; }
    String::from_utf8(out).ok()
}
pub fn form(v: &[(&str, &str)]) -> String { v.iter().map(|(k, v)| format!("{k}={}", encode(v))).collect::<Vec<_>>().join("&") }
pub fn query(s: &str) -> std::collections::HashMap<String, String> { s.split('&').filter_map(|p| { let (k, v) = p.split_once('=')?; Some((decode(k)?, decode(v)?)) }).collect() }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn encodings() {
        for (a, b) in [("", ""), ("f", "Zg"), ("fo", "Zm8"), ("foo", "Zm9v"), ("foob", "Zm9vYg")] { assert_eq!(b64(a.as_bytes()), b); assert_eq!(unb64(b).unwrap(), a.as_bytes()); }
        assert!(unb64("a b").is_none()); assert_eq!(b64(&[251, 255]), "-_8"); assert_eq!(decode(&encode("가 &=+%")).unwrap(), "가 &=+%");
        for s in ["%", "%2", "%가", "%zz"] { assert!(decode(s).is_none(), "{s}"); }
        // RFC 7636의 예
        assert_eq!(b64(&sha256(b"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk").unwrap()), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }
    #[test] fn sealing() { let s = seal(b"secret").unwrap(); assert!(!s.windows(6).any(|w| w == b"secret")); assert_eq!(open(&s).unwrap(), b"secret"); assert!(open(b"junk").is_err()); }
    #[test] fn only_https() { for u in ["http://example.com/a", "ftp://a/b", "https://a", "http://127.0.0.1:80/a"] { assert!(split(u).is_err(), "{u}"); } assert_eq!(split("https://a.com/b?c").unwrap(), (true, "a.com".into(), 443, "/b?c".into())); assert!(send("GET", "https://a.com/", &[("x", "a\r\nb: c")], b"").is_err()); }
}
