"""Каменный игровой зал (первая комната игры) с запечённым светом. Сборка целиком: build.sh.
Пол z=0, перила по y=0, комната вниз по -y (15 м), x от -5.22 до 5.1. Покерный стол — в TABLE.
Промежуточные файлы (raw.npz, hall.blend) — в .debug/hall, в git не попадают."""
import bpy, sys, os, math, time
import numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
import kit as Q
from voxel import Grid, Palette
from parts import fireplace_wall as fw
OUT=os.path.join(HERE,"../../../../../.debug/hall"); os.makedirs(OUT,exist_ok=True); V=.04; L=15.0; W=11.24; H=3.6; TX,TY=Q.TABLE; T0=time.time()
SAMPLES=int(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else 64
STONE=Palette("HallStone",["#402e26","#61483a","#836551","#a5836a","#bf9b80","#d2b196","#e3c8ad"],base=4,roughness=.8)
TRIM=Palette("HallTrim",["#5e4a3d","#8a725e","#ad937a","#c9b094","#dcc6aa","#ecdac0"],base=3,roughness=.8)
SLAB=Palette("HallSlab",["#4c4038","#6e5e52","#8f7d6d","#a89583","#bcaa96","#cfbeaa"],base=3,roughness=.6)
WOOD=Q.WOOD
LEATHER=Palette("HallLeather",["#2a0a0a","#451010","#631818","#822422","#a03630"],base=2,roughness=.6)
RUG=Palette("HallRug",["#2e0610","#450a17","#5c0f1f","#741828","#8c2434"],base=2,roughness=.95)
GREENRUG=Palette("HallRugG",["#06180f","#0c2618","#143622","#1e482e","#2a5c3c"],base=2,roughness=.95)
GOLD=Palette("HallGold",["#6a4614","#93651e","#bb882c","#d8a840","#efc866"],base=3,roughness=.4)
SOOT=fw.SOOT; LOG=Palette("HallLog",["#1a0d07","#2c170c","#422413","#5a341d"],base=2,roughness=.9)
FIRE=Palette("HallFlame",["#d8480c","#f0701a","#ff9c30","#ffc85a","#fff0b0"],base=2,emission="#ff8a30",emission_strength=2)
Q.STONE=STONE; Q.SLAB=SLAB; Q.WOOD=WOOD; Q.B.STONE=STONE; Q.POSTS=False; Q.BEAM=TRIM
sc=bpy.context.scene
for o in list(sc.objects): bpy.data.objects.remove(o)
col=sc.collection
WIN=[-5.6,-2.8,0,2.8,5.6]

def trims(g,face=0.0):
    """Цоколь и карниз по всей стене."""
    for z0,z1,d,s in ((0,.16,.08,-1),(.16,.24,.04,0),(3.28,3.36,.04,-1),(3.36,3.48,.08,0),(3.48,H,.12,1)):
        m=g.zs(z0,z1)&(g.Y>=face-d)&(g.Y<face); m&=g.mat==0; g.put(m,2); g.shade[m]=s
def corbels(g,xs):
    for x in xs:                                                  # каменные кронштейны под балками
        for z0,z1,d in ((3.0,3.12,.12),(3.12,3.24,.20),(3.24,3.40,.30)):
            m=(np.abs(g.X-x)<.14)&g.zs(z0,z1)&(g.Y>=-d)&(g.Y<0); g.put(m,2); g.shade[m]=0

def left_wall():
    g=Grid(V,size_xy=L,size_y=.96,height=H); body=(g.Y>=0)&(g.Y<.4); g.put(body,1); Q.courses(g,g.mat==1,seed=3)
    for c in WIN:
        d=np.abs(g.X-c); up=np.maximum(g.Z-2.30,0); r=np.where(g.Z<2.30,d,np.hypot(d,up))
        ring=(r<.94)&(r>=.70)&(g.Z>=.42)&(g.Y>=-.06)&(g.Y<.4); g.put(ring,2); k=np.where(g.Z<2.30,g.K//7,np.floor(np.degrees(np.arctan2(up,d))/18)); g.shade[ring]=0; g.tint(ring&(k%2==1),-1)
        g.cut((r<.70)&(g.Z>=.50)&body); g.cut((r<.70)&(g.Z>=.50)&(g.Y<0))
        m=(d<1.0)&g.zs(.40,.50)&(g.Y>=-.16)&(g.Y<.4); g.put(m,2); g.shade[m]=1
    trims(g); corbels(g,[x+1.4 for x in WIN[:-1]]); g.noise(1,.015,.01,seed=5,blot=3)
    o=g.build_mesh("Hall_Left",{1:STONE,2:TRIM},col); o.location=(-5.22,-L/2,0); o.rotation_euler=(0,0,math.pi/2)

FX=-2.8                                                            # камин напротив середины покерного стола
def right_wall():
    g=Grid(V,size_xy=L,size_y=1.76,height=H); g.put((g.Y>=0)&(g.Y<.4),1); x=g.X-FX; a=np.abs(x)
    chest=(a<1.02)&(g.Y>=-.52)&(g.Y<0); g.put(chest,1); Q.courses(g,g.mat==1,seed=8)
    # очаг: арочный проём, внутри сажа
    r=np.where(g.Z<.72,a,np.hypot(a,(g.Z-.72)*1.5)); inside=(r<.58)&(g.Z>=.12)&(g.Y<.28)
    ring=(r<.80)&(r>=.58)&(g.Z>=.12)&(g.Y>=-.60)&(g.Y<0); g.put(ring,2); g.shade[ring]=0
    k=np.where(g.Z<.72,g.K//6,np.floor(np.degrees(np.arctan2((g.Z-.72)*1.5,a))/22)); g.tint(ring&(k%2==1),-1)
    key=(a<.10)&g.zs(1.06,1.34)&(g.Y>=-.66)&(g.Y<0); g.put(key,2); g.shade[key]=1
    shell=(r<.66)&(g.Z>=.12)&(g.Y>=-.48)&(g.Y<.36); g.put(shell,3); g.cut(inside)
    m=inside&g.zs(.12,.16); g.put(m,3)
    for s in (-1,1):                                               # боковые пилястры портала
        m=(np.abs(x-s*.90)<.12)&g.zs(.12,1.30)&(g.Y>=-.64)&(g.Y<0); g.put(m,2); g.shade[m]=0; g.tint(m&(np.abs(x-s*.90)<.05)&g.zs(.32,1.12)&(g.Y<-.60),-1)
        m=(np.abs(x-s*.90)<.16)&(g.zs(.12,.24)|g.zs(1.20,1.32))&(g.Y>=-.68)&(g.Y<0); g.put(m,2); g.shade[m]=1
    for z0,z1,h,d,s in ((1.32,1.38,1.10,.68,0),(1.38,1.48,1.18,.76,1)):  # полка
        m=(a<h)&g.zs(z0,z1)&(g.Y>=-d)&(g.Y<0); g.put(m,2); g.shade[m]=s
    m=(a<1.20)&g.zs(0,.12)&(g.Y>=-.88)&(g.Y<.28); g.put(m,2); g.shade[m]=-1; g.tint(m&(g.I%12==0),-1)
    m=(a<1.10)&g.zs(3.0,3.12)&(g.Y>=-.58)&(g.Y<0); g.put(m,2); g.shade[m]=0
    # дрова и огонь
    for y0,z0,n in ((-.30,.20,.42),(-.10,.20,.44),(-.20,.30,.34)):
        m=(a<n)&(np.hypot(g.Y-y0,g.Z-z0)<.075); g.put(m,4)
    rng=np.random.default_rng(6); hgt=.20+.42*np.exp(-(a/.24)**2)+rng.random(g.nx)[g.I]*.16
    m=(a<.40)&(np.abs(g.Y+.20)<.10)&(g.Z>=.32)&(g.Z<.30+hgt)&inside&(g.mat==0); g.put(m,5); g.shade[m]=np.clip(np.round(2-(g.Z-.32)/hgt*4),-2,2)[m]
    trims(g); corbels(g,[-(v+1.4) for v in WIN[:-1] if abs(-(v+1.4)-FX)>1.3]); g.noise(1,.015,.01,seed=9,blot=3)
    o=g.build_mesh("Hall_Right",{1:STONE,2:TRIM,3:SOOT,4:LOG,5:FIRE},col); o.location=(5.1,-L/2,0); o.rotation_euler=(0,0,-math.pi/2)
    for s in (-1,1):                                               # подсвечники на полке
        c=Grid(.02,size_xy=.2,height=.40,origin_z=1.48); c.put(c.square_at(0,0,.06,1.48,1.52),1); c.put(c.square_at(0,0,.02,1.52,1.64),1); c.put(c.square_at(0,0,.05,1.64,1.66),1); c.put(c.square_at(0,0,.02,1.66,1.78),2); c.put(c.square_at(0,0,.01,1.78,1.84),3)
        b=c.build_mesh("Hall_Candle",{1:GOLD,2:TRIM,3:FIRE},col); b.location=(4.62,TY+s*.92,0)

def back_wall():
    g=Grid(V,size_xy=W,size_y=.96,height=H); g.put((g.Y>=0)&(g.Y<.4),1); Q.courses(g,g.mat==1,seed=12)
    a=np.abs(g.X+3.70); r=np.where(g.Z<2.4,a,np.hypot(a,g.Z-2.4)); ring=(r<.94)&(g.Y>=-.06)&(g.Y<.4); g.put(ring,2); g.tint(ring&((g.K//7)%2==1),-1); g.cut((r<.72)&(g.Y<.4))
    trims(g); g.cut((r<.72)&(g.Y<.4)); g.noise(1,.015,.01,seed=13,blot=3)
    o=g.build_mesh("Hall_Back",{1:STONE,2:TRIM},col); o.location=(0,-14.5,0); o.rotation_euler=(0,0,math.pi)

def ceiling():
    g=Grid(V,size_xy=W,size_y=L,height=.44,origin_z=H-.32); y=g.Y-L/2; top=g.Z>H; g.put(top,1); g.tint(top&((g.I%20==0)|(g.J%20==0)),-1)
    for c in WIN[:-1]:
        m=~top&(np.abs(y-(-L/2+c+1.4))<.14); g.put(m,2); g.shade[m]=0; g.tint(m&(g.Z<H-.24),-1)
    for x0 in (-3.36,-1.12,1.12,3.36):
        m=~top&(np.abs(g.X-x0)<.08)&(g.Z>H-.16)&(g.mat==0); g.put(m,2); g.shade[m]=0
    o=g.build_mesh("Hall_Ceiling",{1:STONE,2:WOOD},col); o.location=(0,-L/2,0)

def rug(name,cx,cy,sx,sy,pal,rot=0):
    g=Grid(V,size_xy=sx,size_y=sy,height=.04); g.put(np.ones(g.mat.shape,bool),1); hx,hy=sx/2,sy/2
    e=np.minimum(np.minimum(g.I,g.nx-1-g.I),np.minimum(g.J,g.ny-1-g.J)); g.tint((e>=3)&(e<8),-1)
    gold=(e==2)|(e==7)|(e==8); qx,qy=hx-np.abs(g.X),hy-np.abs(g.Y)
    gold|=(e>8)&(np.abs(qx+qy-1.0)<.03)|(e>8)&(np.hypot(qx-.56,qy-.56)<.07); g.put(gold,2); g.shade[gold]=0; g.tint((g.mat==1)&(e>8)&(qx+qy<1.0),-1)
    o=g.build_mesh(name,{1:pal,2:GOLD},col,face_light={"top":0,"side":-1,"bottom":-2},edge_light=False,occlusion=False); o.location=(cx,cy,0); o.rotation_euler=(0,0,rot)

def club_chair(x,y,rot):
    g=Grid(V,size_xy=.96,size_y=.96,height=1.0); a=np.abs(g.X)
    def p(m,mat,s=0): g.put(m,mat); g.shade[m]=s
    p((a<.44)&(np.abs(g.Y)<.40)&g.zs(.12,.36),1,-1); p((a<.28)&(g.Y>-.40)&(g.Y<.24)&g.zs(.36,.48),1,1)
    p((a>=.28)&(a<.44)&(g.Y>-.40)&(g.Y<.40)&g.zs(.36,.64),1,0); p((a<.44)&(g.Y>=.20)&(g.Y<.44)&g.zs(.36,.96)&~((a>.36)&(g.Z>.88)),1,0)
    g.tint((g.mat==1)&(g.Y<.24)&g.zs(.52,.88)&(a<.28)&((g.I+g.K)%5==0),-1)
    p((a>.32)&(a<.40)&(np.abs(g.Y)>.28)&(np.abs(g.Y)<.36)&g.zs(0,.12),2); p((a<.44)&(g.Y<-.36)&(g.Y>-.40)&g.zs(.12,.16),3)
    o=g.build_mesh("Hall_Club",{1:LEATHER,2:WOOD,3:GOLD},col); o.location=(x,y,0); o.rotation_euler=(0,0,rot)

def picture(kind,w,h,z,loc,rot):
    """Новые картины: 'moon' — лунное море, 'hills' — долина с кипарисами, 'ship' — корабль в шторм."""
    g=Grid(.02,size_xy=w,size_y=.08,height=h,origin_z=z); g.put(g.box(-w/2,w/2,-.04,.04,z,z+h),1); e=np.minimum(w/2-np.abs(g.X),np.minimum(g.Z-z,z+h-g.Z))
    g.tint((e>.03)&(e<.05),-1); g.tint(e<.02,1); c=(e>.07)&(g.Y<0); g.cut(c&(g.Y<-.02)); c=(e>.07)&(g.Y>=-.02)&(g.Y<0); u=(g.X+w/2-.07)/(w-.14); t=(g.Z-z-.07)/(h-.14); rng=np.random.default_rng(len(kind)); n=rng.random((g.nx,g.nz))[:,None,:]
    def p(m,i): m=m&c; g.put(m,2); g.shade[m]=i
    if kind=='moon':
        pal=["#0c1430","#16224a","#243564","#38507f","#5a749c","#8fa6bf","#d8dfd6","#f6efcf"]; p(c,0); p(t>.42,1); p((t>.42)&(t<.62),2); p(np.hypot((u-.66)*w/h,t-.78)<.10,7); p(t<.42,0); p((t<.42)&(np.abs(u-.66)<.05+(.42-t)*.25)&(n<.55),6); p((t>.40)&(t<.40+.20*np.maximum(0,1-u/.42)),0); p((np.abs(u-.22)<.03)&(t>.5)&(t<.72),4); p((np.abs(u-.22)<.04)&(t>.70)&(t<.76),7)
    elif kind=='hills':
        pal=["#1c2e1c","#2f4a28","#4c6a33","#7d8a45","#b4a45a","#d9b878","#e8cf9c","#8f9fae"]; p(c,6); p(t<.80,5); p(t<.55+.13*np.sin(u*5+.6),7); p(t<.44+.09*np.sin(u*7+2),3); p(t<.30+.07*np.sin(u*6),2); p((t<.30)&((g.I%6)<2)&(t<.24),4); p(t<.10,1)
        for q,hh in ((.16,.42),(.24,.52),(.80,.46)): p((np.abs(u-q)<.028*(1-(t-.1)/hh)+.006)&(t>.08)&(t<.1+hh),0)
        p((np.abs(u-.55)<.07)&(t>.36)&(t<.46),6); p((np.abs(u-.55)<.09-(t-.46)*1.2)&(t>=.46)&(t<.52),4)
    else:
        pal=["#141c22","#22323a","#365059","#54757a","#86a09c","#c9c7ae","#efe4c4","#5a3418"]; p(c,2); p((t>.5)&(n<.25),3); p(t>.82,1); p(np.hypot(u-.75,(t-.8)*h/w)<.12,4); wv=.30+.05*np.sin(u*14); p(t<wv,1); p((t<wv)&(t>wv-.05),4); p(t<.14+.03*np.sin(u*18+1),0)
        p((np.abs(u-.45)<.20-(.40-t)*.5)&(t>.28)&(t<.40),7)
        for q,a,b,k in ((.34,.44,.70,.055),(.46,.44,.84,.07),(.57,.44,.68,.05)): p((np.abs(u-q)<k)&(t>a)&(t<b),6); p((np.abs(u-q)<k)&(np.abs(t-(a+b)/2)<.015),5); p((np.abs(u-q)<.006)&(t>.38)&(t<b+.06),0)
    o=g.build_mesh("Hall_Picture",{1:GOLD,2:Palette("Pic_"+kind,pal,base=0,roughness=.9)},col,face_light={"top":0,"side":0,"bottom":-1},edge_light=False,occlusion=False); o.location=loc; o.rotation_euler=(0,0,rot)

BLACK=Palette("HallBlack",["#0c0a0a","#181414","#262020","#383030"],base=1,roughness=.8)
CREAM=Palette("HallCream",["#8c7a5c","#b09c78","#d2be98","#ead9b6"],base=2,roughness=.8)
RED=Palette("HallRed",["#4a0c10","#76151a","#a02026","#c23a36"],base=2,roughness=.7)
GRN=Palette("HallGreen",["#0c2a18","#144226","#1e5e36","#2e7c4a"],base=2,roughness=.7)
AMB=Palette("HallAmber",["#4a1e08","#7a3610","#a8541a","#d07a2a"],base=2,roughness=.3)
def place(o,loc,rot=0): o.location=loc; o.rotation_euler=(0,0,rot); return o

def darts(x):
    """Мишень 2×10 секторов с кольцами удвоения и утроения, в открытом деревянном шкафчике; меловые доски на дверцах."""
    g=Grid(.02,size_xy=1.80,size_y=.16,height=1.0,origin_z=1.26); a=np.abs(g.X); z=g.Z-1.76
    g.put(g.box(-.46,.46,-.04,.08,1.30,2.22),1); g.put(g.box(-.40,.40,-.04,0,1.36,2.16),2); g.cut(g.box(-.40,.40,-.04,-.02,1.36,2.16))
    for q in (-1,1):
        m=(np.abs(g.X-q*.68)<.21)&(np.abs(z)<.46)&(g.Y>=0)&(g.Y<.06); g.put(m,1); m=(np.abs(g.X-q*.68)<.16)&(np.abs(z)<.40)&(g.Y>=0)&(g.Y<.02); g.put(m,3)
        for i in range(5): m&=True; k=(np.abs(g.X-q*.68-(i%3-1)*.08)<.011)&(np.abs(z-.22+(i//3)*.22)<.06)&(g.Y>=0)&(g.Y<.02); g.put(k,4)
    m=g.box(-.52,.52,-.08,.08,2.22,2.26); g.put(m,1); g.shade[m]=1
    place(g.build_mesh("Hall_DartBox",{1:WOOD,2:GRN,3:BLACK,4:CREAM},col),(x,-14.42,0),math.pi)
    g=Grid(.01,size_xy=.76,size_y=.05,height=.76,origin_z=1.38); q=np.hypot(g.X,g.Z-1.76); t=np.degrees(np.arctan2(g.Z-1.76,g.X))+9; k=np.floor(t/18).astype(int)%2
    g.put(q<.37,3); w=(q<.29); g.put(w&(k==0),4); g.put(w&(k==1),3); c=((q<.29)&(q>.262))|((q<.178)&(q>.15)); g.put(c&(k==0),5); g.put(c&(k==1),6); g.put(q<.035,6); g.put(q<.016,5)
    wire=(np.abs(q-.29)<.006); g.put(wire,7); f=(q>.315)&(q<.345)&(np.abs((t%18)-9)<2.6); g.put(f,4)
    place(g.build_mesh("Hall_DartBoard",{3:BLACK,4:CREAM,5:GRN,6:RED,7:GOLD},col,edge_light=False,occlusion=False),(x,-14.36,0),math.pi)
    for dx,dz in ((.03,.10),(-.09,-.05),(.05,.02)):                 # три дротика
        d=Grid(.01,size_xy=.05,size_y=.20,height=.05,origin_z=1.735+dz); d.put((np.hypot(d.X,d.Z-1.76-dz)<.008),7); d.put((np.hypot(d.X,d.Z-1.76-dz)<.013)&(np.abs(d.Y)<.04),3); d.put(((np.abs(d.X)<.006)|(np.abs(d.Z-1.76-dz)<.006))&(d.Y<-.05),6)
        place(d.build_mesh("Hall_Dart",{7:GOLD,3:BLACK,6:RED},col),(x+dx,-14.24,0),math.pi)

def sofa(x,y,rot,w=2.2):
    g=Grid(V,size_xy=w+.08,size_y=1.04,height=1.0); a=np.abs(g.X); h=w/2
    def p(m,mat,s=0): g.put(m,mat); g.shade[m]=s
    p((a<h)&(np.abs(g.Y)<.44)&g.zs(.12,.36),1,-1); p((a<h-.2)&(g.Y>-.44)&(g.Y<.24)&g.zs(.36,.48),1,1); g.tint((g.mat==1)&g.zs(.36,.48)&(np.abs(a-(h-.2)/3)<.03),-2)
    p((a>=h-.2)&(a<h)&(g.Y>-.44)&g.zs(.36,.68)&(g.Y<.44),1); p((a<h)&(g.Y>=.24)&(g.Y<.48)&g.zs(.36,.92),1); b=(g.mat==1)&(g.Y<.28)&g.zs(.52,.88)&(a<h-.2)
    g.tint(b&(((g.I+g.K)%6==0)|((g.I-g.K)%6==0)),-1); p((a>h-.14)&(a<h-.06)&(np.abs(g.Y)>.32)&(np.abs(g.Y)<.40)&g.zs(0,.12),2)
    place(g.build_mesh("Hall_Sofa",{1:LEATHER,2:WOOD,3:GOLD},col),(x,y,0),rot)

def bar(x):
    """Бар в углу: полка с бутылками на стене, стойка и два табурета."""
    rng=np.random.default_rng(3); g=Grid(.02,size_xy=1.60,size_y=.32,height=1.26,origin_z=1.10); a=np.abs(g.X)
    g.put((a<.80)&(g.Y>.12),1); g.put((a>.74)&(a<.80),1)
    for z in (1.10,1.48,1.86,2.30): m=(a<.80)&g.zs(z,z+.04); g.put(m,1); g.shade[m]=1
    pal=[3,4,5,6]
    for z in (1.14,1.52,1.90):
        for i in range(11):
            cx=-.65+i*.13; k=pal[rng.integers(4)]; hh=.16+.04*rng.integers(3)
            if rng.random()<.12: continue
            g.put(g.square_at(cx,-.02,.04,z,z+hh,True),k); g.put(g.square_at(cx,-.02,.02,z+hh,z+hh+.06),k); g.put(g.square_at(cx,-.02,.02,z+hh+.06,z+hh+.08),7); m=g.box(cx-.04,cx+.04,-.06,-.04,z+.04,z+.10)&(g.mat==k); g.put(m,8)
    place(g.build_mesh("Hall_BarShelf",{1:WOOD,3:AMB,4:GRN,5:AMB,6:BLACK,7:GOLD,8:CREAM},col),(x,-14.34,0),math.pi)
    g=Grid(V,size_xy=2.0,size_y=.64,height=1.12); a=np.abs(g.X); m=(a<.88)&(np.abs(g.Y)<.22)&g.zs(0,1.0); g.put(m,1); u=np.abs(((g.X+.22)%.44)-.22); f=m&(g.Y<-.18)
    g.tint(f&(u>.14)&(u<.19),-2); g.tint(f&(u<=.14)&(g.Z>.2)&(g.Z<.84),1); m=(a<.96)&(np.abs(g.Y)<.30)&g.zs(1.0,1.08); g.put(m,1); g.shade[m]=2; m=(a<.92)&(np.abs(g.Y+.28)<.02)&g.zs(.20,.24); g.put(m,2); m=(a<.92)&(np.abs(g.Y)<.26)&g.zs(0,.10); g.put(m,1); g.shade[m]=-1
    place(g.build_mesh("Hall_Bar",{1:WOOD,2:GOLD},col),(x,-13.15,0),math.pi)
    for dx in (-.45,.45):
        g=Grid(V,size_xy=.44,height=.84); q=g.R; g.put((q<.17)&g.zs(.68,.80),1); g.put((q<.19)&g.zs(.64,.68),2); g.put((q<.05)&g.zs(.04,.64),3); g.put((q<.18)&g.zs(0,.04),3); g.put((q<.15)&(q>.10)&g.zs(.24,.28),3)
        place(g.build_mesh("Hall_Stool",{1:LEATHER,2:WOOD,3:GOLD},col),(x+dx,-12.55,0))

def gramophone(x,y,rot):
    g=Grid(.02,size_xy=.72,size_y=.72,height=1.62); W_=lambda m,k,s=0:(g.put(m,k),g.shade.__setitem__(m,s)); ax,ay=np.abs(g.X),np.abs(g.Y)
    W_((ax<.28)&(ay<.28)&g.zs(.62,.68),1,1); W_((ax<.24)&(ay<.24)&g.zs(.54,.62),1); W_((np.abs(ax-.20)<.03)&(np.abs(ay-.20)<.03)&g.zs(0,.54),1,-1); W_((ax<.22)&(ay<.22)&g.zs(.18,.22),1)
    W_((ax<.20)&(ay<.20)&g.zs(.68,.84),1,1); W_((ax<.22)&(ay<.22)&g.zs(.68,.72),1); W_((g.R<.17)&g.zs(.84,.86),2); W_((g.R<.05)&g.zs(.84,.88),3)
    for i in range(26):                                            # раструб: дуга вверх и вперёд
        t=i/25; cy=.16-.30*t**2; cz=.90+.42*t; rad=.02+.24*t**2.6; d=np.sqrt(g.X**2+(g.Y-cy)**2+(g.Z-cz)**2); m=(d<rad+.02)&(d>=rad-.02)&((g.Y-cy)*-.75+(g.Z-cz)*.5<.03); W_(m,3,1 if i>22 else 0)
    place(g.build_mesh("Hall_Gramophone",{1:WOOD,2:BLACK,3:GOLD},col),(x,y,0),rot)

def telescope(x,y,rot):
    g=Grid(.02,size_xy=1.10,size_y=1.10,height=1.60); t=np.clip(g.Z/1.10,0,1)
    for k in range(3):
        a=math.radians(90+120*k); cx,cy=.40*math.cos(a)*(1-t),.40*math.sin(a)*(1-t); g.put((np.hypot(g.X-cx,g.Y-cy)<.026)&(g.Z<1.10),1)
    g.put((g.R<.06)&g.zs(1.06,1.18),2); c,s_=math.cos(math.radians(14)),math.sin(math.radians(14)); u=g.Y*c+(g.Z-1.24)*s_; v=np.hypot(g.X,-g.Y*s_+(g.Z-1.24)*c)
    g.put((v<.055)&(u>-.30)&(u<.42),3); g.put((v<.036)&(u>-.46)&(u<=-.30),2); g.put((v<.07)&(u>.34)&(u<.46),2); g.put((v<.062)&(np.abs(u)<.03),2)
    place(g.build_mesh("Hall_Telescope",{1:WOOD,2:GOLD,3:AMB},col),(x,y,0),rot)

def picture_lamp(loc,rot,w=.44):
    """Латунная лампа над тем, что подсвечиваем."""
    g=Grid(.02,size_xy=w+.08,size_y=.28,height=.16); a=np.abs(g.X); g.put((a<w/2)&(g.Y<-.06)&(g.Y>-.14)&g.zs(.06,.12),1); g.put((a<w/2-.02)&(g.Y<-.06)&(g.Y>-.14)&g.zs(.04,.06),2); g.put((a<.02)&(g.Y>=-.06)&g.zs(.08,.12),1); g.put((a<.05)&(g.Y>.10)&g.zs(.04,.16),1)
    place(g.build_mesh("Hall_LampPic",{1:GOLD,2:FIRE},col),loc,rot)

# ---------- сборка ----------
darts(-2.25); bar(-4.05); sofa(4.55,-11.2,-math.pi/2); gramophone(4.62,-12.72,-math.pi/2); telescope(-3.75,-1.35,math.radians(-14))
for lx,ly,lz,lr in ((.2,-14.36,2.44,math.pi),(-2.25,-14.36,2.36,math.pi),(-4.05,-14.36,2.42,math.pi),(4.96,-11.2,2.62,-math.pi/2),(4.44,TY,2.62,-math.pi/2)): picture_lamp((lx,ly,lz),lr)
picture('ship',1.8,1.2,1.35,(5.06,-11.2,0),-math.pi/2)
Q.arcade(col,"Ver_Front",3,W,False)
Q.rails(col); left_wall(); right_wall(); back_wall(); ceiling(); Q.floor(col)
rug("Hall_Rug",TX,TY,3.76,3.44,RUG); rug("Hall_RugG",.2,-10.7,4.2,3.0,GREENRUG)
club_chair(3.55,TY+1.25,math.radians(-125)+math.pi); club_chair(3.55,TY-1.25,math.radians(-55)+math.pi)
own=[o for o in sc.objects]
P=Q.PITCH
props=Q.take(col,"left_wall.glb",{**{f"Left_Window{i}":[(0,0)] for i in range(1,6)},**{f"Left_Lantern{i}":[(0,0)] for i in range(1,5)},**{n:[(0,0)] for n in ("Left_Bust","Left_BustPedestal","Left_Clock","Left_Desk","Left_DeskChair","Left_Globe")}})
props+=Q.take(col,"fireplace_wall.glb",{"Wall_Painting":[(-.52,TY+3.6,.14)],"Wall_Lantern_L":[(0,.95)],"Wall_Lantern_R":[(0,-2.90)],"Wall_Bookcase":[(0,7.0+TY+1.76),(0,7.0+TY-1.76),(0,7.0+TY-3.94)],"Wall_Plant1_Pot":[(-.1,.72),(-9.2,.72)],"Wall_Plant1_Tree":[(-.1,.72),(-9.2,.72)]})
props+=Q.take(col,"back_room.glb",{**{n:[(2.5,1.9)] for n in ("Back_Billiard","Back_PoolLamp")},**{n:[(1.45,11.1)] for n in ("Back_ChessTable","Back_Armchair_L","Back_Armchair_R")},"Back_CueRack":[(5.5,.14)],"Back_Lantern":[(-3.92,.14),(-1.24,.14)],"Back_TrophyCabinet":[(.46,.14)],**{n:[(0,.02)] for n in ("Back_Door","Back_DoorMat")},"RightExt_Lantern_R":[(0,0)]})
props+=Q.take(col,"terrace.glb",{"Lantern":[(2.74+x,0,.62) for x in (-P,0,P)]})
for x in (-P,0,P):
    g=Grid(.02,size_xy=.12,size_y=.12,height=.36,origin_z=2.34); g.put(g.box(-.02,.02,-.02,.02,2.34,2.70),2); o=g.build_mesh("Hall_Rod",{2:WOOD},col); o.location=(x,0,0); own.append(o)
bpy.context.view_layer.update(); print("built",round(time.time()-T0,1),flush=True)

# ---------- одна сетка: крупные грани дробим, чтобы на них легли тени ----------
EMIT=("Flame","FireOuter","FireInner","FireCore","Bulb","LanternGlass")
# Дерево готовых вещей из прежней комнаты перекрашиваем в дерево стола: ступени старой палитры → ступени новой.
def lin(h): return [((c/12.92) if c<=.04045 else ((c+.055)/1.055)**2.4) for c in (int(h[i:i+2],16)/255 for i in (1,3,5))]
LUM=np.array((.2126,.7152,.0722)); NEW=np.array([lin(h) for h in WOOD.colors])
OLD={"Vox_WallWood":["#140804","#200e06","#30160a","#42200e","#562b14","#6c381a"],"Vox_WindowFrame":["#120a06","#1c100a","#28170e","#362014","#462a1a","#56341f"],"Vox_Wood":["#401008","#581a0d","#782514","#99341b","#bc4e2d","#cc704a"]}
OLD={k:np.array([lin(h) for h in v])@LUM for k,v in OLD.items()}
def one_wood(name,c):
    l=float(np.dot(c,LUM)); return np.array([np.interp(l,OLD[name],NEW[:,i]) for i in range(3)])
def gather(objs,split):
    P3,C3,E3,O3=[],[],[],[]
    for o in objs:
        me=o.data; n=len(me.polygons); mw=np.array(o.matrix_world); co=np.empty(len(me.vertices)*3); me.vertices.foreach_get("co",co); co=co.reshape(-1,3)@mw[:3,:3].T+mw[:3,3]
        at=me.color_attributes[0]; c=np.empty(len(at.data)*4); at.data.foreach_get("color",c); c=c.reshape(-1,4)[:,:3]
        li=np.empty(len(me.loops),int); me.loops.foreach_get("vertex_index",li)
        if at.domain=='POINT': c=c[li]
        wn=[(m.name if m else '').split('.')[0] for m in me.materials]
        em=[any(k in (m.name if m else "") for k in EMIT) for m in me.materials]
        for p in me.polygons:
            s=slice(p.loop_start,p.loop_start+p.loop_total); q=co[li[s]]; cc=c[p.loop_start]; e=em[p.material_index] if em else False
            if wn and wn[p.material_index] in OLD: cc=one_wood(wn[p.material_index],cc)
            n0=len(P3)
            if p.loop_total==4:
                lim=split(o,q) ; a=max(1,math.ceil(np.linalg.norm(q[1]-q[0])/lim)); b=max(1,math.ceil(np.linalg.norm(q[3]-q[0])/lim))
                if a*b==1: P3.append(q); C3.append(cc); E3.append(e); O3.append(o.name); continue
                u=np.linspace(0,1,a+1); v=np.linspace(0,1,b+1); G=q[0]+u[:,None,None]*(q[1]-q[0])+v[None,:,None]*(q[3]-q[0])
                for i in range(a):
                    for j in range(b): P3.append(np.array((G[i,j],G[i+1,j],G[i+1,j+1],G[i,j+1]))); C3.append(cc); E3.append(e)
            else: P3.append(q); C3.append(cc); E3.append(e)
            O3+=[o.name]*(len(P3)-n0)
    return P3,C3,E3,O3
def separate(*data,gap=.005,near=.0035,cell=.02):
    """Мерцание: две вещи лежат в одной плоскости и видеокарта не знает, что впереди. Такую плоскость меньшей вещи выдвигаем на 5 мм."""
    Q3=[q for d in data for q in d[0]]; names=[n for d in data for n in d[3]]; nm={n:i for i,n in enumerate(dict.fromkeys(names))}; ob=np.array([nm[n] for n in names])
    T=np.array([[q[0],q[1],q[2]] for q in Q3]); N=np.cross(T[:,1]-T[:,0],T[:,2]-T[:,0]); N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-12; dist=(N*T[:,0]).sum(1)
    size=np.zeros(len(nm)); mn=np.full((len(nm),3),9e9); mx=-mn
    lo=np.array([q.min(0) for q in Q3]); hi=np.array([q.max(0) for q in Q3]); np.minimum.at(mn,ob,lo); np.maximum.at(mx,ob,hi); size=np.prod(mx-mn+.01,1)
    K=np.round(N*200).astype(int); planes={}
    for i,k in enumerate(zip(ob,K[:,0],K[:,1],K[:,2],np.round(dist*1000).astype(int))): planes.setdefault(k,[]).append(i)
    by={}
    for k,ix in planes.items(): by.setdefault(k[1:4],[]).append([k[4]/1000,k[0],ix,None])
    def cells(p):
        if p[3] is None:
            ax=int(np.argmax(np.abs(N[p[2][0]]))); u,v=[a for a in range(3) if a!=ax]; s=set()
            for i in p[2]:
                q=Q3[i][:,[u,v]]/cell; a0,b0=np.floor(q.min(0)+.3).astype(int); a1,b1=np.ceil(q.max(0)-.3).astype(int); A,B=np.meshgrid(np.arange(a0,max(a1,a0+1)),np.arange(b0,max(b1,b0+1))); A,B=A.ravel(),B.ravel(); ok=np.ones(len(A),bool); m=len(q); area=0
                for j in range(m): area+=q[j][0]*q[(j+1)%m][1]-q[(j+1)%m][0]*q[j][1]
                for j in range(m):
                    e=q[(j+1)%m]-q[j]; ok&=(e[0]*(B+.5-q[j][1])-e[1]*(A+.5-q[j][0]))*np.sign(area)>=-1e-6
                s.update((A[ok]*100003+B[ok]).tolist())
            p[3]=s
        return p[3]
    moved={}
    for turn in range(4):
        hit=0
        for ps in by.values():
            ps.sort(key=lambda p:p[0])
            for i,p in enumerate(ps):
                for r in ps[i+1:]:
                    if r[0]-p[0]>near: break
                    if r[1]==p[1] or mn[r[1]].max()>1e9: continue
                    if (mn[r[1]]>mx[p[1]]+.01).any() or (mn[p[1]]>mx[r[1]]+.01).any(): continue
                    if len(cells(p)&cells(r))<2: continue
                    a,b=(p,r) if size[p[1]]<=size[r[1]] else (r,p); d=b[0]+gap-a[0]; a[0]+=d; hit+=1; moved[tuple(sorted((list(nm)[a[1]],list(nm)[b[1]])))]=1
                    for f in a[2]: Q3[f]=Q3[f]+N[f]*d
        print("coplanar",turn,hit,flush=True)
        if not hit: break
    print("pairs",list(moved)[:60],flush=True); i=0
    for d in data: d[0][:]=Q3[i:i+len(d[0])]; i+=len(d[0])
def split(o,q):
    if "Ceiling" in o.name: return .5
    if "Floor" in o.name: return .14 if q[:,2].min()>-.01 and q[:,1].mean()>-8 else .24
    if "Rug" in o.name: return .16
    return .22
def mesh(name,data):
    P3,C3,E3,_=data; n=[len(q) for q in P3]; vs=np.concatenate(P3); idx=np.arange(len(vs)); st=np.cumsum([0]+n[:-1])
    me=bpy.data.meshes.new(name); me.from_pydata(vs.tolist(),[],[list(range(s,s+k)) for s,k in zip(st,n)]); me.update()
    a=me.color_attributes.new("Col","FLOAT_COLOR","CORNER"); cc=np.repeat(np.array(C3),n,0); a.data.foreach_set("color",np.c_[cc,np.ones(len(cc))].ravel())
    o=bpy.data.objects.new(name,me); col.objects.link(o); return o,cc,np.repeat(np.array(E3),n)
isL=lambda o:any(k in o.name for k in ("Lantern","PoolLamp","Candle","Rod","LampPic"))
allo=own+props; dr=gather([o for o in allo if not isL(o)],split); dl=gather([o for o in allo if isL(o)],lambda o,q:9); separate(dr,dl); room=mesh("Room",dr); lamps=mesh("Lamps",dl)
for o in list(sc.objects):
    if o not in (room[0],lamps[0]): bpy.data.objects.remove(o)
m=bpy.data.materials.new("Room"); m.use_nodes=True; nt=m.node_tree; b=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'); a=nt.nodes.new("ShaderNodeVertexColor"); a.layer_name="Col"; nt.links.new(a.outputs[0],b.inputs["Base Color"]); b.inputs["Roughness"].default_value=.9; b.inputs["Specular IOR Level"].default_value=.1
for o in (room[0],lamps[0]): o.data.materials.append(m)
lamps[0].visible_shadow=False; lamps[0].visible_diffuse=False
print("tris",sum(len(p.vertices)-2 for o in (room[0],lamps[0]) for p in o.data.polygons),round(time.time()-T0,1),flush=True)
# Стол, стулья и люди — только тени
occ=bpy.data.materials.new("Occ"); occ.use_nodes=True; next(n for n in occ.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs["Base Color"].default_value=(.12,.10,.07,1)
def occl(o): o.data.materials.append(occ)
bpy.ops.mesh.primitive_cylinder_add(radius=1.0,depth=.10,location=(TX,TY,.67)); occl(bpy.context.object)
bpy.ops.mesh.primitive_cylinder_add(radius=.16,depth=.62,location=(TX,TY,.31)); occl(bpy.context.object)
for k in range(4):
    t=math.pi/2*k-math.radians(18); d=(math.sin(t),-math.cos(t)); x,y=TX+d[0]*1.5,TY+d[1]*1.5
    for sx,sy,sz,z,off in ((.5,.5,.06,.46,0),(.5,.06,.95,.5,.25))+(((.42,.3,.75,.85,0),) if k else ()):
        bpy.ops.mesh.primitive_cube_add(size=1,location=(x+d[0]*off,y+d[1]*off,z),rotation=(0,0,t)); bpy.context.object.scale=(sx,sy,sz); occl(bpy.context.object)

# ---------- свет ----------
def lamp(kind,loc,energy,color,size=.12,rot=None):
    l=bpy.data.lights.new("L",kind); l.energy=energy; l.color=color; o=bpy.data.objects.new("L",l); col.objects.link(o); o.location=loc
    if kind=='SUN': l.angle=size; o.rotation_euler=rot
    else: l.shadow_soft_size=size
    return o
AMBER=(1,.62,.30); CAND=(1,.72,.42); FIRE_C=(1,.42,.12)
warm=[lamp('POINT',(TX,TY,2.05),150,CAND,.25),lamp('POINT',(4.55,TY,.55),110,FIRE_C,.16),lamp('POINT',(3.9,TY,.75),70,FIRE_C,.30)]
warm+=[lamp('POINT',(-4.72,y,1.80),26,AMBER,.10) for y in (-3.3,-6.1,-8.9,-11.7)]
warm+=[lamp('POINT',(4.6,y,1.80),30,AMBER,.10) for y in (-1.6,-7.5,-13.36)]+[*[lamp('POINT',(x,-14.0,1.8),20,AMBER,.10) for x in (-1.18,1.50)]]
warm+=[lamp('POINT',(x,-.02,1.95),24,AMBER,.10) for x in (-P,0,P)]
warm+=[lamp('POINT',(.2+x,-10.7,1.52),34,CAND,.10) for x in (-.56,0,.56)]+[lamp('POINT',(-4.6,-10.3,1.15),10,CAND,.08)]
def spot(loc,to,energy,angle=70):
    from mathutils import Vector
    o=lamp('SPOT',loc,energy,CAND,.08); o.data.spot_size=math.radians(angle); o.data.spot_blend=.8; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
for a in (((.2,-13.7,2.7),(.2,-14.4,1.5),90,95),((-2.25,-13.6,2.6),(-2.25,-14.4,1.7),75,60),((-4.05,-13.7,2.6),(-4.05,-14.4,1.7),65,80),((4.2,-11.2,2.75),(5.06,-11.2,1.9),70,80),((3.75,TY,2.75),(4.6,TY,1.95),45,70)): spot(*a)
for x in (-.56,0,.56): spot((.2+x,-10.7,1.58),(.2+x,-10.7,0),90,125)
sun=lamp('SUN',(0,0,5),1,(1,1,1),math.radians(2.5),(math.radians(-76),0,math.radians(-14)))
w=bpy.data.worlds.new("W"); w.use_nodes=True; sc.world=w; bg=next(n for n in w.node_tree.nodes if n.type=='BACKGROUND')
sc.render.engine='CYCLES'; cy=sc.cycles; cy.samples=SAMPLES; cy.use_denoising=False; cy.max_bounces=5; cy.sample_clamp_indirect=4
try:
    pr=bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX','CUDA','HIP','ONEAPI'):
        try: pr.compute_device_type=t; pr.refresh_devices()
        except TypeError: continue
        if any(d.type==t for d in pr.devices):
            for d in pr.devices: d.use=d.type==t
            cy.device='GPU'; break
except Exception as e: print("gpu",e)
sc.render.bake.target='VERTEX_COLORS'; sc.render.bake.use_pass_direct=True; sc.render.bake.use_pass_indirect=True; sc.render.bake.use_pass_color=False
raw={}
for sky,(sc_,se,wc,ws,k) in {"Sunset":((1,.52,.24),13.0,(.95,.50,.52),.55,1.0),"Night":((.45,.58,1),.55,(.20,.26,.55),.22,1.0)}.items():
    sun.data.color=sc_; sun.data.energy=se; bg.inputs[0].default_value=(*wc,1); bg.inputs[1].default_value=ws
    for o,cc,em in (room,lamps):
        at=o.data.color_attributes.new("Raw"+sky,"FLOAT_COLOR","CORNER"); o.data.color_attributes.active_color=at
        for x in sc.objects: x.select_set(x==o)
        bpy.context.view_layer.objects.active=o; bpy.ops.object.bake(type='DIFFUSE'); v=np.empty(len(o.data.loops)*4,np.float32); o.data.color_attributes["Raw"+sky].data.foreach_get("color",v); raw[o.name+sky]=v.reshape(-1,4)[:,:3]
    print("baked",sky,cy.device,round(time.time()-T0,1),flush=True)
np.savez(OUT+"/raw.npz",**raw,**{o.name+"_col":cc for o,cc,e in (room,lamps)},**{o.name+"_em":e for o,cc,e in (room,lamps)})
for o,_,_ in (room,lamps):
    for n in ("RawSunset","RawNight"): o.data.color_attributes.remove(o.data.color_attributes[n])
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(OUT+"/hall.blend"))
