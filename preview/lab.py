"""장면을 일정 간격으로 찍어 한 장에 모은다: lab.py 출력폴더 이름=JS ..."""
import sys, subprocess, pathlib
T=pathlib.Path(sys.argv[1]); html=pathlib.Path('preview/dist/motion-preview.html').read_text(encoding='utf8')
CH=r'C:\Program Files\Google\Chrome\Application\chrome.exe'; ps=[]
for a in sys.argv[2:]:
    n,js=a.split('=',1)
    f=T/f'lab_{n}.html'; f.write_text(html.replace('</body>','''<script>
const {t,FILES,DO}=lab;const cells=[];const C=(o)=>{const NS='http://www.w3.org/2000/svg';const s=document.createElementNS(NS,'svg');const w=o?.w??300,h=o?.h??270;const cx=o?.x??t.x,cy=o?.y??t.y;s.setAttribute('viewBox',`${cx-w/2} ${cy-h+40} ${w} ${h}`);s.setAttribute('width',o?.pw??300);s.setAttribute('height',(o?.pw??300)*h/w);s.style.border='1px solid #ddd';s.append(t.node.cloneNode(true));const x=document.createElementNS(NS,'text');x.textContent=t.t.toFixed(2)+' '+t.view;x.setAttribute('x',cx-w/2+6);x.setAttribute('y',cy-h+56);x.setAttribute('font-size',12);s.append(x);cells.push(s)};
const run=(sec,every,o)=>{let k=0;for(let i=0;i<sec*60;i++){t.update(1/60);if(every&&(k+=1/60)>=every){k=0;C(o)}}};
'''+js+''';document.body.innerHTML='';document.body.style='display:block;overflow:visible;background:#fff';cells.forEach(c=>document.body.append(c));</script></body>'''),encoding='utf8')
    ps.append(subprocess.Popen([CH,'--headless=new',f'--user-data-dir={T}/cp_{n}','--disable-gpu','--hide-scrollbars','--window-size=1530,1700',f'--screenshot={T}/lab_{n}.png','--enable-logging=stderr','--virtual-time-budget=2500',f.as_uri()+'#lab'],stderr=subprocess.PIPE,text=True,encoding='utf8',errors='replace'))
for p in ps:
    e=p.communicate(timeout=60)[1]; print('\n'.join(l for l in e.splitlines() if 'CONSOLE' in l)[:1500])
