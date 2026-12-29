"""창의 움직임을 잰다. python app/probe.py "시험순서" [최대초] [장면 저장 폴더]"""
import ctypes, ctypes.wintypes as W, os, pathlib, subprocess, sys, tempfile, time
import numpy as np, psutil
from PIL import ImageGrab
u = ctypes.windll.user32; ctypes.windll.shcore.SetProcessDpiAwareness(2)
u.FindWindowW.restype = u.WindowFromPoint.restype = u.GetAncestor.restype = ctypes.c_void_p
u.FindWindowW.argtypes = [W.LPCWSTR] * 2; u.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.c_void_p]; u.GetAncestor.argtypes = [ctypes.c_void_p, W.UINT]; u.WindowFromPoint.argtypes = [W.POINT]
EXE = str(pathlib.Path('src-tauri/target/release/Deskling.exe').resolve())
NAME = {}
def main():
    log = pathlib.Path(tempfile.mkdtemp()) / 'log.txt'; limit = float(sys.argv[2]) if len(sys.argv) > 2 else 50
    shots = pathlib.Path(sys.argv[3]) if len(sys.argv) > 3 else None
    if shots: shots.mkdir(parents=True, exist_ok=True); [f.unlink() for f in shots.glob('*.png')]
    p = subprocess.Popen([EXE], env={**os.environ, 'TECHNYONG_LOG': str(log), **({'TECHNYONG_DO': sys.argv[1]} if sys.argv[1] else {})}); ps = psutil.Process(p.pid)
    t0 = time.perf_counter(); s = []; h = None; r = W.RECT(); last = None; nextshot = 3; cpu = {}
    while p.poll() is None and time.perf_counter() - t0 < limit:
        h = h or u.FindWindowW(None, '정리하뇽')
        if h and u.GetWindowRect(h, ctypes.byref(r)):
            v = (r.left, r.top, r.right - r.left, r.bottom - r.top)
            if v != last: s.append((time.perf_counter() - t0, *v)); last = v
        now = time.perf_counter() - t0
        if h and now > nextshot:
            nextshot += 1.5
            for q in [ps, *ps.children(recursive=True)]:
                try:
                    if q.pid not in NAME: NAME[q.pid] = next((x for x in q.cmdline() if x.startswith('--type')), q.name())
                    c = q.cpu_times(); cpu.setdefault(q.pid, []).append((now, c.user + c.system, q.memory_info().private))
                except psutil.Error: pass
            if shots: ImageGrab.grab((last[0]-300, last[1]-150, last[0]+last[2]+300, last[1]+last[3]+150), all_screens=True).save(shots / f'{int(now*1000):06d}.png')
        time.sleep(0.001)
    if p.poll() is None: p.kill(); print('시간 초과로 종료')
    print(log.read_text('utf8'))
    a = np.array(s); t, x, y = a[:, 0], a[:, 1], a[:, 2]
    L = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(y)))]); e = []
    for i in range(10, len(t) - 10):
        w = slice(i - 10, i + 11)
        if t[w][-1] - t[w][0] < 0.6 and L[w][-1] - L[w][0] > 40: q = np.polyfit(t[w] - t[i], L[w], 2); e.append(abs(L[i] - q[2]))
    if e: print(f'걷는 동안 매끄러운 곡선에서 벗어난 거리: 중앙값 {np.median(e):.2f}px 95% {np.percentile(e, 95):.2f}px 최대 {max(e):.1f}px')
    sz = [(round(q[0], 2), int(q[3]), int(q[4])) for i, q in enumerate(s) if i == 0 or q[3:] != s[i-1][3:]]; print('창 크기 변화', sz)
    grid = np.arange(t[0], t[-1], 1 / 60); X = x[np.searchsorted(t, grid, 'right') - 1]; Y = y[np.searchsorted(t, grid, 'right') - 1]
    v = np.hypot(np.diff(X), np.diff(Y)); k = np.ones(15) / 15; m = np.convolve(v, k, 'same'); on = m > 2
    print(f'창 크기 {sorted(set((int(q[3]), int(q[4])) for q in s))}  이동 범위 x {x.min():.0f}~{x.max():.0f} y {y.min():.0f}~{y.max():.0f}')
    if on.any(): d = np.abs(v - m)[on]; print(f'60Hz 한 칸 평균 {m[on].mean():.1f}px, 평균에서 벗어남 중앙값 {np.median(d):.1f}px 95% {np.percentile(d, 95):.1f}px, 한 번에 {v.max():.0f}px, 멈칫한 칸 {np.mean(v[on] == 0) * 100:.1f}%')
    for q, c in cpu.items():
        if len(c) > 1 and (c[-1][1]-c[0][1])/(c[-1][0]-c[0][0]) > .02: print('  ', NAME.get(q), f'{(c[-1][1]-c[0][1])/(c[-1][0]-c[0][0])*100:.0f}%', f'{c[-1][2]/1e6:.0f}MB')
    tot = sum((c[-1][1] - c[0][1]) / (c[-1][0] - c[0][0]) for c in cpu.values() if len(c) > 1); print(f'CPU 코어 1개 기준 {tot*100:.0f}% (전체 {tot*100/psutil.cpu_count():.1f}%), 메모리 {sum(c[-1][2] for c in cpu.values())/1e6:.0f}MB')
main()
