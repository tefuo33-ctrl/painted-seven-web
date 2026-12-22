"""Общие части каменного зала: аркада, перила, панели, пол и готовые вещи прежней комнаты (export/environment/hall/props)."""
import bpy, sys, os, time, math, importlib
import numpy as np
S=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); PROPS=os.path.join(S,"..","..","export","environment","hall","props")
if S not in sys.path: sys.path.insert(0,S)
from voxel import Grid, Palette
from parts import balustrade as B, fireplace_wall as fw, poker_table_v2
V=.04; W=11.24; L=15.0; H=3.6; TABLE=(-.65,-4.7)
STONE=B.STONE; GOLD=fw.GOLD
WOOD=poker_table_v2.WOOD                                             # дерево одно на всю игру: стол, стулья, мебель, балки
SLAB=Palette("VerSlab",["#6e5a4a","#8e7864","#ad9680","#c6b098","#d6c2aa","#e6d4be"],base=3,roughness=.6)
PAPER=Palette("VerPaper",["#5c421c","#765626","#8e6a32","#a47c3e","#b88f4e"],base=2,roughness=.9)
RUG=Palette("VerRug",["#2c060c","#400a12","#560f19","#6c1522","#841d2c"],base=2,roughness=.95)
POSTS=True; BEAM=None; PITCH=3.36; HALF=1.48; SPRING=1.72; RISE=.96; PIER=.20

