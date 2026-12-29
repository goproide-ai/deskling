"""테크뇽 SVG 작도: 원본에서 선 중심과 뿔 윤곽을 측정해 부품별 SVG를 만든다.
좌표는 뷰별 크롭의 2배 확대 기준으로 적고, 출력할 때 원본 px로 바꾼다."""
import cv2, json, sys, numpy as np
from pathlib import Path
from PIL import Image
from scipy.interpolate import CubicSpline
R=Path(__file__).resolve().parents[1]
SRC=np.array(Image.open(R/'reference/technyong-turnaround.webp').convert('RGB'))
VIEW=dict(front=(90,30,540,750),side=(750,30,560,750),back=(1340,30,530,750))
W=12.4
C=dict(gray='#7f828a',belly='#dadee1',red='#c85c5e',blue='#4860aa',cheek='#e6b3a0',ball='#b4b4b4',shine='#dee2e5',white='#ffffff',ink='#000000')
def crop(v):
    x,y,w,h=VIEW[v]; return cv2.resize(SRC[y:y+h,x:x+w],None,fx=2,fy=2,interpolation=cv2.INTER_CUBIC)
IMG={v:crop(v) for v in VIEW}
INK={v:IMG[v].max(2)<62 for v in VIEW}
def parse(s):
    P,cor,fix=[],[],[]
    for t in s.split():
        cor.append('*' in t); fix.append('!' in t)
        P.append([float(a) for a in t.strip('*!').split(',')])
    return np.array(P),cor,fix
def spline(P,cor,closed):
    n=len(P); idx=[i for i in range(n) if cor[i]]
    if closed and not idx:
        Q=np.vstack([P,P[:1]]); segs=[(Q,'periodic')]
    else:
        if closed:
            Q=np.vstack([np.roll(P,-idx[0],0),P[idx[0]]]); c=[(i-idx[0])%n for i in idx]+[n]
        else: Q=P; c=sorted({0,n-1,*idx})
        segs=[(Q[a:b+1],'natural') for a,b in zip(c,c[1:])]
    out=[]
    for Q,bc in segs:
        t=np.r_[0,np.cumsum(np.linalg.norm(np.diff(Q,axis=0),axis=1)**.8)]
        if len(Q)==2: out.append((Q[0],Q[0]*2/3+Q[1]/3,Q[0]/3+Q[1]*2/3,Q[1])); continue
        d=CubicSpline(t,Q,bc_type=bc)(t,1)
        for i in range(len(Q)-1):
            h=(t[i+1]-t[i])/3; out.append((Q[i],Q[i]+d[i]*h,Q[i+1]-d[i+1]*h,Q[i+1]))
    return out
def snap(v,P,cor,fix,closed):
    ink=INK[v]; H,WW=ink.shape
    for _ in range(3):
        N=P.copy()
        for i in range(len(P)):
            if fix[i] or cor[i] or (not closed and i in(0,len(P)-1)): continue
            t=P[(i+1)%len(P)]-P[i-1]; t/=np.linalg.norm(t)+1e-9; nn=np.array([-t[1],t[0]])
            r=np.arange(-30,30.5,.5); q=P[i]+r[:,None]*nn
            xi=np.clip(q[:,0].round().astype(int),0,WW-1); yi=np.clip(q[:,1].round().astype(int),0,H-1)
            b=ink[yi,xi]; e=np.diff(np.r_[0,b.astype(int),0]); runs=[(r[a],r[z-1]) for a,z in zip(np.where(e==1)[0],np.where(e==-1)[0])]
            runs=[(a,z) for a,z in runs if 18<=z-a<=31 and abs(a+z)/2<14]
            if runs: a,z=min(runs,key=lambda k:abs(sum(k))); N[i]=P[i]+nn*(a+z)/2
        P=N
    return P
def d_of(B,closed=False):
    f=lambda p:f'{p[0]/2:.2f},{p[1]/2:.2f}'
    return 'M'+f(B[0][0])+''.join(f'C{f(b)} {f(c)} {f(e)}' for _,b,c,e in B)+('Z' if closed else '')
def path(v,s,closed=False,snapit=True):
    P,cor,fix=parse(s)
    if snapit: P=snap(v,P,cor,fix,closed)
    return d_of(spline(P,cor,closed),closed)
