"""주 모니터에서 시험을 녹화한다. python app/record.py 출력폴더 [초]"""
import ctypes, ctypes.wintypes as W, os, subprocess, sys, time, pathlib
import numpy as np, cv2
u, g = ctypes.windll.user32, ctypes.windll.gdi32
ctypes.windll.shcore.SetProcessDpiAwareness(2)
for f in (u.GetDC, g.CreateCompatibleDC, g.CreateDIBSection, g.SelectObject): f.restype = ctypes.c_void_p
g.SelectObject.argtypes = [ctypes.c_void_p] * 2; g.CreateCompatibleDC.argtypes = [ctypes.c_void_p]
g.CreateDIBSection.argtypes = [ctypes.c_void_p, ctypes.c_void_p, W.UINT, ctypes.c_void_p, ctypes.c_void_p, W.DWORD]
g.BitBlt.argtypes = [ctypes.c_void_p] + [ctypes.c_int] * 4 + [ctypes.c_void_p] + [ctypes.c_int] * 2 + [W.DWORD]
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); limit = float(sys.argv[2]) if len(sys.argv) > 2 else 25
X, Y, w, h = [int(v) for v in os.environ.get('REGION', '0,0,2880,1720').split(',')]
sc = u.GetDC(None); mem = g.CreateCompatibleDC(sc); bits = ctypes.c_void_p()
bi = (ctypes.c_int32 * 11)(40, w, -h, 1 | 32 << 16, 0, 0, 0, 0, 0, 0, 0)
bmp = g.CreateDIBSection(sc, bi, 0, ctypes.byref(bits), None, 0); g.SelectObject(mem, bmp)
buf = np.ctypeslib.as_array(ctypes.cast(bits, ctypes.POINTER(ctypes.c_uint8)), (h, w, 4))
log = out / 'log.txt'; log.unlink(missing_ok=True)
for f in out.glob('*.jpg'): f.unlink()
p = subprocess.Popen([str(pathlib.Path('src-tauri/target/release/Deskling.exe').resolve())], env={**os.environ, 'TECHNYONG_LOG': str(log.resolve())})
t0 = time.time(); frames = []; last = None
while p.poll() is None and time.time() - t0 < limit:
    a = time.time(); g.BitBlt(mem, 0, 0, w, h, sc, X, Y, 0x40CC0020)
    if last is None or not np.array_equal(last, buf[::7, ::7]): last = buf[::7, ::7].copy(); frames.append((a - t0, cv2.imencode('.jpg', buf[:, :, :3], [1, 92])[1]))
    time.sleep(max(0, 0.03 - (time.time() - a)))
if p.poll() is None: p.kill(); print('시간 초과로 종료')
for t, j in frames: (out / f'{int(t * 1000):06d}.jpg').write_bytes(j.tobytes())
print(len(frames), '장', 'exit', p.poll()); print(log.read_text('utf8') if log.exists() else '기록 없음')
