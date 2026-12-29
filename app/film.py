"""판과 정리하뇽 장면을 겹쳐 한 장으로 모은다. python app/film.py 장면폴더 줄당개수"""
import glob, json, sys
from PIL import Image
d, n = sys.argv[1], int(sys.argv[2]); out = []
for j in sorted(glob.glob(d + '/*.json')):
    b, s = json.load(open(j)); k = j[:-5]; B, T = Image.open(k + 'b.png').convert('RGBA'), Image.open(k + 's.png').convert('RGBA')
    c = Image.new('RGBA', (B.width + 400, B.height + 400), (150, 156, 152, 255)); c.alpha_composite(B, (200, 300)); x, y = 200 + s[0] - b[0], 300 + s[1] - b[1]
    t = Image.new('RGBA', c.size); t.paste(T, (x, y)); c.alpha_composite(t); out.append(c.convert('RGB').resize((c.width * 45 // 100, c.height * 45 // 100)))
w, h = out[0].size; g = Image.new('RGB', (w * n, h * -(-len(out) // n)))
for i, o in enumerate(out): g.paste(o, (i % n * w, i // n * h))
g.save(d + '.png'); print(len(out), g.size)
