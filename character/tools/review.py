import sys, re, cv2, numpy as np
from compare import shot,R
from PIL import Image
T=sys.argv[1]; M=open(T+'/metrics.txt',encoding='utf8').read()
shot(R/'review/sheet.svg',T+'/m6.png',1969,799,6)
m=Image.open(T+'/m6.png').convert('RGB'); o=Image.open(R/'reference/technyong-turnaround.webp').convert('RGB')
B=[('front_red','정면 빨간 뿔',(180,45,290,213)),('front_blue','정면 파란 뿔',(434,45,554,213)),('side_blue','왼쪽 측면 파란 뿔',(850,45,970,213)),('back_blue','후면 파란 뿔',(1404,45,1524,213)),('back_red','후면 빨간 뿔',(1670,45,1790,213))]
cells={k:[] for k in 'oxv'}
for k,_,b in B:
    cx=(b[0]+b[2])//2; b=(cx-60,45,cx+60,213)
    a=o.crop(b).resize((720,1008),3); c=m.crop(tuple(6*q for q in b)); a.save(f'{T}/o_{k}.png'); c.save(f'{T}/x_{k}.png')
    ink=(np.array(c).max(2)<62).astype(np.uint8); v=np.array(a).copy()
    cv2.drawContours(v,cv2.findContours(ink,cv2.RETR_LIST,cv2.CHAIN_APPROX_NONE)[0],-1,(209,254,23),5); Image.fromarray(v).save(f'{T}/v_{k}.png')
CSS='''<meta charset="utf8"><style>@import url("https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable.min.css");
*{box-sizing:border-box;margin:0}body{font-family:"Pretendard Variable",sans-serif;background:#fff;color:#111113;padding:40px;width:1400px;letter-spacing:-.01em}
h1{font-size:34px;font-weight:700;letter-spacing:-.03em;margin-bottom:8px}p{color:#6b6b70;font-size:16px;line-height:1.7;margin-bottom:24px}
.g{display:grid;gap:16px;align-items:center}.h{font-weight:500;font-size:15px}.g img{width:100%;display:block;border:1px solid #e6e6e8;border-radius:8px}.n{font-size:14px;color:#6b6b70;font-weight:500}</style>'''
def num(k): 
    g=re.search(k+r': .*?평균오차 ([\d.]+)px 최대 ([\d.]+)px',M); return f'평균 {g[1]}px · 최대 {g[2]}px'
h=CSS+'<h1>뿔 5개 모두 원본과 평균 0.5px 이내로 맞습니다</h1><p>원본 1969×799px 기준. 라임색 선은 작도한 SVG의 윤곽선입니다.</p><div class="g" style="grid-template-columns:90px repeat(5,1fr)"><i></i>'+''.join(f'<div class="h">{t}</div>' for _,t,_ in B)
for key,l in (('o','원본'),('x','작도'),('v','겹침')): h+=f'<div class="h">{l}</div>'+''.join(f'<img src="{key}_{k}.png">' for k,_,_ in B)
h+='<div class="h">오차</div>'+''.join(f'<div class="n">{num(k)}</div>' for k,_,_ in B)+'</div>'
open(T+'/r1.html','w',encoding='utf8').write(h)
sv=lambda n:(R/f'svg/{n}.svg').as_uri()
h=CSS+'<h1>오른쪽 측면의 빨간 뿔은 원본에 없어 새로 그렸습니다</h1><p>정면 빨간 뿔의 홈 높이와 왼쪽 측면 뿔의 폭을 기준으로 추정했습니다. 나머지 세 방향은 원본을 따라 그렸습니다.</p><div class="g" style="grid-template-columns:repeat(4,1fr)">'
h+=''.join(f'<div class="h">{t}</div>' for t in('정면','왼쪽 측면','후면','오른쪽 측면 (추정)'))+''.join(f'<img src="{sv(n)}" style="border:0;height:430px;object-fit:contain">' for n in('front','side-left','back','side-right'))+'</div>'
Z=(R/'svg/side-right.svg').read_text(encoding='utf8').replace('viewBox="0 0 560 750" width="560" height="750"','viewBox="335 10 130 182" width="720" height="1008"')
open(T+'/zr.svg','w',encoding='utf8').write(Z)
Z2=(R/'svg/side-left.svg').read_text(encoding='utf8').replace('viewBox="0 0 560 750" width="560" height="750"','viewBox="95 10 130 182" width="720" height="1008"'); open(T+'/zl.svg','w',encoding='utf8').write(Z2)
h+='<div class="g" style="grid-template-columns:repeat(4,1fr);margin-top:24px"><div class="h">참고: 정면 빨간 뿔</div><div class="h">참고: 왼쪽 측면 파란 뿔</div><div class="h">새로 그린 빨간 뿔</div><i></i><img src="x_front_red.png"><img src="zl.svg"><img src="zr.svg"></div>'
open(T+'/r2.html','w',encoding='utf8').write(h)
shot(T+'/r1.html',R/'review/1-horn-comparison.png',1400,1240,1.5); shot(T+'/r2.html',R/'review/2-four-views.png',1400,1160,1.5)
