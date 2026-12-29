import glob, sys
from PIL import Image, ImageDraw
d, n = sys.argv[1], int(sys.argv[2]); fs = sorted(glob.glob(d + '/*.png')); k = float(sys.argv[3]) if len(sys.argv) > 3 else .5
im = [Image.open(f).convert('RGB') for f in fs]; im = [i.resize((int(i.width * k), int(i.height * k))) for i in im]; w, h = max(i.width for i in im), max(i.height for i in im)
s = Image.new('RGB', (w * n, h * -(-len(im) // n)), 'white'); g = ImageDraw.Draw(s)
for j, i in enumerate(im): s.paste(i, (j % n * w, j // n * h)); g.text((j % n * w + 6, j // n * h + 6), fs[j].replace('\\', '/').split('/')[-1][:-4].encode('ascii', 'ignore').decode() or str(j), fill='red')
s.save(d + '.png'); print([f.replace('\\', '/').split('/')[-1] for f in fs])