def fill(d,c,**k): return f'<path d="{d}" fill="{C[c]}"/>'
def line(d,id=None,w=W): return f'<path d="{d}" class="ln"/>'
def both(d,c): return f'<path d="{d}" class="ln" style="fill:{C[c]}"/>'
def g(id,*x,pivot=None):
    p=f' data-pivot="{pivot[0]/2:g},{pivot[1]/2:g}"' if pivot else ''
    return f'<g id="{id}"{p}>'+''.join(x)+'</g>'
def ell(cx,cy,rx,ry,c,rot=0,extra=''):
    t=f' transform="rotate({rot} {cx/2:g} {cy/2:g})"' if rot else ''
    return f'<ellipse cx="{cx/2:g}" cy="{cy/2:g}" rx="{rx/2:g}" ry="{ry/2:g}" fill="{C[c]}"{t}{extra}/>'
# --- 뿔: 색칠 영역 윤곽을 선 두께 절반만큼 바깥으로 밀어 선 중심을 얻는다
def horn_mask(v,color,box):
    a=IMG[v].astype(int); m=(a[...,0]-a[...,2]>45) if color=='red' else (a[...,2]-a[...,0]>45)
    k=np.zeros(m.shape,np.uint8); x0,y0,x1,y1=box; k[y0:y1,x0:x1]=m[y0:y1,x0:x1]; return k
def fit(p,knot):
    # 곡률이 끊기지 않는 3차 스플라인을 최소제곱으로 맞춘다. 꺾임은 지정한 모서리에만 남는다
    from scipy.interpolate import make_lsq_spline
    L=np.r_[0,np.cumsum(np.linalg.norm(np.diff(p,axis=0),axis=1))]; k=max(2,round(L[-1]/knot))
    kn=np.linspace(0,L[-1],k+1); w=np.ones(len(p)); w[[0,-1]]=200
    f=make_lsq_spline(L,p,np.r_[[0]*3,kn,[L[-1]]*3],k=3,w=w); d=f.derivative()
    return [(f(a),f(a)+d(a)*(b-a)/3,f(b)-d(b)*(b-a)/3,f(b)) for a,b in zip(kn,kn[1:])]
KNOT=36
def horn_path(v,color,box,ncorner,step=26):
    k=horn_mask(v,color,box); k=cv2.resize(k*255,None,fx=2,fy=2,interpolation=cv2.INTER_LINEAR)>127
    dist=cv2.distanceTransform((~k).astype(np.uint8),cv2.DIST_L2,5); m=(dist<=W*2+1.0).astype(np.uint8)
    c=max(cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)[0],key=len)[:,0].astype(float)/2
    n=len(c); s=9
    ang=[]
    for i in range(n):
        a=c[i]-c[i-s]; b=c[(i+s)%n]-c[i]; ang.append(a[0]*b[1]-a[1]*b[0])
    ang=np.array(ang); orient=np.sign(ang.sum()); conc=-ang*orient; cs=[]
    for _ in range(ncorner):
        i=int(conc.argmax()); cs.append(i)
        for j in range(-20,21): conc[(i+j)%n]=-1e9
    cs.sort(); out=[]
    for a,b in zip(cs,cs[1:]+[cs[0]+n]):
        seg=c[np.arange(a,b+1)%n]
        out+=fit(seg,KNOT)
    return out
BOX=dict(red=(190,40,380,360),blue=(690,40,930,360))
HP={c:horn_path('front',c,BOX[c],n) for c,n in(('red',1),('blue',2))}
HD={c:d_of(HP[c],True) for c in HP}
print({c:len(HP[c]) for c in HP},'개 베지어')
def horn(c,xf=''):
    return f'<path d="{HD[c]}" class="ln horn-{c}" style="fill:{C[c]}"{xf}/>'
CFG=json.loads((R/'tools/horn_fit.json').read_text()) if (R/'tools/horn_fit.json').exists() else {}
def back_horn(c):
    dx,dy=CFG.get(c,(1062,0)); return horn(c,f' transform="translate({dx/2:.3f} {dy/2:.3f}) scale(-1 1)"')
# --- 공용 정면/후면 형태
def shift(s,dx,dy=0):
    o=[]
    for t in s.split():
        m=''.join(ch for ch in t if ch in '*!'); x,y=t.strip('*!').split(','); o.append(f'{float(x)+dx:g},{float(y)+dy:g}{m}')
    return ' '.join(o)
