import {insertSlidingRail,lidFrame,SLIDING_LID_PLAY,slidingLidTabs,slidingSlotEdges,slidingTopTeeth,toWorld,validateGeometry} from './engine.js';

/** Free assemblies use the minimum world corner for placement in all three planes. */
export const LEGACY_PANEL_VERSION = '2.0.0';
export const PANEL_VERSION = '2.1.0';
export const CORNER_PANEL_VERSION = '2.2.0';
export const EDGE_PANEL_VERSION = '2.3.0';
export const LID_PANEL_VERSION = '2.4.0';
export const LID_MECHANISMS_VERSION = '2.5.0';
export const BODY_LID_VERSION = '2.6.0';
export const SLOTTED_BODY_LID_VERSION = '2.7.0';
export const ADJUSTABLE_HINGES_VERSION = '2.8.0';
export const MIRRORED_HINGES_VERSION = '2.9.0';
export const CLEARANCE_HINGES_VERSION = '2.10.0';
export const INSERTED_RAIL_PANEL_VERSION = '2.11.0';
export const PANEL_VERSIONS = Object.freeze([LEGACY_PANEL_VERSION,PANEL_VERSION,CORNER_PANEL_VERSION,EDGE_PANEL_VERSION,LID_PANEL_VERSION,LID_MECHANISMS_VERSION,BODY_LID_VERSION,SLOTTED_BODY_LID_VERSION,ADJUSTABLE_HINGES_VERSION,MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION,INSERTED_RAIL_PANEL_VERSION]);
const planes = {
  XY: {u:[1,0,0], v:[0,1,0], n:[0,0,1]},
  XZ: {u:[1,0,0], v:[0,0,1], n:[0,-1,0]},
  YZ: {u:[0,1,0], v:[0,0,1], n:[1,0,0]},
};
export const PANEL_EPSILON = 1e-7;
const EPS = PANEL_EPSILON;
const CUT_CLEARANCE = 1e-6;
export const PANEL_AXES = ['x','y','z'];
const between = (x,min,max) => Number.isFinite(x) && x>=min && x<=max;
const exactKeys = (value,keys) => value && typeof value==='object' && !Array.isArray(value)
  && Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
function requireValue(ok,message) { if (!ok) throw new RangeError(message); }

export const jointPanels = joint => Array.isArray(joint) ? joint : [joint.tab,joint.slot];
export const panelPairKey = (a,b) => [a,b].sort().join(':');
export const thicknessAxis = panel => planes[panel.plane].n.findIndex(Boolean);

export function panelBox(panel) {
  const {u,v,n}=planes[panel.plane];
  const min=PANEL_AXES.map(axis=>panel[axis]);
  return {min,max:min.map((p,i)=>p+u[i]*panel.width+v[i]*panel.height+Math.abs(n[i])*panel.thickness)};
}

/** Nominal rectangular space with a floor and four continuous walls. */
export function panelInterior({source,parts}) {
  const boxes=source.panels.map(panel=>({...panelBox(panel),axis:thicknessAxis(panel)}));
  const covers=(box,axis,lo,hi)=>box.min[axis]<=lo+EPS && box.max[axis]>=hi-EPS;
  const floors=boxes.filter(box=>box.axis===2).sort((a,b)=>a.max[2]-b.max[2]);
  for (const floor of floors) {
    const z=floor.max[2];
    const walls=[0,1].map(axis=>boxes.filter(box=>box.axis===axis &&
      box.min[2]<=z+EPS && box.max[2]>z+EPS &&
      box.min[axis]<=floor.max[axis]+EPS && box.max[axis]>=floor.min[axis]-EPS));
    if (walls.some(pair=>pair.length<2)) continue;
    const near=walls.map((pair,axis)=>pair.reduce((a,b)=>a.max[axis]<=b.max[axis]?a:b));
    const far=walls.map((pair,axis)=>pair.reduce((a,b)=>a.min[axis]>=b.min[axis]?a:b));
    const min=near.map((wall,axis)=>wall.max[axis]);
    const max=far.map((wall,axis)=>wall.min[axis]);
    if (!min.every((lo,axis)=>max[axis]>lo+EPS && covers(floor,axis,lo,max[axis]) &&
      [near[1-axis],far[1-axis]].every(wall=>covers(wall,axis,lo,max[axis])))) continue;
    const lid=parts.find(part=>part.id==='case-lid');
    const top=Math.min(...[...near,...far].map(wall=>wall.max[2]),lid?.frame.origin[2]??Infinity);
    if (top>z+EPS) return [max[0]-min[0],max[1]-min[1],top-z];
  }
  return null;
}

const worldCorners=part=>part.outline.flatMap(point=>[toWorld(part.frame,point),toWorld(part.frame,point,part.thickness)]);
const partFrame=(plane,origin)=>{
  const {u,v,n}=planes[plane];
  return {origin,u:[...u],v:[...v],n:[...n]};
};

function intersection(a,b) {
  return {min:a.min.map((v,i)=>Math.max(v,b.min[i])),max:a.max.map((v,i)=>Math.min(v,b.max[i]))};
}

function hasVolume(box) {
  return box.min.every((v,i)=>box.max[i]-v>EPS);
}

export function panelContact(a,b,first=panelBox(a),second=panelBox(b)) {
  const area=intersection(first,second);
  const lengths=area.max.map((v,i)=>v-area.min[i]);
  if (lengths.some(v=>v < -EPS) || lengths.filter(v=>v>EPS).length!==2) return null;
  const axis=lengths.findIndex(v=>v<=EPS);
  const side=Math.abs(first.max[axis]-second.min[axis])<=EPS?1:-1;
  return {axis,side,area};
}

export function throughContact(a,b,contact=panelContact(a,b)) {
  return contact && thicknessAxis(a)!==contact.axis && thicknessAxis(b)===contact.axis ? contact : null;
}

export function throughContacts(panels,id) {
  const pairs=[];
  for (const [i,a] of panels.entries()) for (const b of panels.slice(i+1)) {
    if (id && a.id!==id && b.id!==id) continue;
    const ab=throughContact(a,b);
    const ba=ab?null:throughContact(b,a);
    if (ab||ba) pairs.push(ab?{tab:a.id,slot:b.id,...ab}:{tab:b.id,slot:a.id,...ba});
  }
  return pairs;
}

export function edgeContact(a,b) {
  const axis=thicknessAxis(b), other=thicknessAxis(a);
  if (axis===other) return null;
  const first=panelBox(a),second=panelBox(b),area=intersection(first,second);
  const along=3-axis-other;
  if (area.max[along]-area.min[along]<=EPS) return null;
  const direction=i=>Math.abs(first.max[i]-second.min[i])<=EPS?1:
    Math.abs(first.min[i]-second.max[i])<=EPS?-1:0;
  const side=direction(axis),edgeSide=-direction(other);
  return side&&edgeSide?{axis,side,edgeSide,along,area}:null;
}

export function jointContacts(panels) {
  const pairs=throughContacts(panels);
  for (const [i,a] of panels.entries()) for (const b of panels.slice(i+1)) {
    const edge=edgeContact(a,b);
    if (edge) pairs.push({tab:a.id,slot:b.id,...edge,edge:true});
  }
  return pairs;
}

