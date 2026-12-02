"""Роза ветров 1.1.0. Локальные плоскости с лицом на +n, размеры в мм."""
import json, math, itertools
from pathlib import Path
import numpy as np
import shapely as sh
from shapely.geometry import Polygon as P, box as B, LineString as L, Point
from shapely.affinity import rotate,scale,translate
from shapely.ops import unary_union as U
import manifold3d as m
out=Path('output/roza')
tmp=Path('.tmp/roza')
out.mkdir(parents=True,exist_ok=True)
tmp.mkdir(parents=True,exist_ok=True)
X,Y,Z=np.eye(3)
S=[1,-1]
shapes={}
items=[]
def arc(x,y,r,a=0,b=180,k=12):
    return [(x+r*math.cos(t),y+r*math.sin(t)) for t in np.linspace(math.radians(a),math.radians(b),k+1)]
def circle(x,y,r,k=48): return P(arc(x,y,r,0,360,k)[:-1])
def arch(x,z,w,h):
    return P([(x-w/2,z),(x+w/2,z)]+arc(x,z+h-w/2,w/2))
def lines(g):
    if g.is_empty:return []
    if hasattr(g,'geoms'):return sum([lines(k) for k in g.geoms],[])
    return [g] if g.geom_type in ('LineString','LinearRing') and g.length>.15 else []
def part(i,name,p,etch=[]):
    p=sh.orient_polygons(sh.set_precision(p,1e-7).simplify(.018))
    assert p.geom_type=='Polygon' and p.is_valid,(i,p.geom_type)
    safe=p.buffer(-.32)
    shapes[i]=(name,p,[l for a in etch for l in lines(a.intersection(safe))])
def put(i,o,u=X,v=Y,d=Z):
    items.append((i,np.array(o),np.stack([u,v,np.cross(u,v)]).T,d))
def slot(x,y,w=6,h=3):return B(x-w/2-.05,y-h/2-.05,x+w/2+.05,y+h/2+.05)
def tabs(xs,z,w=6):return U([B(x-w/2,z-2.85,x+w/2,z+.1) for x in xs])
def star(x,y,r):
    return L([(x+math.cos(t*math.pi/8)*r*[1,.27,.66,.27][t%4],y+math.sin(t*math.pi/8)*r*[1,.27,.66,.27][t%4]) for t in range(17)])
def scallop(t):
    a,b=math.cos(t),math.sin(t)
    r=(abs(a)**3+abs(b)**3)**(-1/3)*(1-.013*(1-math.cos(24*t)))
    return 43*r*a,42.5*r*b
base=P([scallop(t*math.pi/96) for t in range(192)])
feet=U([slot(x,y,3,6) for x in (-12,12) for y in (-18,18)])
part(1,'Подставка',base-feet,[base.buffer(-1.8).boundary,star(0,-32,6),star(0,32,6),star(-31,0,9),star(31,0,9)])
put(1,0*Z)
trestle=P([(-41,3),(36,3),(36,7),(29,11),(27,18),(-33,18),(-35,9),(-41,9)])
trestle=trestle|tabs([-18,18],3)|scale(tabs([-18,18],18),1,-1,origin=(0,18))
part(2,'Опора',trestle-arch(0,2,18,11))
for s in S:put(2,(s*12-1.5)*X,Y,Z)
part(3,'Ступень',P([(-15,-35),(15,-35),(15,-40),(11,-42),(-11,-42),(-15,-40)]),[L([(-10,-40.4),(10,-40.4)])])
put(3,Z*9)
deck=P([(-32,-36),(32,-36),(44,-24),(44,24),(32,36),(-32,36),(-44,24),(-44,-24)])
wallslots=U([slot(s*17,k*28.5) for s in S for k in S]+[slot(s*29.5,k*15,3,6) for s in S for k in S])
diag=11*2**.5-6
def railing():
    for s in S:yield 8,41.5*X*s,Y*s,39.6
    for s,k in itertools.product(S,S):yield 9,s*36*X+k*28.3*Y,(-k*X+s*Y)/2**.5,diag
    for s in S:yield 10,s*19.5*X-33.8*Y,X,16
    yield 11,33.8*Y,-X,55
ca,sa=math.cos(math.pi/8),math.sin(math.pi/8)
post=P([(i*(3*ca+j*sa),-3*sa+j*ca) for i,j in [(1,2),(1,-2),(-1,-2),(-1,2)]])
def posts():
    for s,k in itertools.product(S,[-1,1]):
        for x,y,a,b in [(41.5,22.8,ca,sa),(30.5,33.8,sa,ca)]:
            v=s*a*X+k*b*Y
            yield s*x*X+k*y*Y,np.cross(v,Z),v
