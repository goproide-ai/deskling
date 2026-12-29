"""뿔 모양 앱 아이콘을 만든다. theme/icons.js의 뿔 선을 그대로 쓴다. python src-tauri/icons/build.py"""
import pathlib, re, subprocess, tempfile
from PIL import Image
here = pathlib.Path(__file__).parent; src = (here / '../../theme/icons.js').read_text('utf8')
red, blue = (re.search(k + r": '([^']+)'", src)[1] for k in ('red', 'blue'))
def svg(line): # 두 뿔을 256 칸 가운데로 모은다. 작은 크기에서는 선을 가늘게 해 색을 살린다
    p = lambda d, c, x: f'<path d="{d}" fill="{c}" transform="translate({x} 0)"/>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><g transform="translate(128 128) scale(1.08) translate(-107 -100)" stroke="#33353b" stroke-width="{line}" stroke-linejoin="round" paint-order="stroke">{p(red, "#c85c5e", -101)}{p(blue, "#4860aa", -243)}</g></svg>'
edge = next(p for p in (r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe') if pathlib.Path(p).exists())
def draw(line):
    t = pathlib.Path(tempfile.mkdtemp()); (t / 'i.html').write_text(f'<style>body{{margin:0}}svg{{display:block;width:1024px;height:1024px}}</style>{svg(line)}', 'utf8')
    subprocess.run([edge, '--headless', '--disable-gpu', f'--user-data-dir={t / "p"}', '--hide-scrollbars', '--default-background-color=00000000', '--window-size=1024,1024', f'--screenshot={t / "o.png"}', (t / 'i.html').as_uri()], check=True, capture_output=True, timeout=60)
    return Image.open(t / 'o.png').convert('RGBA')
(here / 'icon.svg').write_text(svg(18), 'utf8'); big, small = draw(18), draw(14)
big.resize((512, 512), Image.LANCZOS).save(here / 'icon.png')
v = [(small if n < 40 else big).resize((n, n), Image.LANCZOS) for n in (16, 20, 24, 32, 40, 48, 64, 128, 256)]
v[-1].save(here / 'icon.ico', sizes=[i.size for i in v], append_images=v[:-1])
