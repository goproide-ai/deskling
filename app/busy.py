"""시험용 파일을 열어 둔 채 옮기게 하고, 닫은 뒤 스스로 옮기는지 본다. python app/busy.py 장면폴더"""
import ctypes, ctypes.wintypes as W, os, pathlib, subprocess, sys, tempfile, time
from PIL import ImageGrab
u = ctypes.windll.user32; ctypes.windll.shcore.SetProcessDpiAwareness(2); u.FindWindowW.restype = ctypes.c_void_p; u.FindWindowW.argtypes = [W.LPCWSTR] * 2; u.GetWindowRect.argtypes = [ctypes.c_void_p] * 2
b = ctypes.create_unicode_buffer(300); ctypes.windll.shell32.SHGetFolderPathW(None, 0x10, None, 0, b); desk = pathlib.Path(b.value)
file, folder = desk / '테크뇽 시험 파일.txt', desk / '테크뇽 시험 폴더'
out = pathlib.Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True); [f.unlink() for f in out.glob('*.png')]
log = pathlib.Path(tempfile.mkdtemp()) / 'log.txt'; p = subprocess.Popen([str(pathlib.Path('src-tauri/target/release/Deskling.exe').resolve())], env={**os.environ, 'TECHNYONG_LOG': str(log), 'TECHNYONG_DO': 'demo,wait:60'})
t0 = time.time(); held = None; closed = None; r = W.RECT(); done = None; k = 0; text = ''
while time.time() - t0 < 50 and not (done and time.time() - done > 1.5):
    text = log.read_text('utf8') if log.exists() else ''
    if not held and not closed and file.exists():
        try: held = open(file, 'r+b'); print('파일 열어 둠')
        except OSError: pass
    if held and '닫히기를 기다림' in text:
        stay = stay if 'stay' in dir() else time.time()
        if time.time() - stay > 9: held.close(); held = None; closed = time.time(); print('파일 닫음. 그동안 바탕화면에 그대로 있음:', file.exists())
    if '폴더에 넣음' in text: done = done or time.time()
    if '복제' in text and '닫히기를 기다림' not in text and k < 24:
        h = u.FindWindowW(None, '정리하뇽'); u.GetWindowRect(h, ctypes.byref(r)); ImageGrab.grab((r.left - 60, r.top, r.right + 60, r.bottom), all_screens=True).save(out / f'{k:02d}.png'); k += 1; time.sleep(0.16)
    time.sleep(0.02)
if held: held.close()
time.sleep(0.5); p.kill(); print(log.read_text('utf8')); print('바탕화면에 있음', file.exists(), '폴더 안에 있음', (folder / file.name).exists())