HEAD='537,211 455,217 378,237 305,272! 245,318 205,370 180,430 167,500 158,562 135,620 105,690 95,755 108,830 150,900 220,955 310,990 420,1006 540,1010 660,1006 764,990! 854,953 925,895 965,820 975,745 962,680 935,620 913,565 903,500 890,430 862,365 820,315 765,272! 695,238 620,217'
EARL='230,374! 190,384! 130,395! 84,399! 64,406! 57,425! 63,470 95,518 150,543 200,547!'
EARR='840,374! 880,384! 940,395! 987,399! 1007,406! 1014,425! 1008,470 975,518 925,543 870,547!'
ARML='355,965! 316,998! 266,1046! 230,1110 212,1170 222,1218 255,1243 300,1249 330,1246!'
ARMR='716,965! 755,998! 805,1046! 840,1110 859,1170 848,1218 815,1243 770,1249 742,1246!'
SIDL='340,1081 323,1130 317,1190 324,1240! 341,1277! 362,1299'
SIDR='731,1081 748,1130 754,1190 747,1240! 730,1277! 709,1299'
def torso(v,dx):
    dr=dx+(1 if v=='back' else 0); a=path(v,shift(SIDL,dx)); b=path(v,shift(SIDR,dr))
    x=lambda k:(k+dx)/2
    f=f'M{x(330)},495 L{x(340)},540.5 '+a[a.index('C'):]+f' L{x(388)},646 L{x(388)},668 L{x(682)},668 L{x(682)},646 L{x(709)},649.5 '
    P=snap(v,*parse(shift(SIDR,dr)),False)[::-1]; bb=d_of(spline(P,[False]*len(P),False))
    f+=bb[bb.index('C'):]+f' L{x(742)},495 Z'
    return f'<path d="{f}" fill="{C["gray"]}"/>',line(a)+line(b)
def arm(v,s,id,pv):
    d=path(v,s); return g(id,fill(d+'Z','gray'),line(d),pivot=pv)
def legart(d,s,id,pv):
    # 다리 면을 몸통 아래로 겹쳐 회전할 때도 틈이 생기지 않게 한다
    P=parse(s)[0]; hx,cx=P[0][0]/2,P[-1][0]/2; k=4 if hx<cx else -4
    return g(id,fill(d+f' L{cx},628 L{hx+k},640 Z','gray'),line(d),pivot=pv)
def front():
    v='front'; tf,tl=torso(v,0)
    LL='362,1299* 365,1355* 352,1385 358,1420 395,1440 450,1444 505,1435 537,1416* 537,1335'
    LR='709,1299* 706,1355* 721,1385 714,1420 677,1440 622,1444 567,1435 537,1416* 537,1335'
    leg=lambda s,id,pv:legart(path(v,s),s,id,pv)
    belly=path(v,'418,985 398,1070 390,1140 405,1205 450,1246 533,1261 615,1246 662,1205 677,1140 668,1070 650,985',snapit=False)
    eye=lambda x,id:g(id,ell(x,737,43.5,43.5,'ink'),ell(x-10.5,722.5,17.5,18,'white'),ell(x+14,755,11.5,12,'white'))
    return [arm(v,ARML,'arm-right',(330,1070)),arm(v,ARMR,'arm-left',(742,1070)),
      leg(LL,'leg-right',(450,1310)),leg(LR,'leg-left',(622,1310)),
      g('torso',tf,fill(belly+'Z','belly'),tl,line(path(v,'467,1331 537,1337 604,1331',snapit=False)),pivot=(537,1300)),
      g('head',
        g('ear-right',(lambda d:fill(d+'Z','gray')+line(d))(path(v,EARL)),pivot=(185,460)),
        g('ear-left',(lambda d:fill(d+'Z','gray')+line(d))(path(v,EARR)),pivot=(887,460)),
        g('skull',both(path(v,HEAD,True),'gray')),
        g('brow-right',ell(404.5,593.5,44.5,32.5,'white',5)),g('brow-left',ell(665.5,593.5,44.5,32.5,'white',-5)),
        g('cheek-right',ell(270,828,88.5,80.5,'cheek'),line(path(v,'152,787 180,812 210,826 224,815 230,799 248,793 288,818',snapit=False))),
        g('cheek-left',ell(799,828,87.5,80.5,'cheek'),line(path(v,'917,788 890,812 860,826 846,815 840,799 822,793 783,818',snapit=False))),
        eye(385.5,'eye-right'),eye(684.5,'eye-left'),
        g('mouth',line(path(v,'412,847 410,872 434,888 480,885 537,877 592,885 638,888 659,872 657,847'))),
        g('horn-red',horn('red'),pivot=(305,330)),g('horn-blue',horn('blue'),pivot=(760,330)),pivot=(537,1000))]
