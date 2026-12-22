"""Запечённый свет → цвета вершин → public/models/scene/hall.glb:  blender -b hall.blend --python finish.py

GLB пишем сами: штатный экспорт даёт 20 МБ. Здесь положение — 16 бит, цвет — 8 бит на канал.
Цвет хранится корнем из линейного (как sRGB, чтобы в тенях хватало ступеней) — игра возводит его в квадрат (sunset.ts).
COLOR_0 — закат, COLOR_1 — ночь. Три куска: hall_front, hall_back (что не в кадре — не рисуется) и ceiling (прячется в виде сверху)."""
import bpy, os, json, struct, numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); OUT=os.path.join(HERE,"../../../../../.debug/hall"); FILE=os.path.abspath(os.path.join(HERE,"../../../../../public/models/scene/hall.glb"))
D=np.load(OUT+"/raw.npz"); SPLIT=-7.5

def smooth(co,nn,L):
    """Одна точка одной плоскости — один свет: убирает рябь между соседними гранями."""
    key=np.c_[np.round(co*200),np.round(nn*3)].astype(np.int64); _,inv=np.unique(key,axis=0,return_inverse=True); inv=inv.ravel(); c=np.bincount(inv)
    return np.stack([np.bincount(inv,L[:,i])/c for i in range(3)],1)[inv]

parts=[]
for name in ("Room","Lamps"):
    o=bpy.data.objects[name]; me=o.data; n=len(me.loops); me.calc_loop_triangles()
    li=np.empty(n,int); me.loops.foreach_get("vertex_index",li); co=np.empty(len(me.vertices)*3); me.vertices.foreach_get("co",co); M=np.array(o.matrix_world); co=(co.reshape(-1,3)@M[:3,:3].T+M[:3,3])[li]
    pn=np.empty(len(me.polygons)*3); me.polygons.foreach_get("normal",pn); lt=np.empty(len(me.polygons),int); me.polygons.foreach_get("loop_total",lt); nn=np.repeat(pn.reshape(-1,3),lt,0)
    cols=[]
    for sky in ("Sunset","Night"):
        l=smooth(co,nn,np.clip(D[name+sky],0,None)); p=l.max(1,keepdims=True)+1e-6; l=l*np.where(p>.7,.7+.5*(1-np.exp(-(p-.7)/.5)),p)/p      # яркое — мягко, без пересвета
        c=np.where(D[name+"_em"][:,None],D[name+"_col"],D[name+"_col"]*(l+.012)); cols.append(np.sqrt(np.clip(c,0,1)))
    t=np.empty(len(me.loop_triangles)*3,int); me.loop_triangles.foreach_get("loops",t); parts.append((co,cols[0],cols[1],t.reshape(-1,3)))
off=np.cumsum([0]+[len(p[0]) for p in parts]); co,sun,night=(np.concatenate([p[i] for p in parts]) for i in range(3)); tri=np.concatenate([p[3]+off[i] for i,p in enumerate(parts)])
co=np.c_[co[:,0],co[:,2],-co[:,1]]                        # Blender → glTF: Y вверх
mid=co[tri].mean(1); low=co[tri][:,:,1].min(1)
top=(low>3.0)&(mid[:,0]>-5.0)&(mid[:,0]<4.9)&(mid[:,2]>.4)&(mid[:,2]<14.3)
groups={"hall_front":~top&(mid[:,2]<-SPLIT),"hall_back":~top&(mid[:,2]>=-SPLIT),"ceiling":top}
js={"asset":{"version":"2.0","generator":"hall/finish.py"},"scene":0,"scenes":[{"nodes":[]}],"nodes":[],"meshes":[],"materials":[{"name":"Hall_Baked"}],"accessors":[],"bufferViews":[],"extensionsUsed":["KHR_mesh_quantization"],"extensionsRequired":["KHR_mesh_quantization"]}
blob=b""
def view(a,ct,typ,norm=False,target=34962,stride=None,mm=False):
    global blob
    v={"buffer":0,"byteOffset":len(blob),"byteLength":a.nbytes,"target":target}
    if stride: v["byteStride"]=stride
    blob+=a.tobytes()+b"\0"*(-a.nbytes%4); js["bufferViews"].append(v); acc={"bufferView":len(js["bufferViews"])-1,"componentType":ct,"count":len(a) if typ!="SCALAR" else a.size,"type":typ}
    if norm: acc["normalized"]=True
    if mm: acc["min"]=a[:,:3].min(0).tolist(); acc["max"]=a[:,:3].max(0).tolist()
    js["accessors"].append(acc); return len(js["accessors"])-1
for name,m in groups.items():
    t=tri[m]; used,ix=np.unique(t.ravel(),return_inverse=True); p=co[used]; lo=p.min(0); step=float((p.max(0)-lo).max()/65535)
    row=np.c_[np.round((p-lo)/step),np.round(sun[used]*255),np.round(night[used]*255)].astype(np.uint16); row,inv=np.unique(row,axis=0,return_inverse=True); ix=inv.ravel()[ix].astype(np.uint32)
    f=ix.reshape(-1,3); f=f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2])]
    pad=np.zeros((len(row),1),np.uint16); one=np.full((len(row),1),255,np.uint8)
    at={"POSITION":view(np.c_[row[:,:3],pad].astype(np.uint16),5123,"VEC3",stride=8,mm=True),"COLOR_0":view(np.c_[row[:,3:6].astype(np.uint8),one],5121,"VEC4",True,stride=4),"COLOR_1":view(np.c_[row[:,6:9].astype(np.uint8),one],5121,"VEC4",True,stride=4)}
    js["meshes"].append({"name":name,"primitives":[{"attributes":at,"indices":view(f.ravel().astype(np.uint32),5125,"SCALAR",target=34963),"material":0}]})
    js["nodes"].append({"name":name,"mesh":len(js["nodes"]),"translation":lo.tolist(),"scale":[step]*3}); js["scenes"][0]["nodes"].append(len(js["nodes"])-1); print(name,"tris",len(f),"verts",len(row),flush=True)
js["buffers"]=[{"byteLength":len(blob)}]; j=json.dumps(js).encode(); j+=b" "*(-len(j)%4)
open(FILE,"wb").write(struct.pack("<III",0x46546C67,2,28+len(j)+len(blob))+struct.pack("<II",len(j),0x4E4F534A)+j+struct.pack("<II",len(blob),0x004E4942)+blob)
print("glb MB",round(os.path.getsize(FILE)/1e6,1))
