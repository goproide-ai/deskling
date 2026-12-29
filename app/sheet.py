"""녹화에서 지정 시각의 장면을 모은다. python app/sheet.py 폴더 x,y,w,h 열수 배율 시각(ms)…"""
import sys, pathlib, cv2, numpy as np
d = pathlib.Path(sys.argv[1]); x, y, w, h = map(int, sys.argv[2].split(',')); n = int(sys.argv[3]); k = float(sys.argv[4])
fs = sorted(d.glob('*.jpg')); ts = np.array([int(f.stem) for f in fs]); out = []
for t in map(int, sys.argv[5:]):
    i = max(0, np.searchsorted(ts, t, 'right') - 1); m = cv2.imdecode(np.fromfile(fs[i], np.uint8), 1)[y:y+h, x:x+w]
    m = cv2.resize(m, None, fx=k, fy=k, interpolation=cv2.INTER_AREA); cv2.putText(m, str(ts[i]), (6, 20), 0, .55, (0, 0, 255), 2); cv2.rectangle(m, (0, 0), (m.shape[1]-1, m.shape[0]-1), (200,)*3, 1); out.append(m)
while len(out) % n: out.append(np.full_like(out[0], 255))
cv2.imencode('.png', np.vstack([np.hstack(out[i:i+n]) for i in range(0, len(out), n)]))[1].tofile(str(d / 'sheet.png'))