def courses(g,mask,h=.32,block=.64,seed=1):
    """Ровная кладка: одинаковые ряды и блоки, швы тонкие и спокойные."""
    rng=np.random.default_rng(seed); n=round(h/V); c=g.K//n; b=round(block/V)
    u=g.I+np.where(c%2==0,0,b//2); g.tint(mask&((g.K%n==0)|(u%b==0)),-1)
    t=rng.choice([-1,0,0,0,0],size=(c.max()+1,u.max()//b+1)); g.shade[mask]+=t[c,u//b][mask]

def arcade(col,name,n,length,parapet):
    """n одинаковых арок на тонких столбах; лицо внутрь комнаты — в сторону -y."""
    g=Grid(V,size_xy=length,size_y=.68,height=H); ay=np.abs(g.Y)
    cx=[(i-(n-1)/2)*PITCH for i in range(n)]
    px=[(i-n/2)*PITCH for i in range(n+1)]
    near=np.min([np.abs(g.X-c) for c in cx],axis=0)
    rel=(near/HALF)**2+(np.maximum(g.Z-SPRING,0)/RISE)**2
    out=(near/(HALF+.22))**2+(np.maximum(g.Z-SPRING,0)/(RISE+.22))**2
    wall=(g.Z>=SPRING)&(rel>=1)&(ay<.16); g.put(wall,1)
    ends=(np.abs(g.X)>px[-1])&(ay<.16); g.put(ends,1)
    courses(g,g.mat==1,seed=n)
    ring=(g.Z>=SPRING)&(rel>=1)&(out<1)&(ay<.2); g.put(ring,1); g.shade[ring]=1
    ang=np.arctan2((g.Z-SPRING)/RISE,near/HALF); k=np.floor(ang/(math.pi/2)*6.999)
    g.shade[ring&(k%2==1)]=0
    for c in cx:
        key=(np.abs(g.X-c)<.13)&g.zs(SPRING+RISE-.04,SPRING+RISE+.30)&(ay<.24); g.put(key,1); g.shade[key]=2
    for p in px:
        for h,z0,z1 in ((.32,0,.12),(.28,.12,.20),(PIER,.20,SPRING-.24),(.24,SPRING-.24,SPRING-.16),(.28,SPRING-.16,SPRING-.08),(.32,SPRING-.08,SPRING+.04)):
            m=(np.abs(g.X-p)<h)&(ay<h)&g.zs(z0,z1); g.put(m,1); g.shade[m]=0
        shaft=(np.abs(g.X-p)<PIER)&(ay<PIER)&g.zs(.2,SPRING-.24); g.tint(shaft&((g.K-5)%8==0),-1)
        # деревянная стойка-кронштейн от капители к балке
        if not POSTS: continue
        m=(np.abs(g.X-p)<.10)&(g.Y<-.14)&(g.Y>-.26)&g.zs(SPRING+.04,3.2); g.put(m,2); g.shade[m]=0
    beam=g.zs(3.2,H)&(ay<.28); g.put(beam,2); g.shade[beam]=0
    g.tint(beam&g.zs(3.2,3.28),1); g.tint(beam&g.zs(3.28,3.32),-2); g.tint(beam&g.zs(3.48,3.6),1)
    if parapet:                                       # низ боковых арок — деревянные панели
        m=(near<HALF+.06)&g.zs(0,.92)&(ay<.10); g.put(m,2); panel(g,m,near)
        m=(near<HALF+.06)&g.zs(.88,.96)&(ay<.16); g.put(m,2); g.shade[m]=1
    g.noise(1,.03,.02,seed=5,blot=3)
    return g.build_mesh(name,{1:STONE,2:BEAM or WOOD},col)

def panel(g,m,near=None,step=.72,z0=.16,z1=.80):
    """Филёнки: рамка, утопленная середина, светлая кромка."""
    u=np.abs(((g.X+step/2)%step)-step/2); e=np.minimum(step/2-u,np.minimum(g.Z-z0,z1-g.Z))
    g.shade[m]=0; g.tint(m&(e>.06)&(e<.11),-2); g.tint(m&(e>.11)&(e<.15),1); g.tint(m&(e>.15),0); g.tint(m&(g.Z<.10),-1)

def rails(col):
    objs=[]
    for i in range(3):
        g=Grid(.02,size_xy=3.04,size_y=.6,height=1.12); B.add_section(g,0,balusters=10,posts=False,ext=.1)
        s=g.mat==1; g.tint(s&(g.Z<.06),-1); g.tint(s&(g.Z>.93),1); g.noise(1,.08,.05,seed=11,blot=4)
        o=g.build_mesh(f"Ver_Rail{i}",{1:STONE},col); o.location=((i-1)*PITCH,0,0); objs.append(o)
    return objs

def panelled(col,name,length,loc,rot):
    g=Grid(V,size_xy=length,size_y=.36,height=H); f=g.Y
    m=g.zs(0,H)&(f>.02); g.put(m,3)
    u=(g.I%16)-8; w=(g.K%20)-10; g.tint((g.mat==3)&(np.abs(np.abs(u)+np.abs(w)*.8-6)<.6),1)      # ромбы обоев
    g.tint((g.mat==3)&(np.abs(u)+np.abs(w)<2),1)
    m=g.zs(0,1.2)&(f>-.02); g.put(m,2); panel(g,m,z0=.18,z1=1.04)
    for a,b,d,s in ((1.16,1.28,-.08,1),(0,.12,-.06,-1),(3.2,3.6,-.10,0),(3.2,3.28,-.14,1)):
        m=g.zs(a,b)&(f>d); g.put(m,2); g.shade[m]=s
    k=np.abs(((g.X+1.4)%2.8)-1.4); m=(k<.12)&(f>-.08); g.put(m,2); g.shade[m]=0; g.tint(m&(k<.04)&g.zs(.2,3.1),-1)
    o=g.build_mesh(name,{2:WOOD,3:PAPER},col); o.location=loc; o.rotation_euler=(0,0,rot); return o

def floor(col):
    g=Grid(V,size_xy=W,size_y=L+.6,height=.08,origin_z=-.08); g.put(np.ones(g.mat.shape,bool),1)
    n=24; ox=(g.nx-n)//2%n; i,j=g.I-ox+n,g.J; rng=np.random.default_rng(4); jt=(i%n==0)|(j%n==0)
    t=rng.choice([-1,0,0,1],size=(i.max()//n+1,j.max()//n+1)); g.shade+=np.where(jt,-2,t[i//n,j//n]).astype(np.int16)
    g.tint(~jt&((i%n==1)|(j%n==n-1)),1)
    o=g.build_mesh("Ver_Floor",{1:SLAB},col,face_light={"top":0,"side":-1,"bottom":-2}); o.location=(0,.3-(L+.6)/2,0); return o

def rug(col,sx=5.2,sy=4.4):
    g=Grid(V,size_xy=sx,size_y=sy,height=.04); g.put(np.ones(g.mat.shape,bool),1)
    e=np.minimum(np.minimum(g.I,g.nx-1-g.I),np.minimum(g.J,g.ny-1-g.J)); g.tint(e<3,-1); g.tint((e>5)&(e<11),-1)
    gold=(e==3)|(e==4)|(e==11); g.put(gold,2); g.shade[gold]=0
    o=g.build_mesh("Ver_Rug",{1:RUG,2:GOLD},col,face_light={"top":0,"side":-1,"bottom":-2},edge_light=False); o.location=(TABLE[0],TABLE[1],0); return o

def ceiling(col):
    g=Grid(V,size_xy=W,size_y=L,height=.36,origin_z=H-.24); top=g.Z>H; g.put(top,1)
    g.tint(top&(g.I%5==0),-2)
    m=~top&(np.abs(((g.Y+L/2+1.2)%2.4)-1.2)<.12); g.put(m,1); g.shade[m]=1
    m=~top&(np.abs(np.abs(g.X)-1.68)<.10)&(g.Z>H-.16); g.put(m,1); g.shade[m]=0
    o=g.build_mesh("Ver_Ceiling",{1:WOOD},col); o.location=(0,-L/2,0); return o

def take(col,file,wanted):
    """Готовые вещи из нынешней комнаты: {имя: сдвиг}."""
    b=set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(PROPS,file)); objs=[]
    for o in [o for o in bpy.data.objects if o not in b]:
        if o.type!='MESH' or o.name.split('.')[0] not in wanted: continue
        if o.name.split('.')[0]=='Lantern' and o.matrix_world.translation.x+sum(c[0] for c in o.bound_box)/8>0: continue   # их в файле два — берём один
        for loc in wanted[o.name.split('.')[0]]:
            c=bpy.data.objects.new("Ver_"+o.name,o.data); col.objects.link(c); m=o.matrix_world.copy(); m.translation.x+=loc[0]; m.translation.y+=loc[1]; m.translation.z+=loc[2] if len(loc)>2 else 0; c.matrix_world=m; objs.append(c)
    for o in [o for o in bpy.data.objects if o not in b and o not in objs]: bpy.data.objects.remove(o)
    return objs