SHEAD='425,213 510,220 600,250 690,310 760,390 810,480 837,580 845,680 835,780 800,870 735,945 640,996! 520,1007 400,1011 270,1010 180,985 106,946! 67,898! 53,858! 54,810 62,740 75,650 75,560 82,470 110,390 165,318 205,282 240,261! 325,226!'
def side(right=False):
    v='side'
    bf='300,985! 283,1018 258,1080 250,1160 264,1240! 285,1275! 308,1296! 338,1307!'
    tt='619,985! 624,1018! 635,1080! 643,1120! 654,1160! 690,1235 735,1283 800,1318 890,1333 930,1330!'
    tb='583,1360! 610,1390 650,1410 700,1427 780,1434 860,1420 910,1395 940,1365'
    T=snap(v,*parse(tt),False); B=snap(v,*parse(tb),False)[::-1]; F=snap(v,*parse(bf),False)
    st=d_of(spline(T,[0]*len(T),False)); sb=d_of(spline(B,[0]*len(B),False))
    tailfill=st+' L'+sb[1:]+' L300,520 Z'
    sf=d_of(spline(F,[0]*len(F),False))
    leg=path(v,'338,1307* 343,1355* 333,1395 355,1428 420,1443 490,1444 545,1435 572,1405 583,1360 583,1317')
    sp=['620,1000 665,1022 687,1045 672,1072 640,1105','645,1103 690,1113 704,1137 692,1163 668,1192','672,1190 725,1197 738,1215 736,1245 726,1276']
    ball=path(v,'945,1215 978,1224* 1012,1204 1045,1235 1069,1290 1055,1345 1010,1379 960,1375 910,1345 884,1290 900,1240',True)
    belly=path(v,'332,985* 329,1100 325,1170 313,1220 287,1250* 262,1205 250,1150 262,1080 290,985*',True,False)
    armd=path(v,'384,1081 378,1160 395,1220 455,1247 515,1220 534,1150 528,1060')
    if right: hornart=both(red_side(),'red')
    else: hornart=both(path(v,HS_BLUE,True),'blue')+''.join(both(path(v,s,snapit=False),'blue') for s in HS_BLUE_LINES)
    n='horn-red' if right else 'horn-blue'
    side_='right' if right else 'left'
    return [g('tail',g('spikes',*[both(path(v,s),'belly') for s in sp]),
        g('tail-body',fill(tailfill,'gray'),line(sb),line(st)),
        g('tail-tip',f'<clipPath id="ballclip"><path d="{ball}"/></clipPath>',fill(ball,'ball'),ell(952,1322,45,45,'shine',0,' clip-path="url(#ballclip)"'),line(ball),pivot=(915,1350)),pivot=(620,1300)),
      g('torso',fill(sf+' L300,655 L311,500 Z','gray'),fill(belly,'belly'),line(sf),pivot=(460,1300)),
      g('leg-'+side_,fill(leg+' L291,640 L170,640 Z','gray'),line(leg),pivot=(460,1310)),
      g('arm-'+side_,fill(armd+'Z','gray'),line(armd),pivot=(456,1080)),
      g('head',g('skull',both(path(v,SHEAD,True),'gray')),
        g('ear-'+side_,both(path(v,'435,383 395,410 368,460 366,510 395,538 435,545 478,536 505,508 502,460 475,410',True),'gray'),pivot=(435,535)),
        g('brow-'+side_,ell(160.5,594,31.5,33,'white')),
        g('cheek-'+side_,ell(265,829,70.5,80.5,'cheek'),line(path(v,'248,819 268,799 291,797 302,813 314,826 333,815 352,788',snapit=False))),
        g('eye-'+side_,ell(175.5,737,32.5,43.5,'ink'),ell(167.5,723.5,14,17.5,'white'),ell(184.5,756,10,11.5,'white')),
        g('mouth',line(path(v,'76,878! 100,883 130,888 151,872 148,847'))),
        g(n,hornart,pivot=(302,335)),pivot=(460,1000))]
HS_BLUE='325,63 290,78 268,115 260,170 257,230 258,290 268,328 302,341 340,330 358,300 372,240! 381,170! 379,118 360,78'
HS_BLUE_LINES=['325,156 352,160 378,180 386,212 374,243 344,260 304,253']
def red_side():
    # 확정 시안 C: 정면 빨간 뿔을 뒤집고 폭만 82%로 줄인다. 홈은 뒤쪽을 향한다
    q=np.array([[p for p in s] for s in HP['red']])*[-.82,1]; x=q[...,0]
    q[...,0]+=320-(x.min()+x.max())/2; q[...,1]+=341-q[...,1].max()
    return d_of([tuple(s) for s in q],True)