function jointOptions(pair,byId) {
  const a=byId.get(pair.tab), b=byId.get(pair.slot);
  const along=pair.along??3-pair.axis-thicknessAxis(a);
  const span=pair.area.max[along]-pair.area.min[along];
  const minimum=Math.min(a.thickness,b.thickness);
  const clearance=pair.edge?minimum:minimum/2;
  const directions=pair.edge?[pair,{tab:b.id,slot:a.id,...edgeContact(b,a)}]:[pair];
  const options=[];
  for (const count of [2,3,4,5,6,7,8]) {
    const maxWidth=Math.floor((span-(count+1)*clearance)/count*100)/100;
    if (maxWidth<minimum) continue;
    const preferred=Math.min(maxWidth,Math.max(12,minimum));
    const widths=new Set([preferred,Math.min(maxWidth,minimum*1.5),minimum,maxWidth]);
    for (const width of widths) for (const {tab,slot,axis,side,edgeSide:edge} of directions) {
      const edgeSide=edge??cornerSide(a,b);
      const type=pair.edge?'edge-teeth':edgeSide?'corner-teeth':'through-tabs';
      options.push({type,tab,slot,axis,side,count,width,...(edgeSide?{edgeSide}:{})});
    }
  }
  return options;
}

export async function connectPanelJoints(model,isActive=()=>true) {
  const {source}=model;
  const byId=new Map(source.panels.map(panel=>[panel.id,panel]));
  const key=joint=>panelPairKey(...jointPanels(joint));
  const existing=new Map(source.joints.filter(joint=>!Array.isArray(joint)).map(joint=>[key(joint),joint]));
  const contacts=jointContacts(source.panels).map(pair=>{
    const id=key(pair);
    const previous=existing.get(id);
    const options=jointOptions(pair,byId);
    return {pair,id,previous,options};
  });
  const pending=contacts.filter(contact=>!contact.previous).sort((a,b)=>a.options.length-b.options.length);
  if (!pending.length) return model;
  const blocked=pending.find(contact=>!contact.options.length);
  const describe=({pair})=>byId.get(pair.tab).name+' / '+byId.get(pair.slot).name;
  if (blocked) throw new RangeError('Для пары «'+describe(blocked)+'» не хватает места для двух шипов с запасом материала.');
  const replaceable=new Set(contacts.map(contact=>contact.id));
  const other=source.joints.filter(joint=>!replaceable.has(key(joint)));
  const pendingKeys=new Set(pending.map(contact=>contact.id));
  const version=PANEL_VERSIONS.indexOf(model.engineVersion)>=PANEL_VERSIONS.indexOf(EDGE_PANEL_VERSION)
    ?model.engineVersion:pending.some(({pair})=>pair.edge)?EDGE_PANEL_VERSION:
      pending.some(({options})=>options[0].type==='corner-teeth')?CORNER_PANEL_VERSION:PANEL_VERSION;
  let failed=pending[0];
  async function search(entries,initial) {
    let attempts=0;
    const limit=entries.length+600;
    const joints=[...initial];
    async function visit(index) {
      const contact=entries[index];
      for (const option of contact.options) {
        if (attempts>=limit || !isActive()) return null;
        if (attempts++%8===0) await new Promise(resolve=>setTimeout(resolve,0));
        if (!isActive()) return null;
        let result;
        joints.push(option);
        try {result=buildPanelModel({...source,joints},version);}
        catch (error) {
          if (!(error instanceof RangeError)) throw error;
          failed=contact;
        }
        if (result) {
          if (index===entries.length-1) return result;
          const complete=await visit(index+1);
          if (complete) return complete;
        }
        joints.pop();
      }
      return null;
    }
    return visit(0);
  }
  const fixed=await search(pending,source.joints.filter(joint=>!pendingKeys.has(key(joint))));
  if (fixed || !isActive()) return fixed;
  const adjustable=contacts.filter(contact=>contact.previous).map(contact=>({...contact,options:[contact.previous,...contact.options]}));
  if (adjustable.length) {
    const rebuilt=await search([...pending,...adjustable],other);
    if (rebuilt || !isActive()) return rebuilt;
  }
  throw new RangeError('Не удалось подобрать все стыки без конфликта. Проверьте контакт «'+describe(failed)+'» и соседние вырезы.');
}

export function keepContactMarks(panels,joints) {
  const byId=new Map(panels.map(panel=>[panel.id,panel]));
  return joints.filter(joint=>!Array.isArray(joint)||panelContact(...joint.map(id=>byId.get(id))));
}

function putTabs(part,tabs) {
  const ring=part.outline.flatMap((start,i,corners)=>{
    const end=corners[(i+1)%corners.length];
    const axis=start[0]===end[0]?1:0, normal=1-axis;
    const direction=Math.sign(end[axis]-start[axis]);
    const side=start[normal]===0?-1:1;
    const edge=tabs.filter(tab=>tab.normal===normal && tab.side===side).sort((a,b)=>direction*(a.low-b.low));
    const points=[start];
    const point=(along,depth)=>{
      const p=[...start];
      p[axis]=along;p[normal]+=side*depth;
      return p;
    };
    for (const tab of edge) {
      const [a,b]=direction===1?[tab.low,tab.high]:[tab.high,tab.low];
      points.push(point(a,0),point(a,tab.depth),point(b,tab.depth),point(b,0));
    }
    return points;
  });
  const min=[0,1].map(i=>Math.min(...ring.map(p=>p[i])));
  part.outline=ring.map(p=>p.map((v,i)=>v-min[i]));
  part.holes=part.holes.map(hole=>hole.map(p=>p.map((v,i)=>v-min[i])));
  part.width=Math.max(...part.outline.map(p=>p[0]));
  part.height=Math.max(...part.outline.map(p=>p[1]));
  const {frame}=part;
  frame.origin=frame.origin.map((v,i)=>v+frame.u[i]*min[0]+frame.v[i]*min[1]);
}

export function cornerSide(tab,slot) {
  const axis=thicknessAxis(tab), a=panelBox(tab), b=panelBox(slot);
  if (a.min[axis]<b.min[axis]-EPS || a.max[axis]>b.max[axis]+EPS) return 0;
  if (Math.abs(a.min[axis]-b.min[axis])<=EPS && a.max[axis]<b.max[axis]-CUT_CLEARANCE) return -1;
  if (Math.abs(a.max[axis]-b.max[axis])<=EPS && a.min[axis]>b.min[axis]+CUT_CLEARANCE) return 1;
  return 0;
}

