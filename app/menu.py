"""우클릭 메뉴, 숨기기, 다시 부르기를 실제 마우스로 시험한다. python app/menu.py 장면폴더"""
import ctypes, ctypes.wintypes as W, os, pathlib, subprocess, sys, tempfile, time, psutil
from PIL import ImageGrab
u = ctypes.windll.user32; ctypes.windll.shcore.SetProcessDpiAwareness(2); P = ctypes.c_void_p
for f in ('FindWindowW', 'FindWindowExW', 'WindowFromPoint', 'GetAncestor', 'GetForegroundWindow', 'SendMessageW'): getattr(u, f).restype = P
u.FindWindowW.argtypes = [W.LPCWSTR] * 2; u.FindWindowExW.argtypes = [P, P, W.LPCWSTR, W.LPCWSTR]; u.GetWindowRect.argtypes = [P, P]; u.GetAncestor.argtypes = [P, W.UINT]; u.WindowFromPoint.argtypes = [W.POINT]
u.SendMessageW.argtypes = u.PostMessageW.argtypes = [P, W.UINT, P, P]; u.IsWindowVisible.argtypes = [P]; u.GetMenuItemRect.argtypes = [P, P, W.UINT, P]; u.GetWindowThreadProcessId.argtypes = [P, P]
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); [f.unlink() for f in out.glob('*.png')]
log = pathlib.Path(tempfile.mkdtemp()) / 'log.txt'; exe = str(pathlib.Path('src-tauri/target/release/Deskling.exe').resolve()); old = W.POINT(); u.GetCursorPos(ctypes.byref(old))
def launch(do): return subprocess.Popen([exe], env={**os.environ, 'TECHNYONG_LOG': str(log), 'TECHNYONG_DO': do})
def rect(): u.GetWindowRect(h, ctypes.byref(r)); return r.left, r.top, r.right - r.left, r.bottom - r.top
def body(): x, y, w, k = rect(); return x + w // 2, y + int(k * .62)
def at(): c = W.POINT(); u.GetCursorPos(ctypes.byref(c)); return u.GetAncestor(u.WindowFromPoint(c), 2)
def press(a, b): u.mouse_event(a, 0, 0, 0, 0); time.sleep(.05); u.mouse_event(b, 0, 0, 0, 0)
def shot(n): x, y, w, k = rect(); ImageGrab.grab((x - 100, y, x + w + 300, y + k + 150), all_screens=True).save(out / f'{n}.png')
def menu():
    u.SetCursorPos(*body()); time.sleep(.4)
    if at() != h: c = W.POINT(); u.GetCursorPos(ctypes.byref(c)); b = ctypes.create_unicode_buffer(99); u.GetClassNameW(P(at()), b, 99); print('누르지 않음. 커서', (c.x, c.y), '목표', body(), '위에 있는 창', b.value); return None
    press(8, 16); time.sleep(.6); return u.FindWindowW('#32768', None)
def until(ok, sec=8):
    t = time.time()
    while time.time() - t < sec and not ok(): time.sleep(.05)
    return bool(ok())