frames=[P([(c+x*u+y*v)[:2] for x,y in post.exterior.coords]) for c,u,v in posts()]
def footprints(rails):
    return [P([(c+i*u*w/2+j*np.cross(u,Z)*1.5)[:2] for i,j in [(1,1),(1,-1),(-1,-1),(-1,1)]]).boundary for _,c,u,w in rails]
rails=footprints(railing())
for c,u,v in posts():
    p=P([(c+x*u+y*v)[:2] for x,y in sh.set_precision(post,1e-7).exterior.coords])
    contacts=[r.intersection(p.buffer(.000002)).length for r in rails]
    assert sum(abs(x-3)<.00002 for x in contacts)==2
assert all(sum(p.distance(r)<1e-6 for r in rails)==2 for p in frames)
footprint=U([p.buffer(.00001) for p in frames]+[P(r).buffer(.00001) for r in rails])
assert footprint.geom_type=='Polygon' and not footprint.interiors
assert footprint.difference(deck).area<1e-5
# Общие линии на гравировке только один раз.
marks=sh.union_all(rails+[p.boundary for p in frames],grid_size=.00001)
part(4,'Терраса',deck-feet-wallslots,lines(marks)+[star(0,-33,2.2)])
put(4,Z*18)
a,b=5/13,12/13
knee=31.5+3*b
kz=75+3*a
ex,ez=knee+21.6,kz-16.2
profile=[(1.5,147),(31.5,75),(knee-1.8,kz-2.4),(ex-1.8,ez-2.4),(52,54),(31,68),(31,21)]
def sym(half):return P(half+[(-x,y) for x,y in half[::-1]])
def window(p,etch,x,z,w,h,door=False):
    hole=arch(x,z,w,h)
    etch.extend([arch(x,z-.95,w+2.4,h+2.15).boundary])
    if not door:
        bars=B(x-1,z,x+1,z+h)|B(x-w,z+h-w/2-1,x+w,z+h-w/2+1)
        if w>=14:bars|=B(x-w,z+6,x+w,z+8)
        hole-=bars
    return p-hole
def walls(i,label,p,x,t):
    e=[]
    p=p|tabs([-t,t],21)
    p-=slot(0,50.5,12)
    p=window(p,e,0,20 if i==5 else 24,15,25 if i==5 else 21,i==5)
    for s in S:p=window(p,e,x*s,26,10,17)
    p=window(p,e,0,55.5,14,24)
    if i!=7:
        spokes=U([rotate(B(-1,94,1,122),j,origin=(0,108)) for j in range(0,180,45)])
        p-=circle(0,108,11.4)-(spokes|circle(0,108,4,24))
        e.append(circle(0,108,2,24).boundary)
    else:e.append(star(0,88,4.5))
    for s in S:
        for d in [x-7.5,x+7.5]:
            e.append(L([(s*d,22),(s*d,48)]))
        for z in [23,46,64,67]:
            e.append(L([(s*11,z),(s*(x+6),z)]))
    part(i,label,p,e)
walls(5,'Фасад с дверью',sym(profile),21,17)
walls(6,'Задняя стена',sym(profile),21,17)
walls(7,'Боковая стена',sym([(1.5,108),(15.25,75),(27,74),(27,21)]),18,15)
put(5,-27*Y,X,Z)
put(6,27*Y,-X,Z)
for s in S:put(7,28*s*X,s*Y,Z)
for i,w,n,label in [(8,39.6,3,'Длинные перила'),(9,diag,1,'Угловые перила'),(10,16,1,'Перила у входа'),(11,55,4,'Задние перила')]:
    # Угловые с круглым верхом, короткие с прямым
    p=B(-w/2,0,w/2,9)
    if i==9:p=p|arch(0,0,w,11)
    e=[]
    for j in range(n):
        x=(j-(n-1)/2)*w/n
        p-=translate(scale(P([(-4.4,2.5),(4.4,2.5),(4.4,6.5),(2.4,6.1),(0,4.2),(-2.4,6.1),(-4.4,6.5)]),.63 if i==9 else 1,1),x)
        e.append(B(x-min(5.5,w*.39),1.3,x+min(5.5,w*.39),7.7).boundary)
    part(i,label,p,e)
for i,c,u,w in railing():put(i,c+21*Z-1.5*np.cross(u,Z),u,Z,np.cross(u,Z))
part(12,'Слой столбика',post)
for c,u,v in posts():
    for j in range(3):put(12,c+(21+j*3)*Z,u,v,v)