function cutJoint(joint,panels,boxes,parts,tabs,slots,solids) {
  const a=panels.get(joint.tab), b=panels.get(joint.slot);
  requireValue(a && b && a!==b,'Стык ссылается на отсутствующую панель.');
  const tab=parts.get(a.id), slot=parts.get(b.id);
  const tabLabel='Деталь «'+a.name+'»';
  const slotLabel='Деталь «'+b.name+'»';
  requireValue(Number.isInteger(joint.count) && between(joint.count,1,20) && between(joint.width,.1,2400),
    tabLabel+': задайте от 1 до 20 шипов шириной от 0,1 до 2400 мм.');
  const first=boxes.get(a.id),second=boxes.get(b.id);
  if (joint.type==='edge-teeth') {
    const contact=edgeContact(a,b);
    requireValue(contact && contact.axis===joint.axis && contact.side===joint.side && contact.edgeSide===joint.edgeSide,
      tabLabel+': для зубцов детали должны сохранять общую кромку.');
    const {axis,side,edgeSide,along,area}=contact;
    const span=area.max[along]-area.min[along],gap=(span-joint.count*joint.width)/(joint.count+1);
    requireValue(gap>2*CUT_CLEARANCE,tabLabel+': зубцы не помещаются на общей кромке.');
    const other=thicknessAxis(a);
    const add=(part,box,normal,sign,depth,low,high)=>{
      const local=part.frame.u[normal]?0:1;
      const shapes=tabs.get(part.id);
      const from=low-box.min[along],to=high-box.min[along];
      requireValue(shapes.every(t=>t.normal!==local || t.side!==sign || t.low-to>CUT_CLEARANCE || from-t.high>CUT_CLEARANCE),
        'Деталь «'+part.name+'»: зубец пересекает другой участок кромки.');
      shapes.push({normal:local,side:sign,low:from,high:to,depth});
      const volume={min:[...area.min],max:[...area.max]};
      volume.min[axis]=second.min[axis];volume.max[axis]=second.max[axis];
      volume.min[other]=first.min[other];volume.max[other]=first.max[other];
      volume.min[along]=low;volume.max[along]=high;
      solids.get(part.id).push(volume);
    };
    let previous=area.min[along]+gap/2;
    for (let i=0;i<joint.count;i++) {
      const start=area.min[along]+gap+i*(gap+joint.width);
      add(slot,second,other,edgeSide,a.thickness,previous,start);
      previous=start+joint.width;
      add(tab,first,axis,side,b.thickness,start,previous);
    }
    add(slot,second,other,edgeSide,a.thickness,previous,area.max[along]-gap/2);
    return 4*(2*joint.count+1);
  }
  const contact=throughContact(a,b,panelContact(a,b,first,second));
  requireValue(contact && contact.axis===joint.axis && contact.side===joint.side,
    tabLabel+': торец должен сохранять контакт с пластью детали «'+b.name+'».');
  const {axis,side,area}=contact;
  const thickness=thicknessAxis(a);
  const corner=joint.type==='corner-teeth';
  const edgeSide=corner?cornerSide(a,b):0;
  requireValue(!corner || edgeSide===joint.edgeSide && edgeSide!==0,
    slotLabel+': для угловых зубцов торец должен точно совпадать с кромкой.');
  const along=[0,1,2].find(i=>i!==axis && i!==thickness);
  const span=area.max[along]-area.min[along];
  const gap=(span-joint.count*joint.width)/(joint.count+1);
  requireValue(gap>CUT_CLEARANCE,tabLabel+': шипы не помещаются на общей площадке контакта. Уменьшите число или ширину.');
  requireValue(slots.get(b.id).length+joint.count<=100,slotLabel+': допустимо до 100 пазов.');
  requireValue(4+4*(tabs.get(a.id).length+joint.count)<=1000,tabLabel+': внешний контур превышает 1000 вершин.');
  const normal=tab.frame.u[axis]?0:1;
  for (let i=0;i<joint.count;i++) {
    const start=area.min[along]+gap+i*(gap+joint.width);
    const end=start+joint.width;
    const cut={min:[...second.min],max:[...second.max]};
    cut.min[along]=start;cut.max[along]=end;
    cut.min[thickness]=first.min[thickness];cut.max[thickness]=first.max[thickness];
    requireValue((corner?[along]:[along,thickness]).every(k=>cut.min[k]-second.min[k]>CUT_CLEARANCE && second.max[k]-cut.max[k]>CUT_CLEARANCE),
      slotLabel+': паз выходит за контур или касается кромки. Сдвиньте деталь «'+a.name+'» вдоль пласти дальше от кромки.');
    requireValue(slots.get(b.id).every(other=>{
      const overlap=intersection(cut,other);
      return overlap.min.some((v,k)=>v-overlap.max[k]>CUT_CLEARANCE);
    }),slotLabel+': паз пересекает другой вырез или касается его.');
    const low=start-first.min[along],high=end-first.min[along];
    requireValue(tabs.get(a.id).every(t=>t.normal!==normal || t.side!==side || t.low-high>CUT_CLEARANCE || low-t.high>CUT_CLEARANCE),
      tabLabel+': шипы на одном торце пересекаются или касаются.');
    tabs.get(a.id).push({normal,side,low,high,depth:b.thickness});
    slots.get(b.id).push(cut);
    solids.get(a.id).push(cut);
    if (corner) {
      tabs.get(b.id).push({normal:slot.frame.u[thickness]?0:1,side:edgeSide,
        low:start-second.min[along],high:end-second.min[along],depth:-a.thickness});
    } else {
      const [u,v]=[slot.frame.u,slot.frame.v].map(vector=>vector.findIndex(Boolean));
      const [x,y]=[cut.min[u]-second.min[u],cut.min[v]-second.min[v]];
      const [X,Y]=[cut.max[u]-second.min[u],cut.max[v]-second.min[v]];
      slot.holes.push([[x,y],[X,y],[X,Y],[x,Y]]);
    }
  }
  return joint.count*8;
}

// Subtract rectangular voids from a positive-volume intersection. The remaining
// boxes partition the material, including collisions partly inside a slot.
function materialOverlap(a,b,voids) {
  const shared=intersection(a,b);
  if (!hasVolume(shared)) return false;
  let remaining=[shared];
  for (const hole of voids) {
    remaining=remaining.flatMap(box=>{
      const cut=intersection(box,hole);
      if (!hasVolume(cut)) return [box];
      const pieces=[];
      const core={min:[...box.min],max:[...box.max]};
      for (const i of [0,1,2]) {
        if (cut.min[i]-core.min[i]>EPS) {
          const max=[...core.max];max[i]=cut.min[i];
          pieces.push({min:[...core.min],max});
        }
        if (core.max[i]-cut.max[i]>EPS) {
          const min=[...core.min];min[i]=cut.max[i];
          pieces.push({min,max:[...core.max]});
        }
        core.min[i]=cut.min[i];core.max[i]=cut.max[i];
      }
      return pieces;
    });
    if (!remaining.length) return false;
  }
  return true;
}

function lidPanels(panels,lid) {
  requireValue(exactKeys(lid,['type','thickness']) && ['hinged','sliding'].includes(lid.type)
    && between(lid.thickness,1,25),'Выберите тип крышки и задайте толщину от 1 до 25 мм.');
  requireValue(panels.length>0,'Сначала добавьте панели корпуса.');
  const boxes=panels.map(panelBox);
  const [x,y]=[0,1].map(axis=>Math.min(...boxes.map(box=>box.min[axis])));
  const [right,back,z]=[0,1,2].map(axis=>Math.max(...boxes.map(box=>box.max[axis])));
  const width=right-x, depth=back-y, t=lid.thickness;
  const panel=(id,name,plane,x,y,z,width,height)=>({id,name,plane,x,y,z,width,height,thickness:t});
  const parts=[panel('case-lid','Крышка','XY',x,y,z,width,depth)];
  if (lid.type==='sliding') {
    const gap=.5;
    requireValue(width>2*t,'Для сдвижной крышки ширина корпуса должна быть больше двух толщин крышки.');
    for (const [side,name,railX,lipX] of [
      ['left','левая',x-t,x-t],
      ['right','правая',right,right-t],
    ]) {
      parts.push(panel('case-rail-'+side,'Направляющая · '+name,'YZ',railX,y,z-t,depth,2*t+gap));
      parts.push(panel('case-lip-'+side,'Верхняя планка · '+name,'XY',lipX,y,z+t+gap,2*t,depth));
    }
    // Narrow the moving panel to leave a running clearance at both mounting strips.
    parts[0].x+=gap;
    parts[0].width-=2*gap;
  }
  return parts;
}

const leafId=i=>i===0?'case-lid':'case-lid-'+(i+1);

