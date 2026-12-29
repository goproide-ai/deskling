"""연습용 폴더를 새로 만든다. 실제 바탕화면과 상관없는 가짜 파일만 들어 있다. python app/practice.py [만들 곳]"""
import os, pathlib, shutil, sys, time
root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'practice').resolve(); mark = root / '연습용.txt'
if root.exists():
    if not mark.exists(): sys.exit(f'{root}: 이 스크립트가 만든 폴더가 아니어서 지우지 않습니다')
    shutil.rmtree(root)
desk = root / 'desk'; desk.mkdir(parents=True); mark.write_text('app/practice.py가 만든 폴더. 지워도 됩니다.\n', 'utf8')
for f in ('Image', 'Document', '졸업전시', '강의'): (desk / f).mkdir()
def scene(i, w, h, shift=0):
    from PIL import Image, ImageDraw
    sky, hill, sun = [('#f3c9a5', '#5d6b7a', '#fff1d6'), ('#a9cfe3', '#4f7a5e', '#ffffff'), ('#d8d2e6', '#6a5f86', '#fbe3b8'), ('#bfe0d2', '#39666b', '#fff6d8')][i % 4]
    m = Image.new('RGB', (w, h), sky); d = ImageDraw.Draw(m); r = min(w, h) // 8; x = w * (3 + i % 5) // 10 + shift
    d.ellipse((x - r, h // 3 - r, x + r, h // 3 + r), fill=sun); d.polygon([(0, h), (0, h * 7 // 10), (w * 4 // 10, h * 45 // 100), (w, h * 8 // 10), (w, h)], fill=hill); return m
def fill(p, i):
    """사진과 영상은 미리보기가 나오도록 견본 그림을 넣는다. 그림 도구가 없으면 글자만 넣는다"""
    try:
        if p.suffix == '.mp4':
            import cv2, numpy as np
            t = root / 'film.mp4'; v = cv2.VideoWriter(os.path.relpath(t), cv2.VideoWriter_fourcc(*'mp4v'), 24, (640, 360))
            for k in range(48): v.write(np.array(scene(i, 640, 360, k * 3))[:, :, ::-1])
            v.release(); shutil.move(t, p)
        else: scene(i, *((600, 840) if '포스터' in p.name else (900, 600))).save(p)
    except ImportError: print('견본 그림 없이 만듦', p.name)
def put(n, days=30): p = desk / n; p.write_text(n, 'utf8'); p.suffix in ('.jpg', '.png', '.mp4') and fill(p, sum(map(ord, p.stem)));  t = time.time() - days * 86400; os.utime(p, (t, t))
for n in ('여행 사진 01.jpg', '여행 사진 02.jpg', '포스터_최종.png', '회의록.docx', '예산표.xlsx', '강의계획서.pdf', '아주아주 긴 이름을 가진 파일이라서 창 너비를 넘어가는 문서_최종_진짜최종_수정본_v12.pptx', '졸업전시_배치도.pdf', '메모.txt', '알 수 없음.xyz'): put(n)
for i in range(5): put(f'촬영본_{i + 1}.mp4', 40 + i)
put('어제 만든 그림.png', 1); (desk / 'Document' / '메모.txt').write_text('원래 있던 메모', 'utf8'); put('앱.lnk')
print(desk)
