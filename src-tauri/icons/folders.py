"""회색 폴더 아이콘을 만든다. python src-tauri/icons/folders.py"""
import pathlib, subprocess, tempfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
here = pathlib.Path(__file__).parent; t = pathlib.Path(tempfile.mkdtemp())
subprocess.run(['node', str(here / 'folders.mjs'), t.as_posix()], check=True)
edge = next(p for p in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe') if pathlib.Path(p).exists())
def draw(f):
    o = f.with_suffix('.png')
    subprocess.run([edge, '--headless', '--disable-gpu', f'--user-data-dir={t / ("p" + f.stem)}', '--hide-scrollbars', '--default-background-color=00000000', '--window-size=1024,1024', f'--screenshot={o}', f.as_uri()], check=True, capture_output=True, timeout=60)
    big = Image.open(o).convert('RGBA'); v = [big.resize((n, n), Image.LANCZOS) for n in (16, 20, 24, 32, 40, 48, 64, 72, 96, 256)]
    v[-1].save(here / 'folder' / f'{f.stem}.ico', sizes=[i.size for i in v], append_images=v[:-1])
with ThreadPoolExecutor(3) as p: list(p.map(draw, t.glob('*.html')))