function hingedLeaves(x,y,z,width,depth,{thickness:t,count,mount}) {
  const gap=count>1?.5:0;
  const span=(width-gap*(count-1))/count;
  const pivoted=mount==='pivots';
  requireValue(span>=(pivoted?3*t:1) && depth>(pivoted?2*t:1),
    'Увеличьте корпус, уменьшите число створок или выберите меньшую толщину.');
  return Array.from({length:count},(_,i)=>{
    const lidX=x+i*(span+gap), id=leafId(i);
    const name=count===1?'Крышка':'Створка '+(i+1);
    const leaf={id,name,width:span,height:depth,thickness:t,frame:partFrame('XY',[lidX,y,z]),
      outline:[[0,0],[span,0],[span,depth],[0,depth]],holes:[]};
    if (!pivoted) return [leaf];
    const offset=.6*t, a=offset-.35*t, b=offset+.35*t;
    const extension=t, front=extension+.1*t, rear=depth+extension-.1*t;
    leaf.frame.origin=[lidX,y-extension,z+.35*t];
    leaf.height=depth+2*extension;
    leaf.outline=[[0,front],[a,front],[a,0],[b,0],[b,front],[span,front],[span,rear],
      [b,rear],[b,leaf.height],[a,leaf.height],[a,rear],[0,rear]];
    const radius=1.25*t, axisZ=2.85*t;
    const arc=Array.from({length:13},(_,j)=>{
      const angle=Math.PI*j/12;
      return [radius*(1+Math.cos(angle)),axisZ+radius*Math.sin(angle)];
    });
    const hole=Array.from({length:32},(_,j)=>{
      const angle=Math.PI*j/16;
      return [radius+.69*t*Math.cos(angle),axisZ+.69*t*Math.sin(angle)];
    });
    const mounts=[['front','передняя',y],['back','задняя',y+depth+t]].map(([side,label,wallY])=>({
      id:id+'-'+side,name:'Опора '+(i+1)+' · '+label,width:2*radius,height:axisZ+radius,thickness:t,
      frame:partFrame('XZ',[lidX+offset-radius,wallY,z-2*t]),
      outline:[[0,0],[2*radius,0],...arc],holes:[hole],
    }));
    return [leaf,...mounts];
  }).flat();
}

function slidingFrame(x,y,z,width,depth,t) {
  const gap=.4, floor=.6*t, ceiling=floor+t+gap, top=ceiling+.65*t, stop=depth-2*t;
  requireValue(width>5*t && depth>7*t,'Для рамки увеличьте ширину и глубину корпуса или уменьшите толщину крышки.');
  const run=depth-2*t;
  const tabs=[.2,.5,.8].map(center=>[t+(center-.065)*run,t+(center+.065)*run]);
  const teeth=tabs.slice().reverse().flatMap(([a,b])=>[[b,top],[b,top+t],[a,top+t],[a,top]]);
  const rails=[['left','левая',x],['right','правая',x+width-t]].map(([side,label,railX])=>({
    id:'case-rail-'+side,name:'Пазовая направляющая · '+label,width:depth,height:top+t,thickness:t,
    frame:partFrame('YZ',[railX,y,z]),
    outline:[[0,0],[depth,0],[depth,top],...teeth,[0,top],[0,ceiling],[stop,ceiling],[stop,floor],[0,floor]],
    holes:[],
  }));
  const frame=lidFrame(width,depth,top+t,t,tabs);
  frame.id='case-lid-frame';
  frame.frame.origin=[x,y,z+top];
  const braceWidth=width-2*t;
  const brace={id:'case-frame-back',name:'Задняя опора рамки',width:braceWidth,height:top,thickness:t,
    frame:partFrame('XZ',[x+t,y+depth,z]),
    outline:[[0,0],[braceWidth,0],[braceWidth,top],[0,top]],holes:[]};
  const w=width-2*gap,d=stop-gap;
  const lid={id:'case-lid',name:'Крышка',width:w,height:d,thickness:t,frame:partFrame('XY',[x+gap,y,z+floor]),
    outline:[[0,0],[w,0],[w,d],[0,d]],holes:[]};
  return [lid,...rails,brace,frame];
}

function buildLidMechanisms(source) {
  const {panels,joints,lid}=source;
  const base=buildPanelModel({panels,joints},EDGE_PANEL_VERSION);
  requireValue(exactKeys(lid,['type','thickness','mount','count']) && between(lid.thickness,1,25) &&
    (lid.type==='hinged' && ['external','pivots'].includes(lid.mount) && Number.isInteger(lid.count) && between(lid.count,1,8) ||
      lid.type==='sliding' && ['external','frame'].includes(lid.mount) && lid.count===1),
  'Проверьте тип, крепление, толщину и число створок.');
  requireValue(panels.length>0,'Сначала добавьте панели корпуса.');
  if (lid.mount==='external' && (lid.type==='sliding' || lid.count===1)) {
    const model=buildPanelModel({panels,joints,lid:{type:lid.type,thickness:lid.thickness}},LID_PANEL_VERSION);
    return {...model,engineVersion:LID_MECHANISMS_VERSION,source:structuredClone(source)};
  }
  const corners=base.parts.flatMap(worldCorners);
  const [x,y]=[0,1].map(i=>Math.min(...corners.map(p=>p[i])));
  const [right,back,z]=[0,1,2].map(i=>Math.max(...corners.map(p=>p[i])));
  const width=right-x,depth=back-y;
  const additions=lid.type==='hinged'?hingedLeaves(x,y,z,width,depth,lid):slidingFrame(x,y,z,width,depth,lid.thickness);
  requireValue(additions.every(part=>between(part.width,1,2400)&&between(part.height,1,2400)),
    'Стороны деталей крышки должны быть от 1 до 2400 мм.');
  const parts=[...base.parts,...additions];
  requireValue(parts.length<=100,'В сборке с крышками допускается до 100 деталей.');
  const [issue]=validateGeometry({units:'mm',parts});
  requireValue(!issue,issue?.message);
  const points=[...corners,...additions.flatMap(worldCorners)];
  const [w,d,h]=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))-Math.min(...points.map(p=>p[i])));
  return {...base,engineVersion:LID_MECHANISMS_VERSION,source:structuredClone(source),parts,
    params:{width:w,depth:d,height:h,thickness:parts.every(part=>part.thickness===lid.thickness)?lid.thickness:null}};
}

// Paths are supplied from left to right in the wall's local plane.
function extendRim(part,path,trimEnds=false) {
  const [start,end]=[path[0][0],path.at(-1)[0]];
  const rim=path[0][1];
  const outline=part.outline;
  const index=outline.findIndex(([a,z],i)=>{
    const [b,w]=outline[(i+1)%outline.length];
    return Math.abs(z-rim)<EPS && Math.abs(w-rim)<EPS &&
      Math.min(a,b)<=start+EPS && Math.max(a,b)>=end-EPS;
  });
  requireValue(index>=0,'На верхней кромке детали «'+part.name+'» нет непрерывного участка для крепления.');
  const first=outline[index], last=outline[(index+1)%outline.length];
  const insertion=(first[0]<last[0]?path:path.slice().reverse())
    .filter(([a,b])=>![first,last].some(([u,v])=>Math.abs(a-u)<EPS && Math.abs(b-v)<EPS));
  part.outline=[...outline.slice(0,index+1),...insertion,...outline.slice(index+1)];
  if(trimEnds) {
    part.outline=part.outline.filter(([u,v])=>Math.abs(v-rim)>EPS ||
      !(Math.abs(u-start)<EPS && Math.abs(start)<=EPS || Math.abs(u-end)<EPS && Math.abs(end-part.width)<=EPS));
  }
  part.height=Math.max(...part.outline.map(([,v])=>v));
}

