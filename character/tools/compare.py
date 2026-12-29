import cv2, subprocess, numpy as np, sys
from pathlib import Path
from PIL import Image
R=Path(__file__).resolve().parents[1]; CH=r'C:\Program Files\Google\Chrome\Application\chrome.exe'
def shot(src,out,w,h,s=2):
    subprocess.run([CH,'--headless=new','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',f'--force-device-scale-factor={s}',f'--window-size={w},{h}',f'--screenshot={out}',Path(src).as_uri()],check=True,capture_output=True)
if __name__=='__main__':
    T=Path(sys.argv[1]); shot(R/'review/sheet.svg',T/'mine.png',1969,799)
    a=np.array(Image.open(T/'mine.png').convert('RGB')).astype(int)
    o=Image.open(R/'reference/technyong-turnaround.webp').convert('RGB'); o=np.array(o.resize((3938,1598),3)).astype(int)
    ia,io=a.max(2)<62,o.max(2)<62
    vis=np.full(a.shape,255,np.uint8); vis[ia&io]=(190,190,190); vis[ia&~io]=(230,0,0); vis[io&~ia]=(0,60,255)
    for n,(x,w) in dict(front=(90,540),side=(750,560),back=(1340,530)).items():
        s=np.s_[60:1560,x*2:(x+w)*2]; A,B=ia[s],io[s]
        same=(np.abs(a[s]-o[s]).max(2)<40).mean()
        print(f'{n}: 선 IoU {(A&B).sum()/(A|B).sum():.3f}  색 일치 {same:.4f}')
        Image.fromarray(vis[s]).save(T/f'diff_{n}.png')
    HB=dict(front_red=(180,45,290,215),front_blue=(430,45,560,215),side_blue=(860,45,960,215),back_blue=(1400,45,1530,195),back_red=(1675,45,1780,195))
    col=lambda z,c:(z[...,0]-z[...,2]>45) if c=='red' else (z[...,2]-z[...,0]>45)
    for n,(x0,y0,x1,y1) in HB.items():
        s=np.s_[y0*2:y1*2,x0*2:x1*2]; A,B=[col(z[s],n.split('_')[1]) for z in(a,o)]
        cs=lambda m:max(cv2.findContours(m.astype(np.uint8),0,1)[0],key=len)[:,0].astype(float)
        p,q=cs(A),cs(B); D=np.linalg.norm(p[:,None]-q[None],axis=2); e=np.r_[D.min(0),D.min(1)]/2
        print(f'{n}: IoU {(A&B).sum()/(A|B).sum():.3f} 평균오차 {e.mean():.2f}px 최대 {e.max():.2f}px  중심차(2x) {q.mean(0)-p.mean(0)}')