def back():
    v='back'; dx=-12; tf,tl=torso(v,dx)
    leg=lambda s,id,pv:legart(path(v,s),s,id,pv)
    egg=path(v,'525,1194 480,1222 448,1275 441,1310 460,1350 495,1370 525,1373 557,1370 592,1350 610,1310 602,1275 570,1222',True)
    U=path(v,'408,1288 412,1345 445,1400 500,1430 525,1433 552,1430 605,1400 638,1345 642,1288')
    cl=' clip-path="url(#eggclip)"'
    hd=HEAD.replace('!','')
    return [arm(v,shift(ARML,dx),'arm-left',(318,1070)),arm(v,shift(ARMR,dx),'arm-right',(730,1070)),
      leg('350,1299* 353,1355* 340,1390 350,1425 390,1443 440,1446 490,1437 525,1428','leg-left',(440,1310)),
      leg('697,1299* 698,1355* 711,1390 702,1425 662,1443 612,1446 562,1437 525,1428','leg-right',(610,1310)),
      g('torso',tf,tl,pivot=(525,1300)),
      g('spikes',*[f'<path d="{path(v,s,True,False)}" class="ln" style="fill:{C["belly"]}"/>' for s in('525,1000 503,1022 500,1055 506,1086 525,1105* 544,1086 550,1055 547,1022','525,1103* 506,1122 501,1150 505,1182 525,1204 545,1182 549,1150 544,1122')]),
      g('tail',fill(U+'Z','gray'),line(U),f'<clipPath id="eggclip"><path d="{egg}"/></clipPath>',g('tail-tip',fill(egg,'ball'),ell(441,1328,36,49,'shine',0,cl),ell(610,1328,36,49,'shine',0,cl),line(egg)),pivot=(525,1300)),
      g('head',g('horn-blue',back_horn('blue')),g('horn-red',back_horn('red')),
        g('ear-left',(lambda d:fill(d+'Z','gray')+line(d))(path(v,shift(EARL,dx)))),
        g('ear-right',(lambda d:fill(d+'Z','gray')+line(d))(path(v,shift(EARR,dx)))),
        g('skull',both(path(v,shift(hd,dx,-2),True),'gray')),pivot=(525,1000))]
CSS=f'<style>.ln{{fill:none;stroke:{C["ink"]};stroke-width:{W};stroke-linecap:round;stroke-linejoin:round}}</style>'
def wrap(body,w,h,extra=''): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}"{extra}>{CSS}{body}</svg>'
V=dict(front=''.join(front()),side=''.join(side()),back=''.join(back()))
import re
for n,b in V.items(): (R/f'svg/{n if n!="side" else "side-left"}.svg').write_text(wrap(b,*VIEW[n][2:]),encoding='utf8')
rb=f'<g transform="translate({VIEW["side"][2]} 0) scale(-1 1)">'+''.join(side(True))+'</g>'
(R/'svg/side-right.svg').write_text(wrap(rb,*VIEW['side'][2:]),encoding='utf8')
sheet=''.join(f'<g transform="translate({VIEW[n][0]} {VIEW[n][1]})">{b}</g>' for n,b in V.items())
(R/'review/sheet.svg').write_text(wrap('<rect width="1969" height="799" fill="#fff"/>'+sheet,1969,799),encoding='utf8')

# 모션 엔진이 읽는 부품 묶음. 측면은 모두 왼쪽을 보는 좌표이고 오른쪽은 엔진에서 뒤집는다
def rig(b,n): return re.sub(r' id="(?!ballclip|eggclip)([\w-]+)"',r' data-part="\1"',b).replace('ballclip','ball-'+n).replace('eggclip','egg-'+n)
art=dict(front=rig(V['front'],'f'),back=rig(V['back'],'b'),left=rig(V['side'],'l'),right=rig(''.join(side(True)),'r'))
o=R.parent/'src/character/art.js'; o.parent.mkdir(parents=True,exist_ok=True)
o.write_text('// character/tools/build.py가 만든 파일. 직접 고치지 않는다\nexport const ART = '+json.dumps(art,ensure_ascii=False,indent=1)+';\n',encoding='utf8')