# Локальный +Y площадки направлен к стене
bal=P([(-16,0),(16,0),(16,-9),(12.5,-12.5),(-12.5,-12.5),(-16,-9)])|B(-6,-1,6,2.85)
part(13,'Площадка балкона',bal,[B(-12,-12,12,-9).boundary]+[B(s*13.5-1.5,-8.8,s*13.5+1.5,-.5).boundary for s in S])
sides=[(X,-Y,30),(-X,Y,30),(Y,X,31),(-Y,-X,31)]
for u,n,r in sides:put(13,Z*49+r*n,u,-n,n)
for i,n,w in [(14,3,8),(15,1,8.3)]:
    p=U([arch(j*w,0,w,10)-arch(j*w,2.2,3.6,5.6) for j in range(-(n//2),n//2+1)])
    part(i,'Три арки' if n==3 else 'Одна арка',p)
for u,n,r in sides:put(14,Z*52+(r+9)*n,u,Z)
for u,n,r in sides:
    for s in S:put(15,Z*52+(r+4.65)*n+12*s*u,-s*n,Z)

small=sym([(1.5,108),(15.25,75),(12,73),(1,98)])
part(16,'Малая арка',small,[star(0,103,2.6)])
for s in S:put(16,31*X*s,Y*s,Z,X*s)
def scales(p):
    x,y,w,h=p.bounds
    # Ряды чешуек касаются в нижних точках.
    return [L(arc(i*5+2.5*(j%2),j*2.5,2.5,180,360,8)) for i in range(int(x/5)-2,int(w/5)+2) for j in range(int(y/2.5)-1,int(h/2.5)+2)]
q=knee-16.25
big=P([(-30,0),(-q,0),(-1.5-3*b,35.75),(1.5+3*b,35.75),(q,0),(30,0),(30,78),(-30,78)])
part(17,'Большой скат',big,scales(big))
for s in S:put(17,31.5*X*s+75*Z,Y*s,-a*X*s+b*Z,b*X*s+a*Z)
eave=B(0,0,30-q,27)
part(18,'Свес',eave,scales(eave))
for s in S:
    for t in [-30,q]:put(18,(ex-1.8)*X*s+(ez-2.4)*Z+t*Y*s,Y*s,-.8*X*s+.6*Z,.6*X*s+.8*Z)
# Боковая крыша. Четыре ската двух зеркальных типов.
for i,hand in [(19,1),(20,-1)]:
    p=P([(hand*x,z) for x,z in [(knee,0),(38,0),(52,35.75),(knee-13.75,35.75)]])
    p-=circle(hand*47.2,22,3.6,28)
    part(i,'Крыло '+('А' if hand==1 else 'Б'),p,scales(p))
    for s in S:
        t=-hand*s
        put(i,15.25*Y*t+75*Z,-X*t,-a*Y*t+b*Z,X*s)
horn=P([(20.52,108),(51,108),(53,105),(56,105),(56,109),(53,112),(34,112),(27,113),(22,115),(20.52,115)])
horn|=circle(54,106,2.8,24)
part(21,'Боковой конёк',horn)
for s in S:put(21,1.5*s*Y,s*X,Z,Z)
ridge=sym([(0.5,158),(3,157),(5,154),(9,154.5),(13,153),(21,152),(25,154),(30,152),(30,147)])
part(22,'Верхний конёк',ridge,[star(0,153,3.9),L([(-28,149),(28,149)])])
put(22,-1.5*X,Y,Z)
def curve(start,*sets):
    pts=[start]
    for c,d,end in sets:
        f=np.array([pts[-1],c,d,end])
        for t in np.linspace(0,1,16)[1:]:
            pts.append(tuple(np.array([(1-t)**3,3*(1-t)**2*t,3*(1-t)*t*t,t**3])@f))
    return pts
edge=curve((0,161),((4,140),(17,117),(27,86)),((32,69),(43,63),(55,57)))
edge[0]=(.01,161)
ribbon=L(edge).buffer(2.7,quad_segs=5)
half=ribbon|circle(3,153,3.3,20)|circle(4.5,154.5,2,20)
half|=L(curve((21,90),((20,85),(13,85),(12,89)))).buffer(1.7)
half|=circle(12,89,2.2,20)
orn=(half|scale(half,-1,1,origin=(0,0))|circle(0,163,3,24)) & B(-57,45,57,166)
orn|=L(arc(0,70,21,5,175,36)).buffer(2)
orn|=B(-2,90,2,97)|circle(0,108,15.4)
orn|=sym([(0.3,134),(3,129),(2,127),(5,127),(4,124),(1.8,121)])
orn-=circle(0,108,11.4)
part(23,'Резной фронтон',orn,[circle(0,108,13.3).boundary,star(0,127,2.5),L(edge),L([(-x,y) for x,y in edge])]+[L([(r*math.cos(t),108+r*math.sin(t)) for r in (11.4,15.4)]) for t in np.arange(4)*math.pi/2])
for s in S:put(23,-30*s*Y,s*X,Z,-s*Y)
part(90,'Пробная пластина',B(-25,-9,25,9)-slot(-12,0)-slot(9,0,12))
part(91,'Пробные шипы',B(-10,0,10,14)|tabs([0],0)|scale(tabs([0],14,12),1,-1,origin=(0,14)))
def rings(p):return [np.array(a.coords)[:-1] for a in [p.exterior,*p.interiors]]
def sweep(p,vec):
    dx,dy=vec
    shapes=[p,translate(p,dx,dy)]
    for r in rings(p):
        for a,b in zip(r,np.roll(r,-1,axis=0)):
            strip=P([a,b,b+vec,a+vec])
            if strip.area>1e-8:shapes.append(strip)
    return U(shapes)
def solid(p,t=3):return m.CrossSection(rings(sh.orient_polygons(p))).extrude(t)
def check():
    prev=[]
    tunnels=[]
    contacts=[]
    for j,(i,o,F,d) in enumerate(items):
        p=shapes[i][1]
        matrix=np.column_stack([F,o])
        obj=solid(p).transform(matrix)
        local=F.T@d
        assert abs(obj.volume()-p.area*3)<1e-3
        if abs(local[2])<1e-8:
            tunnel=solid(sweep(p,local[:2]*250)).transform(matrix)
        else:
            assert abs(local[2]-1)<1e-8
            tunnel=solid(p,253).transform(matrix)
        assert tunnel.volume()>=obj.volume()
        faces=[]
        for l,other in enumerate(prev):
            vol=(other^tunnel).volume()
            if vol>1e-4:raise ValueError((i,j,items[l][0],l,vol,(other^obj).volume()))
            # Измеряем площадь контакта при сближении на 0,001 мм по трём осям.
            if obj.min_gap(other,.003)<.001:
                area=max((obj.translate(ax*s*.001)^other).volume()*1000 for ax in [X,Y,Z] for s in S)
                if area>1:faces.append([l,round(area,1)])
        assert j==0 or faces,(j,i,'оторванная деталь')
        for l,prior in enumerate(tunnels):
            if items[l][0]==i:
                assert (prior^obj).volume()<1e-4,(i,j,l)
        tunnels.append(tunnel)
        prev.append(obj)
        contacts.append(faces)
    bbs=np.array([v.bounding_box() for v in prev])
    dims=bbs[:,3:].max(axis=0)-bbs[:,:3].min(axis=0)
    assert np.allclose(dims,[114,85,166]),dims
    print('Деталей',len(items),'пар',len(items)*(len(items)-1)//2,'размеры',dims)
    return contacts
def arr(x):return np.round(x,9).tolist()
def export(contacts):
    data=dict(engineVersion='windrose-1.1.0',units='mm',parts=[])
    render={}
    for i,(name,p,e) in shapes.items():
        render[i]=dict(name=name,rings=[arr(a) for a in rings(p)],tri=[arr(rings(t)[0]) for t in sh.constrained_delaunay_triangles(p).geoms],etch=[arr(l.coords) for l in e])
    instances=[]
    counts={}
    for j,(i,o,F,d) in enumerate(items+[(90,0*X,np.eye(3),Z),(91,0*X,np.eye(3),Z)]):
        counts[i]=counts.get(i,0)+1
        name,p,e=shapes[i]
        x,y,r,t=p.bounds
        u,v,n=F.T
        r=round(r-x,6)+x
        y=t-round(t-y,6)
        def flat(ring):return np.round((np.asarray(ring)-[x,t])*[1,-1],6).tolist()
        rs=[flat(a) for a in rings(p)]
        id=f'{i:02d}.{counts[i]}'
        data['parts'].append(dict(id=id,name=name,width=r-x,height=t-y,thickness=3,frame=dict(origin=arr(o+x*u+t*v+3*n),u=arr(u),v=arr(-v),n=arr(-n)),outline=rs[0],holes=rs[1:],etch=[flat(l.coords) for l in e],out=arr(d)))
        if i<90:instances.append(dict(i=i,id=id,o=arr(o),axes=arr(F.T),d=arr(d),contacts=contacts[j]))
    print('Вершин',sum(len(a) for part in data['parts'] for a in [part['outline'],*part['holes']]))
    def dump(f,d):f.write_text(json.dumps(d,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    dump(tmp/'render.json',dict(shapes=render,items=instances))
    data['samples']=data['parts'][-2:]
    data['parts']=data['parts'][:-2]
    dump(out/'geometry.json',data)
if __name__=='__main__':export(check())
