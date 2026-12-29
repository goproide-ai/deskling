"""실제 마우스로 클릭과 끌기를 시험한다. 커서가 정리하뇽 위에 있을 때만 누른다"""
import ctypes, ctypes.wintypes as W, os, pathlib, subprocess, sys, tempfile, time
from PIL import ImageGrab
u = ctypes.windll.user32; ctypes.windll.shcore.SetProcessDpiAwareness(2)
for f in ('FindWindowW', 'WindowFromPoint', 'GetAncestor', 'GetWindow'): getattr(u, f).restype = ctypes.c_void_p
u.GetWindow.argtypes = [ctypes.c_void_p, W.UINT]; u.FindWindowW.argtypes = [W.LPCWSTR] * 2; u.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.c_void_p]; u.GetAncestor.argtypes = [ctypes.c_void_p, W.UINT]; u.WindowFromPoint.argtypes = [W.POINT]
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); [f.unlink() for f in out.glob('*.png')]
log = pathlib.Path(tempfile.mkdtemp()) / 'log.txt'; old = W.POINT(); u.GetCursorPos(ctypes.byref(old))
p = subprocess.Popen([str(pathlib.Path('src-tauri/target/release/Deskling.exe').resolve())], env={**os.environ, 'TECHNYONG_LOG': str(log), **({} if len(sys.argv) > 2 else {'TECHNYONG_DO': 'wait:60'})})
time.sleep(3.5); h = u.FindWindowW(None, '정리하뇽'); r = W.RECT()
def rect(): u.GetWindowRect(h, ctypes.byref(r)); return r.left, r.top, r.right - r.left, r.bottom - r.top
def mine(): c = W.POINT(); u.GetCursorPos(ctypes.byref(c)); return u.GetAncestor(u.WindowFromPoint(c), 2) == h
def body(): x, y, w, k = rect(); return x + w // 2, y + int(k * (0.62 if y > -400 else 0.72))
def under():
    x, y, w, k = rect(); g = u.GetWindow(h, 2); z = 0; n = 0
    while g:
        if u.IsWindowVisible(ctypes.c_void_p(g)): n += 1
        g = u.GetWindow(g, 2)
    return n
def shot(n):
    print('  ', n, '아래에 깔린 창', under())
    x, y, w, k = rect(); ImageGrab.grab((x - 200, y - 50, x + w + 200, y + k + 50), all_screens=True).save(out / f'{n}.png')
def glide(a, b, s):
    t = time.perf_counter()
    while (k := (time.perf_counter() - t) / s) < 1: k = k * k * (3 - 2 * k); u.SetCursorPos(int(a[0] + (b[0] - a[0]) * k), int(a[1] + (b[1] - a[1]) * k)); time.sleep(0.008)
    u.SetCursorPos(*map(int, b))
def dragto(name, *stops):
    q = body(); u.SetCursorPos(*q); time.sleep(0.4)
    if not mine(): print(name, '커서가 정리하뇽 위에 있지 않아 누르지 않음'); return
    u.mouse_event(2, 0, 0, 0, 0)
    try:
        for i, s in enumerate(stops):
            glide(q, s, 1.1); q = s
            if i == 0: shot(name + '-끄는중')
        time.sleep(0.3); b = body(); print(name, '커서와 몸 거리', b[0] - q[0], b[1] - q[1])
    finally: u.mouse_event(4, 0, 0, 0, 0)
    time.sleep(1.0); shot(name + '-놓은뒤')
def pace(name):
    a = []; t = time.perf_counter()
    while time.perf_counter() - t < 9: x, y, *_ = rect(); a.append((time.perf_counter(), x, y)); time.sleep(0.05)
    v = sorted(((q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2) ** .5 / (q[0] - p[0]) for p, q in zip(a, a[4:])); print(name, '9초 동안 가장 빠른 걸음', round(v[int(len(v) * .97)]), 'px/s')
def tap(): u.mouse_event(2, 0, 0, 0, 0); time.sleep(0.05); u.mouse_event(4, 0, 0, 0, 0)
if len(sys.argv) > 2:
    for name in ('켜기', '끄기'):
        u.SetCursorPos(*body()); time.sleep(0.5)
        if mine(): tap(); time.sleep(0.09); tap(); time.sleep(0.45); shot(name); pace(name)
        else:
            c = W.POINT(); u.GetCursorPos(ctypes.byref(c)); b = ctypes.create_unicode_buffer(99); g = u.GetAncestor(u.WindowFromPoint(c), 2); u.GetClassNameW(ctypes.c_void_p(g), b, 99); print('누르지 않음. 커서', c.x, c.y, '목표', body(), '아래 창', b.value)
    u.SetCursorPos(old.x, old.y); time.sleep(0.6); p.kill(); print(log.read_text('utf8')); sys.exit()
try:
    x, y, w, k = rect(); u.SetCursorPos(x + 40, y + 40); time.sleep(0.4); print('빈 곳은 바탕화면으로 통과', not mine())
    u.SetCursorPos(*body()); time.sleep(0.4); print('몸 위에서 잡힘', mine())
    if mine(): u.mouse_event(2, 0, 0, 0, 0); time.sleep(0.06); u.mouse_event(4, 0, 0, 0, 0); time.sleep(0.9); shot('클릭')
    time.sleep(1.5); dragto('주모니터', (1900, 700)); dragto('보조모니터', (1700, 300), (1500, -500)); dragto('되돌아옴', (1500, 100), (2100, 1100))
finally:
    u.SetCursorPos(old.x, old.y); time.sleep(0.3); p.kill(); print(log.read_text('utf8'))