function rimIntervals(wall,z) {
  const [x,,base]=wall.frame.origin;
  return wall.outline.flatMap(([a,v],i)=>{
    const [b,w]=wall.outline[(i+1)%wall.outline.length];
    return Math.abs(base+v-z)<EPS && Math.abs(base+w-z)<EPS?[[x+Math.min(a,b),x+Math.max(a,b)]]:[];
  });
}

function hingeAxes(front,back,z,x,right,t,gap,desired,offsets,mirrored=false) {
  const clearance=1.25*t+.1;
  const backEdges=rimIntervals(back,z);
  const ranges=rimIntervals(front,z).flatMap(([a,b])=>backEdges.flatMap(([c,d])=>{
    const start=Math.max(x+.6*t,Math.max(a,c)+clearance);
    const end=Math.min(right-(mirrored?.6:2.4)*t,Math.min(b,d)-clearance);
    return end>=start?[[start,end]]:[];
  }));
  const spacing=3*t+gap;
  if(mirrored) {
    const middle=(x+right)/2, sum=x+right;
    const pairs=ranges.flatMap(([a,b])=>ranges.flatMap(([c,d])=>{
      const low=Math.max(a,sum-d),high=Math.min(b,sum-c,middle-gap/2-2.4*t);
      return low<=high?[Math.max(low,Math.min(desired[0],high))]:[];
    }));
    requireValue(pairs.length,'Для двух зеркальных створок нужна общая кромка у обеих боковин.');
    const left=pairs.reduce((best,value)=>Math.abs(value-desired[0])<Math.abs(best-desired[0])?value:best);
    const axes=[left+offsets[0],sum-left+offsets[1]];
    for(const [i,axis] of axes.entries())requireValue(ranges.some(([a,b])=>axis>=a-EPS && axis<=b+EPS),
      'Створка '+(i+1)+': смещение уводит проушину со свободной кромки. Измените смещение либо введите 0.');
    return axes;
  }
  const limit=[];
  let max=right;
  for(let i=desired.length-1;i>=0;i--) {
    max=Math.max(...ranges.filter(([a])=>a<=max).map(([,b])=>Math.min(b,max)));
    requireValue(Number.isFinite(max),'Для проушин не хватает общей кромки. Уменьшите число створок или толщину.');
    limit[i]=max;
    max-=spacing;
  }
  let min=x;
  const automatic=desired.map((preferred,i)=>{
    const candidates=ranges.flatMap(([a,b])=>{
      const low=Math.max(min,a),high=Math.min(limit[i],b);
      return low<=high+EPS?[Math.max(low,Math.min(preferred,high))]:[];
    });
    const axis=candidates.reduce((best,value)=>Math.abs(value-preferred)<Math.abs(best-preferred)?value:best,Infinity);
    min=axis+spacing;
    return axis;
  });
  const axes=automatic.map((axis,i)=>axis+offsets[i]);
  for(const [i,axis] of axes.entries()) {
    requireValue(ranges.some(([a,b])=>axis>=a-EPS && axis<=b+EPS) && (!i || axis-axes[i-1]>=spacing-EPS),
      'Створка '+(i+1)+': смещение уводит проушину со свободной кромки или сближает створки. Измените смещение либо введите 0.');
  }
  return axes;
}

function addHingeEars(front,back,z,t,axes) {
  for(const wall of [front,back]) {
    const [originX,,originZ]=wall.frame.origin, rim=z-originZ, radius=1.25*t, axisZ=rim+.85*t;
    for(const axis of axes) {
      const u=axis-originX;
      const arc=Array.from({length:13},(_,j)=>{
        const angle=Math.PI*(1-j/12);
        return [u+radius*Math.cos(angle),axisZ+radius*Math.sin(angle)];
      });
      extendRim(wall,[[u-radius,rim],...arc,[u+radius,rim]]);
      wall.holes.push(Array.from({length:32},(_,j)=>{
        const angle=Math.PI*j/16;
        return [u+.69*t*Math.cos(angle),axisZ+.69*t*Math.sin(angle)];
      }));
    }
  }
}

function bodyHinges(front,back,x,y,right,rear,z,{thickness:t,count,offsets}) {
  const lip=.75*t+.01, gap=count>1?.5:0;
  const span=(right-x-lip-gap*(count-1))/count;
  const depth=rear-y, frontInset=front.thickness+.1*t, rearInset=depth-back.thickness-.1*t;
  requireValue(span>=3*t && rearInset>frontInset,'Уменьшите число створок или толщину либо увеличьте корпус.');
  const desired=Array.from({length:count},(_,i)=>x+lip+i*(span+gap)+.6*t);
  const axes=offsets?hingeAxes(front,back,z,x,right,t,gap,desired,offsets):desired;
  addHingeEars(front,back,z,t,axes);
  return axes.map((axis,i)=>{
    const a=.25*t,b=.95*t;
    const start=axis-.6*t;
    const width=offsets?(i+1<count?axes[i+1]-.6*t-gap:right)-start:span;
    const grasp=offsets?Math.min(4,Math.max(2,t*.75)):0;
    const gripStart=Math.max(1.95*t,width-.75*t-16), gripEnd=width-.75*t;
    const grip=grasp?Array.from({length:13},(_,j)=>{
      const angle=Math.PI*j/12;
      return [(gripStart+gripEnd)/2-(gripEnd-gripStart)/2*Math.cos(angle),
        j===0||j===12?frontInset:-grasp+(frontInset+grasp)*(1-Math.sin(angle))];
    }):[];
    const outline=[[0,frontInset],[a,frontInset],[a,0],[b,0],[b,frontInset],...grip,[width,frontInset],
      [width,rearInset],[b,rearInset],[b,depth],[a,depth],[a,rearInset],[0,rearInset]];
    return {id:leafId(i),name:count===1?'Крышка':'Створка '+(i+1),width,height:depth+grasp,thickness:t,
      frame:partFrame('XY',[start,y-grasp,z+.35*t]),
      outline:grasp?outline.map(([u,v])=>[u,v+grasp]):outline,holes:[]};
  });
}

function clearHingeSweep(base,panels,edge,side,from,to,z,reach,t) {
  // The lower outside corner sweeps a circle around the pivot. Relieve only the
  // span under the moving leaf, leaving the front and rear corner joints intact.
  const safeZ=z+.85*t-Math.hypot(reach,t/2)-.15;
  for(const panel of panels) {
    if(panel.plane!=='YZ')continue;
    const box=panelBox(panel);
    if(Math.abs(box[side][0]-edge)>EPS || box.max[2]<=safeZ)continue;
    const part=base.parts.find(item=>item.id===panel.id);
    const [,,baseZ]=part.frame.origin;
    const rim=box.max[2]-baseZ;
    const start=Math.max(from,panel.y)-part.frame.origin[1], end=Math.min(to,panel.y+panel.width)-part.frame.origin[1];
    if(end-start<=EPS)continue;
    requireValue(safeZ>baseZ+EPS,'Для открывания створки сократите её смещение от боковины.');
    const low=safeZ-baseZ;
    extendRim(part,[[start,rim],[start,low],[end,low],[end,rim]],true);
  }
}

function hingeOuterEdge(panels,edge,axis,side,from,to,z,t) {
  const dir=side==='min'?1:-1;
  const safeZ=z+.85*t-Math.hypot(axis-edge,t/2)-.15;
  const walls=panels.filter(panel=>panel.plane==='YZ').map(panelBox).filter(box=>
    Math.abs(box[side][0]-edge)<=EPS && box.max[2]>safeZ &&
    Math.min(to,box.max[1])-Math.max(from,box.min[1])>EPS);
  const sweptRoot=Math.hypot(.6*t,t/2)+.15;
  if(walls.length && walls.every(box=>dir*(axis-box[side==='min'?'max':'min'][0])>=sweptRoot)) {
    return axis-dir*.6*t;
  }
  return edge;
}