vis = lambda: bool(u.IsWindowVisible(h)); r = W.RECT(); p = launch('wait:90')
def items(m):
    hm = u.SendMessageW(m, 0x1E1, None, None); v = []
    for i in range(u.GetMenuItemCount(hm)): q = W.RECT(); u.GetMenuItemRect(None, hm, i, ctypes.byref(q)); v.append(((q.left + q.right) // 2, (q.top + q.bottom) // 2))
    return v
def choose(m, i, wait=.3):
    u.SetCursorPos(*items(m)[i]); time.sleep(wait)
    if at() == m: press(2, 4); return True
    print('메뉴 위가 아니어서 누르지 않음'); return False
def tray():
    """접힌 트레이 목록을 펼친 뒤 왼쪽 클릭 신호를 보낸다"""
    n = u.FindWindowExW(u.FindWindowW('Shell_TrayWnd', None), None, 'TrayNotifyWnd', None); c = u.FindWindowExW(n, None, 'Button', None); q = W.RECT(); u.GetWindowRect(c, ctypes.byref(q))
    u.SetCursorPos((q.left + q.right) // 2, (q.top + q.bottom) // 2); time.sleep(.2)
    if not c or u.WindowFromPoint(W.POINT((q.left + q.right) // 2, (q.top + q.bottom) // 2)) != c: print('트레이 화살표를 찾지 못함'); return False
    press(2, 4); time.sleep(.8); g = None; ok = False
    while g := u.FindWindowExW(None, g, 'tray_icon_app', None):
        d = W.DWORD(); u.GetWindowThreadProcessId(g, ctypes.byref(d))
        if d.value == p.pid: ok = bool(u.PostMessageW(g, 6002, None, 0x0202))
    time.sleep(.3); press(2, 4); return ok
u.GetMenuItemCount.argtypes = [P]
try:
    time.sleep(3.5); h = u.FindWindowW(None, '정리하뇽'); front = u.GetForegroundWindow()
    m = menu(); print('우클릭 메뉴 열림', bool(m))
    if m:
        shot('1메뉴'); print('메뉴가 키보드를 받음', u.GetForegroundWindow() == h); u.keybd_event(27, 0, 0, 0); u.keybd_event(27, 0, 2, 0); time.sleep(.5)
        print('Esc로 닫힘', not u.FindWindowW('#32768', None), '쓰던 창으로 돌아감', u.GetForegroundWindow() == front)
    if len(sys.argv) > 2: # 메뉴에서 두 창을 여는지만 본다
        for i, n in ((0, '정리하뇽 · 옮길 목록'), (1, '정리하뇽 · 옮긴 기록'), (6, '정리하뇽 정보')):
            m = menu(); m and choose(m, i); print(n, '열림', until(lambda: u.FindWindowW(None, n) and u.IsWindowVisible(u.FindWindowW(None, n))))
            w = u.FindWindowW(None, n); time.sleep(.8)
            if w: u.PostMessageW(w, 0x10, None, None); print('닫아도 정리하뇽은 남음', until(lambda: not u.FindWindowW(None, n)) and vis())
        sys.exit()
    m = menu()
    if m:
        choose(m, 2, .7); time.sleep(.6); q = None; sub = None
        while q := u.FindWindowExW(None, q, '#32768', None):
            if q != m and u.IsWindowVisible(q): sub = q
        shot('2정리 수준'); print('정리 수준 메뉴 열림', bool(sub))
        if sub: choose(sub, 3); time.sleep(.6); shot('3수준 바꿈'); time.sleep(1.5)
    m = menu()
    if m and choose(m, 2, .7):
        time.sleep(.5); q = None; sub = None
        while q := u.FindWindowExW(None, q, '#32768', None):
            if q != m and u.IsWindowVisible(q): sub = q
        if sub: shot('4체크'); choose(sub, 2); time.sleep(.5)
    m = menu()
    if m: u.SetCursorPos(*items(m)[7]); time.sleep(.3); choose(m, 7); time.sleep(1); shot('5인사'); print('숨음', until(lambda: not vis()))
    ps = [psutil.Process(p.pid)] + psutil.Process(p.pid).children(recursive=True); [c.cpu_percent() for c in ps]; time.sleep(5); print('숨은 동안 CPU 코어 1개 기준', round(sum(c.cpu_percent() for c in ps), 1), '%')
    subprocess.run([exe], env={**os.environ, 'TECHNYONG_LOG': str(log)}); print('앱을 다시 켜서 부름', until(vis)); time.sleep(.9); shot('6다시 나옴')
    print('트레이 신호 보냄', tray(), '숨음', until(lambda: not vis())); time.sleep(.5); print('트레이 신호 보냄', tray(), '나옴', until(vis))
    p.kill(); time.sleep(1.5); log.write_text(log.read_text('utf8') + '--- 옮기는 중 숨기기\n', 'utf8'); p = launch('later:9,demo,wait:60'); mark = lambda: log.read_text('utf8').split('---')[-1]
    print('들기 시작', until(lambda: '파일 이동 끝' in mark(), 15)); time.sleep(.6); h = u.FindWindowW(None, '정리하뇽'); until(lambda: '숨기 요청' in mark(), 9); time.sleep(.3); shot('7옮기는 중'); print('숨음', until(lambda: not vis(), 15), '넣은 뒤 숨음', '폴더에 넣음' in mark())
finally: u.SetCursorPos(old.x, old.y); p.kill(); print(log.read_text('utf8'))
