from model import *
import gzip,base64,hashlib
def read(n):return json.loads((out/n).read_text('utf8'))
def module(n,d):
    b=gzip.compress(json.dumps(d,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)
    Path('studio/'+n+'.js').write_text('export default "'+base64.b64encode(b).decode()+'"',encoding='ascii')
model=read('geometry.json')
offsets=[{} for _ in range(31)]
for a in model['parts']+model['samples']:
    if not a['id'].endswith('.1'):continue
    p=P(a['outline'],a['holes'])
    for n in range(1,31):
        q=p.buffer(n/200,join_style=2,mitre_limit=2)
        assert q.geom_type=='Polygon' and (len(q.interiors)==len(p.interiors) or (a['id']=='23.1' and len(q.interiors)==len(p.interiors)+2)),(a['id'],n,[P(h).area for h in q.interiors])
        l,t,r,b=q.bounds
        outer,*holes=[np.round(v-[l,t],6).tolist() for v in rings(q)]
        offsets[n][a['id'][:2]]=dict(dx=l,dy=t,width=round(r-l,6),height=round(b-t,6),outline=outer,holes=holes)
module('rose-data',dict(model=model,offsets=offsets,layout=read('layout.json'),sample=read('sample.json'),html=(out/'Модель.html').read_text('utf8'),list=(out/'Детали.txt').read_text('utf8')))
# Общие объекты двух PDF храним один раз, исходные байты восстанавливаются полностью.
chunks={};docs=[]
import re
for name in ['Роза ветров — сборка','Роза ветров']:
    ids=[]
    for b in re.split(rb'(?<=endobj\n)',Path('output/pdf/'+name+'.pdf').read_bytes()):
        key=hashlib.sha256(b).hexdigest()
        chunks[key]=base64.b64encode(b).decode()
        ids.append(key)
    docs.append(ids)
module('rose-docs',dict(chunks=chunks,docs=docs))
from PIL import Image
rgb=np.asarray(Image.open(out/'Домик.png').convert('RGB'),dtype=np.float32)
# У светлой фанеры синий канал не выше 182. Восстанавливаем прозрачность сглаженных краёв на белом фоне.
alpha=np.clip((255-rgb[:,:,2])/73,0,1)
unmatted=255-(255-rgb)/np.where(alpha>0,alpha,1)[:,:,None]
rgba=np.dstack((np.clip(unmatted,0,255),alpha*255)).round().astype(np.uint8)
Image.fromarray(rgba).resize((142,164),Image.Resampling.LANCZOS).save(tmp/'thumb.png')
Path('studio/rose-thumb.js').write_text('export default "data:image/png;base64,'+base64.b64encode((tmp/'thumb.png').read_bytes()).decode()+'"')
script=(out/'Модель.html').read_text('utf8').split('<script>')[1].split('</script>')[0]
Path('studio/rose-view.js').write_text('export function init(window){ const {step,size,all,side,front,pull,nameplate,cv}=window;\n'+script+'\n}',encoding='utf8')