function fittedBodyHinges(base,panels,front,back,x,y,right,rear,z,{thickness:t,count,offsets},version) {
  const gap=count>1?.5:0, midpoint=(x+right)/2;
  const depth=rear-y, frontInset=front.thickness+.1*t, rearInset=depth-back.thickness-.1*t;
  const wanted=(right-x-.75*t-.01-gap*(count-1))/count;
  requireValue(wanted>=3*t && rearInset>frontInset,'Уменьшите число створок или толщину либо увеличьте корпус.');
  const desired=Array.from({length:count},(_,i)=>x+1.35*t+.01+i*(wanted+gap));
  const axes=hingeAxes(front,back,z,x,right,t,gap,desired,offsets,count===2);
  if(count===2)requireValue(axes[0]<=midpoint-gap/2-2.4*t && axes[1]>=midpoint+gap/2+2.4*t,
    'Сместите оси к противоположным боковинам, чтобы створки расходились от центрального шва.');
  const from=y+frontInset,to=y+rearInset;
  const useClearance=version===CLEARANCE_HINGES_VERSION;
  const leftEdge=useClearance?hingeOuterEdge(panels,x,axes[0],'min',from,to,z,t):x;
  const rightEdge=useClearance && count===2?hingeOuterEdge(panels,right,axes[1],'max',from,to,z,t):right;
  if(leftEdge===x)clearHingeSweep(base,panels,x,'min',from,to,z,axes[0]-x,t);
  if(count===2 && rightEdge===right)clearHingeSweep(base,panels,right,'max',from,to,z,right-axes[1],t);
  addHingeEars(front,back,z,t,axes);
  return axes.map((axis,i)=>{
    const mirrored=count===2 && i===1;
    const lo=i===0?leftEdge:mirrored?midpoint+gap/2:axis-.6*t;
    const hi=count===2 && i===0?midpoint-gap/2:i===count-1?rightEdge:axes[i+1]-.6*t-gap;
    const width=hi-lo, pivot=mirrored?hi-axis:axis-lo;
    const a=pivot-.35*t,b=pivot+.35*t;
    const grip=Math.min(4,Math.max(2,.75*t));
    const d=count===1?0:grip;
    const gripEnd=width-.75*t,gripStart=Math.max(pivot+1.35*t,gripEnd-16);
    const gripMid=(frontInset+rearInset)/2,gripHalf=Math.min(9,(rearInset-frontInset)/4);
    const handle=Array.from({length:13},(_,j)=>{
      const angle=Math.PI*j/12;
      if(count===1)return [width+(j===0||j===12?0:grip*Math.sin(angle)),gripMid-gripHalf*Math.cos(angle)];
      return [(gripStart+gripEnd)/2-(gripEnd-gripStart)/2*Math.cos(angle),
        j===0||j===12?frontInset:frontInset-(frontInset+d)*Math.sin(angle)];
    });
    const outline=[[0,frontInset],[a,frontInset],[a,0],[b,0],[b,frontInset],
      ...(count===1?[]:handle),[width,frontInset],...(count===1?handle:[]),[width,rearInset],
      [b,rearInset],[b,depth],[a,depth],[a,rearInset],[0,rearInset]];
    const ring=outline.map(([u,v])=>[mirrored?width-u:u,v+d]);
    return {id:leafId(i),name:count===1?'Крышка':'Створка '+(i+1),
      width:width+(count===1?grip:0),height:depth+d,thickness:t,
      frame:partFrame('XY',[lo,y-d,z+.35*t]),outline:mirrored?ring.reverse():ring,holes:[]};
  });
}

function bodySliding(left,right,x,y,width,depth,z,t) {
  const g=.4, side=left.thickness;
  requireValue(Math.abs(side-right.thickness)<EPS && width>5*t && depth>7*t,
    'Для сдвижной рамки нужны боковые стенки одинаковой толщины и корпус достаточного размера.');
  const floor=.6*t, ceiling=floor+t+g, top=ceiling+.65*t;
  const extents=[left,right].map(wall=>{
    const rim=z-wall.frame.origin[2];
    const edge=wall.outline.map(([a,v],i)=>[a,v,...wall.outline[(i+1)%wall.outline.length]])
      .filter(([,v,,w])=>Math.abs(v-rim)<EPS && Math.abs(w-rim)<EPS)
      .sort(([a,,b],[c,,d])=>Math.abs(d-c)-Math.abs(b-a))[0];
    requireValue(edge,'На верхней кромке детали «'+wall.name+'» нет участка для направляющей.');
    return [Math.min(edge[0],edge[2])+wall.frame.origin[1]-y,Math.max(edge[0],edge[2])+wall.frame.origin[1]-y];
  });
  const front=Math.max(...extents.map(([a])=>a));
  const stop=Math.min(depth-2*t,...extents.map(([,b])=>b-t));
  requireValue(stop-front>4*t,'Боковые стенки не образуют достаточно длинные направляющие.');
  const center=(front+stop)/2;
  const a=center-1.25*t,b=center+1.25*t;
  const keys=[];
  for(const [i,wall] of [left,right].entries()) {
    const [start,end]=extents[i], offset=y-wall.frame.origin[1], rim=z-wall.frame.origin[2];
    const tabTop=top+2.5*t+g;
    const profile=[[start,0],[start,floor],[stop,floor],[stop,ceiling],[start,ceiling],[start,top],
      [a,top],[a,tabTop],[b,tabTop],[b,top],[end,top],[end,0]];
    extendRim(wall,profile.map(([u,v])=>[u+offset,v+rim]));
    const seat=t*1.1+g,keyLength=side+t*1.4;
    wall.holes.push([[center-seat/2,top+t],[center+seat/2,top+t],
      [center+seat/2,top+2*t+g],[center-seat/2,top+2*t+g]].map(([u,v])=>[u+offset,v+rim]));
    const head=.5*t,length=keyLength+head,h=seat+.8*t;
    const shoulder=.4*t,tip=shoulder+g/2;
    const keyOutline=[[0,0],[head,0],[head,shoulder],[length,tip],
      [length,h-tip],[head,h-shoulder],[head,h],[0,h]];
    keys.push({id:i?'case-key-right':'case-key-left',name:i?'Правый ключ рамки':'Левый ключ рамки',
      width:length,height:h,thickness:t,
      frame:partFrame('XY',[i?x+width-keyLength:x-head,y+center-h/2,z+top+t]),
      outline:i?keyOutline.map(([u,v])=>[length-u,v]).reverse():keyOutline,holes:[]});
  }
  const frame=lidFrame(width,depth,top+t,t,[[a,b]],side);
  frame.id='case-lid-frame';
  frame.frame.origin=[x,y,z+top];
  const w=width-2*g,d=stop-g;
  const lid={id:'case-lid',name:'Крышка',width:w,height:d,thickness:t,
    frame:partFrame('XY',[x+g,y,z+floor]),outline:[[0,0],[w,0],[w,d],[0,d]],holes:[]};
  return [lid,frame,...keys];
}

function topSpan(part,rim) {
  const edges=part.outline.flatMap(([a,v],i)=>{
    const [b,w]=part.outline[(i+1)%part.outline.length];
    return Math.abs(v-rim)<EPS && Math.abs(w-rim)<EPS?[[Math.min(a,b),Math.max(a,b)]]:[];
  });
  const span=edges.sort(([a,b],[c,d])=>(d-c)-(b-a))[0];
  requireValue(span,'На верхней кромке детали «'+part.name+'» нет участка для крепления.');
  return span;
}

