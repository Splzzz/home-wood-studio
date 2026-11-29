/** Free assemblies use the minimum world corner for placement in all three planes. */
export const PANEL_VERSION = '2.0.0';
const planes = {
  XY: {u:[1,0,0], v:[0,1,0], n:[0,0,1]},
  XZ: {u:[1,0,0], v:[0,0,1], n:[0,-1,0]},
  YZ: {u:[0,1,0], v:[0,0,1], n:[1,0,0]},
};
const EPS = 1e-7;
const between = (x,min,max) => Number.isFinite(x) && x>=min && x<=max;
const exactKeys = (value,keys) => value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
function requireValue(ok,message) { if (!ok) throw new RangeError(message); }

export function buildPanelModel(source={panels:[],joints:[]}) {
  requireValue(exactKeys(source,['panels','joints']) && Array.isArray(source.panels) && source.panels.length<=100
    && Array.isArray(source.joints) && source.joints.length<=4950,'Проверьте список панелей и стыков (до 100 панелей).');
  const boxes=new Map();
  const parts=source.panels.map(panel=>{
    requireValue(exactKeys(panel,['id','name','width','height','thickness','plane','x','y','z']), 'Проверьте поля панели.');
    const {id,name,width,height,thickness,plane,x,y,z}=panel;
    requireValue(typeof id==='string' && /^[a-z][a-z0-9-]{0,47}$/.test(id) && !boxes.has(id),'Панелям нужны уникальные ID.');
    requireValue(typeof name==='string' && name.trim() && name.length<=100 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name),'Введите название панели длиной до 100 символов без управляющих знаков.');
    requireValue(between(width,1,2400) && between(height,1,2400) && between(thickness,1,25),'Стороны панели должны быть от 1 до 2400 мм, толщина — от 1 до 25 мм.');
    requireValue(typeof plane==='string' && Object.hasOwn(planes,plane) && [x,y,z].every(v=>between(v,-5000,5000)), 'Выберите плоскость и задайте координаты от −5000 до 5000 мм.');
    const min=[x,y,z], {u,v,n}=planes[plane];
    const max=min.map((p,i)=>p+u[i]*width+v[i]*height+Math.abs(n[i])*thickness);
    boxes.set(id,{min,max});
    const origin=min.map((p,i)=>p-Math.min(0,n[i])*thickness);
    return {id,name,width,height,thickness,frame:{origin,u:[...u],v:[...v],n:[...n]},outline:[[0,0],[width,0],[width,height],[0,height]],holes:[]};
  });
  const contacts=new Set();
  const pairKey=(a,b)=>[a,b].sort().join(':');
  for (const [i,a] of parts.entries()) {
    for (const b of parts.slice(i+1)) {
      const first=boxes.get(a.id), second=boxes.get(b.id);
      const overlap=first.max.map((v,k)=>Math.min(v,second.max[k])-Math.max(first.min[k],second.min[k]));
      requireValue(!overlap.every(v=>v>EPS),'Пересекаются панели «'+a.name+'» и «'+b.name+'». Проверьте размеры и координаты.');
      if (overlap.every(v=>v>=-EPS) && overlap.filter(v=>v>EPS).length===2) contacts.add(pairKey(a.id,b.id));
    }
  }
  const used=new Set();
  for (const joint of source.joints) {
    requireValue(Array.isArray(joint) && joint.length===2 && joint.every(id=>boxes.has(id)), 'Стык ссылается на отсутствующую панель.');
    const key=pairKey(...joint);
    requireValue(contacts.has(key), 'Для стыка панели должны соприкасаться гранями. Измените положение или снимите отметку стыка.');
    requireValue(!used.has(key),'Один и тот же стык задан дважды.');
    used.add(key);
  }
  const bounds=[...boxes.values()];
  const [width,depth,height]=[0,1,2].map(i=>bounds.length?Math.max(...bounds.map(b=>b.max[i]))-Math.min(...bounds.map(b=>b.min[i])):0);
  const thicknesses=new Set(parts.map(p=>p.thickness));
  const thickness=thicknesses.size===1?parts[0].thickness:null;
  return {templateId:'free',engineVersion:PANEL_VERSION,projectVersion:2,units:'mm',source:structuredClone(source),
    params:{width,depth,height,thickness},parts};
}