function slottedBodySliding(left,right,rear,x,y,width,depth,z,t,insertRails) {
  const side=left.thickness, play=SLIDING_LID_PLAY;
  requireValue(Math.abs(side-right.thickness)<EPS && width>5*t && depth>7*t,
    'Для рамки нужны боковины одинаковой толщины и корпус достаточного размера.');
  const floor=insertRails?t+.2:.2, ceiling=floor+t+play, top=ceiling+(insertRails?0:t);
  const rearFace=depth-rear.thickness;
  const extents=[left,right].map(wall=>{
    const [a,b]=topSpan(wall,z-wall.frame.origin[2]).map(u=>u+wall.frame.origin[1]-y);
    return [a,Math.min(b,rearFace)];
  });
  const start=Math.max(...extents.map(([a])=>a));
  const end=Math.min(...extents.map(([,b])=>b));
  const stop=insertRails?rearFace:Math.min(depth-2*t,end-t);
  requireValue((insertRails?end:stop)-start>4*t,'Для прорезей и трёх шипов нужна более длинная общая кромка боковин.');
  const tabs=slidingLidTabs(start,end-start), teeth=slidingTopTeeth(tabs,top,t);
  for(const [i,wall] of [left,right].entries()) {
    const [a,b]=extents[i];
    const slot=slidingSlotEdges(a,a,stop,floor,ceiling).reverse();
    const profile=[[a,0],...(insertRails?[]:slot),[a,top],...teeth,[b,top],[b,0]];
    extendRim(wall,profile.map(([u,v])=>[u+y-wall.frame.origin[1],v+z-wall.frame.origin[2]]));
  }
  const rim=z-rear.frame.origin[2], [ra,rb]=topSpan(rear,rim);
  const min=x-rear.frame.origin[0], max=min+width;
  requireValue(ra<=min+side+EPS && rb>=max-side-EPS,
    'Для рамки нужна непрерывная верхняя кромка задней стенки между боковинами.');
  extendRim(rear,[[ra,rim],[ra,rim+top],[rb,rim+top],[rb,rim]]);
  const frameRim=insertRails?Math.max(2.2*t,side+2*play):2.2*t;
  if(insertRails) requireValue(width>2*(side+1.5*t) && width>2*frameRim && depth>frameRim+Math.max(2*t,Math.min(18,depth*.16)),
    'Для двух направляющих и рамки нужен более широкий корпус.');
  const frame=lidFrame(width,depth,top+t,t,tabs,side,frameRim);
  frame.id='case-lid-frame';
  frame.frame.origin=[x,y,z+top];
  const clearance=play+(insertRails?side:0), w=width-2*clearance,d=stop-play;
  const lid={id:'case-lid',name:'Крышка',width:w,height:d,thickness:t,
    frame:partFrame('XY',[x+clearance,y,z+floor]),outline:[[0,0],[w,0],[w,d],[0,d]],holes:[]};
  const rails=insertRails?[left,right].map((wall,i)=>insertSlidingRail(
    wall,tabs.map(([a,b])=>[y+a,y+b]),z+floor,t,i===1,'case-rail-'+(i?'right':'left'))):[];
  return [lid,frame,...rails];
}

function buildBodyLid(source,version) {
  const {panels,joints,lid}=source;
  const base=buildPanelModel({panels,joints},EDGE_PANEL_VERSION);
  const integrated=['body-pivots','body-frame'].includes(lid?.mount);
  if (!integrated) {
    requireValue(exactKeys(lid,['type','thickness','mount','count']),'Проверьте настройки крышки.');
  } else {
    const adjustable=[ADJUSTABLE_HINGES_VERSION,MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION].includes(version) && lid.mount==='body-pivots';
    const keys=['type','thickness','mount','count',...(adjustable?['offsets']:[])];
    requireValue(exactKeys(lid,keys) && between(lid.thickness,1,25) &&
      (lid.mount==='body-pivots' && lid.type==='hinged' && Number.isInteger(lid.count) && between(lid.count,1,8) ||
        lid.mount==='body-frame' && lid.type==='sliding' && lid.count===1),'Проверьте настройки крышки.');
    if(adjustable)requireValue(Array.isArray(lid.offsets) && lid.offsets.length===lid.count &&
      lid.offsets.every(offset=>between(offset,-2400,2400)),'Введите смещение каждой створки от −2400 до 2400 мм.');
  }
  requireValue(base.parts.length>0,'Сначала добавьте панели корпуса.');
  const corners=base.parts.flatMap(worldCorners);
  const [x,y]=[0,1].map(i=>Math.min(...corners.map(p=>p[i])));
  const [right,back,z]=[0,1,2].map(i=>Math.max(...corners.map(p=>p[i])));
  const wall=(plane,axis,side,value,name)=>{
    const host=panels.find(item=>{
      if(item.plane!==plane)return false;
      const box=panelBox(item);
      return Math.abs(box[side][axis]-value)<EPS && Math.abs(box.max[2]-z)<EPS;
    });
    requireValue(host,'Нужна '+name+' стенка корпуса на высоте прилегания крышки.');
    return base.parts.find(part=>part.id===host.id);
  };
  let supports;
  if(lid.type==='hinged') {
    const rear=wall('XZ',1,'max',back,'задняя');
    supports=lid.mount==='external'?[rear]:[wall('XZ',1,'min',y,'передняя'),rear];
  } else {
    supports=[wall('YZ',0,'min',x,'левая'),wall('YZ',0,'max',right,'правая')];
    if(lid.mount==='frame' || lid.mount==='body-frame' && version!==BODY_LID_VERSION) {
      supports.push(wall('XZ',1,'max',back,'задняя'));
    }
  }
  requireValue(new Set(supports).size===supports.length,'Для крышки нужны отдельные стенки с обеих сторон.');
  if (!integrated) {
    const model=buildLidMechanisms(source);
    const overlap=(part,host,axis)=>{
      const project=item=>worldCorners(item).map(point=>point[axis]);
      const cut=project(part), rim=project(host);
      return Math.min(Math.max(...cut),Math.max(...rim))-Math.max(Math.min(...cut),Math.min(...rim));
    };
    if(lid.type==='hinged') {
      const touches=(part,host)=>{
        return overlap(part,host,0)>=Math.min(part.width/2,lid.thickness)-EPS;
      };
      for(let i=0;i<lid.count;i++) {
        const id=leafId(i);
        const attachments=lid.mount==='external'?[id]:[id+'-front',id+'-back'];
        requireValue(attachments.every((key,j)=>touches(model.parts.find(part=>part.id===key),supports[j])),
          'Для крепления каждой створки нужна опорная площадка на стенке корпуса.');
      }
    } else if(lid.mount==='frame') {
      const brace=model.parts.find(part=>part.id==='case-frame-back');
      requireValue([0,1].every(axis=>overlap(brace,supports[2],axis)>EPS),
        'Задняя опора рамки должна прилегать к задней стенке.');
    }
    return {...model,engineVersion:version};
  }
  const sliding=version===BODY_LID_VERSION?bodySliding:slottedBodySliding;
  const additions=lid.type==='sliding'?sliding(...supports,x,y,right-x,back-y,z,lid.thickness,version===INSERTED_RAIL_PANEL_VERSION):
    [MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION].includes(version)?fittedBodyHinges(base,panels,...supports,x,y,right,back,z,lid,version):
    bodyHinges(...supports,x,y,right,back,z,lid);
  const parts=[...base.parts,...additions];
  requireValue([...supports,...additions].every(part=>part.width<=2400 && part.height<=2400),
    'Стороны деталей с креплением должны быть до 2400 мм.');
  const [issue]=validateGeometry({units:'mm',parts});
  requireValue(!issue,issue?.message);
  const points=parts.flatMap(worldCorners);
  const [width,depth,height]=[0,1,2].map(i=>Math.max(...points.map(p=>p[i]))-Math.min(...points.map(p=>p[i])));
  return {...base,engineVersion:version,source:structuredClone(source),parts,
    params:{width,depth,height,thickness:parts.every(part=>part.thickness===lid.thickness)?lid.thickness:null}};
}

export function openPanelLid(model) {
  const lid=model.source?.lid;
  if (!lid) return model;
  const leaves=new Set(Array.from({length:lid.count??1},(_,i)=>leafId(i)));
  const parts=model.parts.map(part=>{
    if (!leaves.has(part.id)) return part;
    const {origin}=part.frame;
    const [x,y,z]=origin;
    if (lid.type==='sliding') {
      let travel=part.height*.65;
      if(model.engineVersion===INSERTED_RAIL_PANEL_VERSION && lid.mount==='body-frame') {
        const rail=model.parts.find(item=>item.id==='case-rail-left');
        const supportedTravel=y+part.height-rail.frame.origin[1]-rail.height*.25;
        travel=Math.min(travel,supportedTravel);
      }
      return {...part,frame:{...part.frame,origin:[x,y-travel,z]}};
    }
    if (['pivots','body-pivots'].includes(lid.mount)) {
      const angle=85*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
      const fitted=[MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION].includes(model.engineVersion) && lid.mount==='body-pivots';
      const direction=fitted && lid.count===2 && part.id===leafId(1)?-1:1;
      const pins=fitted?part.outline.filter(([,v])=>Math.abs(v-part.height)<EPS):[];
      const t=part.thickness,pivot=fitted?(pins[0][0]+pins[1][0])/2:.6*t;
      return {...part,frame:{origin:[x+pivot*(1-c)+direction*t*s/2,y,z+t*(1-c)/2-direction*pivot*s],
        u:[c,0,direction*s],v:[0,1,0],n:[-direction*s,0,c]}};
    }
    const angle=105*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
    return {...part,frame:{origin:[x,y+part.height*(1-c)-part.thickness*s,z+part.height*s+part.thickness*(1-c)],
      u:[1,0,0],v:[0,c,-s],n:[0,s,c]}};
  });
  return {...model,parts};
}

export function buildPanelModel(source={panels:[],joints:[]},version=PANEL_VERSION) {
  requireValue(PANEL_VERSIONS.includes(version),'Версия генератора панелей не поддерживается.');
  if ([BODY_LID_VERSION,SLOTTED_BODY_LID_VERSION,ADJUSTABLE_HINGES_VERSION,MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION,INSERTED_RAIL_PANEL_VERSION].includes(version)) {
    if (exactKeys(source,['panels','joints','lid'])) return buildBodyLid(source,version);
    return {...buildPanelModel(source,EDGE_PANEL_VERSION),engineVersion:version};
  }
  if (version===LID_MECHANISMS_VERSION) {
    if (exactKeys(source,['panels','joints','lid'])) return buildLidMechanisms(source);
    return {...buildPanelModel(source,EDGE_PANEL_VERSION),engineVersion:version};
  }
  if (version===LID_PANEL_VERSION && exactKeys(source,['panels','joints','lid'])) {
    const {panels,joints,lid}=source;
    buildPanelModel({panels,joints},EDGE_PANEL_VERSION);
    const model=buildPanelModel({panels:[...panels,...lidPanels(panels,lid)],joints},version);
    return {...model,source:structuredClone(source)};
  }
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
    const {u,v,n}=planes[plane],box=panelBox(panel);
    boxes.set(id,box);
    const origin=box.min.map((p,i)=>p-Math.min(0,n[i])*thickness);
    return {id,name,width,height,thickness,frame:{origin,u:[...u],v:[...v],n:[...n]},outline:[[0,0],[width,0],[width,height],[0,height]],holes:[]};
  });
  const panelsById=new Map(source.panels.map(p=>[p.id,p]));
  const partsById=new Map(parts.map(p=>[p.id,p]));
  const tabs=new Map(parts.map(p=>[p.id,[]]));
  const slots=new Map(parts.map(p=>[p.id,[]]));
  const solids=new Map(parts.map(p=>[p.id,[boxes.get(p.id)]]));
  const used=new Set();
  let vertices=parts.length*4;
  for (const joint of source.joints) {
    const plain=Array.isArray(joint);
    const keys=['type','tab','slot','axis','side','count','width'];
    requireValue(plain?joint.length===2:version!==LEGACY_PANEL_VERSION && (
      joint?.type==='through-tabs' && exactKeys(joint,keys) ||
      [CORNER_PANEL_VERSION,EDGE_PANEL_VERSION,LID_PANEL_VERSION].includes(version) && joint?.type==='corner-teeth' && exactKeys(joint,[...keys,'edgeSide']) ||
      [EDGE_PANEL_VERSION,LID_PANEL_VERSION].includes(version) && joint?.type==='edge-teeth' && exactKeys(joint,[...keys,'edgeSide'])
    ),'Проверьте вид и параметры стыка.');
    const [a,b]=jointPanels(joint);
    requireValue(a!==b && boxes.has(a) && boxes.has(b),'Стык ссылается на отсутствующую панель.');
    const key=panelPairKey(a,b);
    requireValue(!used.has(key),'Один и тот же стык задан дважды.');
    used.add(key);
    if (!plain) {
      vertices+=cutJoint(joint,panelsById,boxes,partsById,tabs,slots,solids);
      requireValue(vertices<=6000,'Деталь «'+partsById.get(a).name+'»: стык превышает предел проекта в 6000 вершин.');
    }
  }
  for (const [i,a] of parts.entries()) for (const b of parts.slice(i+1)) {
    const voids=[...slots.get(a.id),...slots.get(b.id)];
    requireValue(!solids.get(a.id).some(first=>solids.get(b.id).some(second=>materialOverlap(first,second,voids))),
      'Пересекаются панели «'+a.name+'» и «'+b.name+'». Проверьте размеры и координаты.');
  }
  for (const joint of source.joints.filter(Array.isArray)) {
    const [a,b]=joint.map(id=>panelsById.get(id));
    requireValue(panelContact(a,b,boxes.get(a.id),boxes.get(b.id)),
      'Для стыка панели «'+a.name+'» и «'+b.name+'» должны соприкасаться гранями. Измените положение или снимите отметку стыка.');
  }
  if (vertices>parts.length*4) {
    for (const part of parts) if (tabs.get(part.id).length) putTabs(part,tabs.get(part.id));
    const [issue]=validateGeometry({units:'mm',parts});
    if (issue) {
      const part=partsById.get(issue.field);
      throw new RangeError((part?'Деталь «'+part.name+'»: ':'')+issue.message);
    }
  }
  const bounds=[...solids.values()].flat();
  const [width,depth,height]=[0,1,2].map(i=>bounds.length?Math.max(...bounds.map(b=>b.max[i]))-Math.min(...bounds.map(b=>b.min[i])):0);
  const thicknesses=new Set(parts.map(p=>p.thickness));
  const thickness=thicknesses.size===1?parts[0].thickness:null;
  return {templateId:'free',engineVersion:version,projectVersion:2,units:'mm',source:structuredClone(source),
    params:{width,depth,height,thickness},parts};
}
