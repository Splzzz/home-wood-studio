import {buildPanelModel,keepContactMarks,panelBox,PANEL_AXES,PANEL_EPSILON,thicknessAxis} from '../geometry/panels.js';

const faceCapture=4, faceRelease=8;
const edgeCapture=3, edgeRelease=6;
const faceKey=(id,axis,side)=>id+':'+axis+':'+side;
const overlaps=(a,b,i)=>Math.min(a.max[i],b.max[i])-Math.max(a.min[i],b.min[i])>PANEL_EPSILON;

export function resizePanelPreview(model,id,field,delta,held,hidden=new Set(),direction=1) {
  const {panels,joints}=model.source;
  const original=panels.find(panel=>panel.id===id);
  let size=Math.max(1,Math.min(2400,original[field]+Math.round(delta*100)/100));
  const axes=[0,1,2].filter(i=>i!==thicknessAxis(original));
  const axis=axes[field==='width'?0:1], across=[0,1,2].filter(i=>i!==axis);
  const coordinate=PANEL_AXES[axis], movingEdge=direction===1?'max':'min', fixedEdge=direction===1?'min':'max';
  const withSize=value=>({...original,[field]:value,
    [coordinate]:original[coordinate]+(direction===1?0:original[field]-value)});
  const raw=panelBox(withSize(size));
  let snap=null;
  for (const panel of panels) {
    if (panel===original || hidden.has(panel.id)) continue;
    const box=panelBox(panel);
    if (!across.some(i=>overlaps(raw,box,i)) ||
        across.some(i=>Math.min(raw.max[i],box.max[i])-Math.max(raw.min[i],box.min[i]) < -PANEL_EPSILON)) continue;
    for (const side of [-1,1]) {
      const key=faceKey(panel.id,axis,side);
      const locked=held?.key===key;
      const face=side===1?box.max[axis]:box.min[axis];
      const next=direction*(face-raw[fixedEdge][axis]), distance=Math.abs(face-raw[movingEdge][axis]);
      if (next<1 || next>2400 || distance>(locked?edgeRelease:edgeCapture)) continue;
      if (!locked && (snap?.locked || snap && distance>=snap.distance)) continue;
      snap={key,locked,box,side,next,distance,id:panel.id};
    }
  }
  if (snap) size=snap.next;
  const resized=withSize(size);
  const highlight=snap?{resizeSnap:snap.id,axis,side:direction,secondSide:snap.side,first:panelBox(resized),second:snap.box}:null;
  if (size===original[field]) return {model,changed:false,highlight,held:snap};
  const updated=panels.map(panel=>panel===original?resized:panel);
  try {
    return {model:buildPanelModel({...model.source,panels:updated,joints:keepContactMarks(updated,joints)},model.engineVersion),changed:true,highlight,held:snap};
  } catch (error) {
    const [preview]=buildPanelModel({panels:[resized],joints:[]},model.engineVersion).parts;
    return {model:{...model,parts:model.parts.map(part=>part.id===id?preview:part)},changed:true,error:error.message,held:snap};
  }
}

export function movePanelPreview(model,id,delta,held,hidden,axisLock=null) {
  const {panels,joints}=model.source;
  const original=panels.find(p=>p.id===id);
  const moved={...original};
  for (const [i,axis] of PANEL_AXES.entries()) moved[axis]=original[axis]+Math.round(delta[i]*100)/100;
  const raw=panelBox(moved), movingThickness=thicknessAxis(moved);
  let chosen=null, retained=false, edge=null;
  for (const panel of panels) {
    if (panel===original || hidden.has(panel.id)) continue;
    const targetThickness=thicknessAxis(panel);
    if (movingThickness===targetThickness) continue;
    const box=panelBox(panel);
    const across=[movingThickness,targetThickness], along=3-movingThickness-targetThickness;
    if (overlaps(raw,box,along)) for (const side of [-1,1]) for (const otherSide of [-1,1]) {
      const key=panel.id+':edge:'+side+':'+otherSide;
      const locked=held?.key===key, limit=locked?edgeRelease:edgeCapture;
      const sides=[side,otherSide];
      const shifts=across.map((i,j)=>sides[j]===1?box.min[i]-raw.max[i]:box.max[i]-raw.min[i]);
      if (shifts.some((v,j)=>Math.abs(v)>(axisLock===null||axisLock===across[j]?limit:PANEL_EPSILON))) continue;
      const distance=Math.hypot(...shifts);
      if (!locked && (edge?.locked || edge && distance>=edge.distance)) continue;
      edge={key,locked,distance,across,along,shifts,panel,box};
    }
    for (const axis of [movingThickness,targetThickness]) {
      const tangent=[0,1,2].filter(i=>i!==axis);
      if (!tangent.every(i=>overlaps(raw,box,i))) continue;
      for (const side of [-1,1]) {
        const key=faceKey(panel.id,axis,side);
        const locked=held?.key===key;
        const shift=side===1?box.min[axis]-raw.max[axis]:box.max[axis]-raw.min[axis];
        if (axisLock!==null && axis!==axisLock && Math.abs(shift)>PANEL_EPSILON) continue;
        if (Math.abs(shift)>(locked?faceRelease:faceCapture)) continue;
        if (!locked && (retained || (chosen && Math.abs(shift)>=Math.abs(chosen.shift)))) continue;
        chosen={id:panel.id,key,axis,side,shift,box,tangent,edges:{}};
        retained=locked;
      }
    }
  }
  let highlight=null;
  if (edge && (edge.locked || !retained)) {
    const {across,shifts,along,panel,box}=edge;
    for (const [j,i] of across.entries()) {
      if (axisLock===null || axisLock===i) moved[PANEL_AXES[i]]+=shifts[j];
    }
    const first=panelBox(moved);
    const start=first.min.map((v,i)=>Math.max(v,box.min[i]));
    const end=[...start];end[along]=Math.min(first.max[along],box.max[along]);
    highlight={pair:{tab:id,slot:panel.id},line:[start,end],aligned:true};
    chosen=edge;
  } else if (chosen) {
    const {axis,side,box,tangent,edges}=chosen;
    const coordinate=PANEL_AXES[axis];
    if (axisLock===null || axisLock===axis) moved[coordinate]=side===1?box.min[axis]-(raw.max[axis]-raw.min[axis]):box.max[axis];
    for (const i of tangent) {
      if (axisLock!==null && i!==axisLock) continue;
      const locked=retained?held.edges[i]:null;
      const offsets=['min','max'].map(edge=>({edge,shift:box[edge][i]-raw[edge][i]}));
      const matched=offsets.find(candidate=>candidate.edge===locked && Math.abs(candidate.shift)<=edgeRelease)
        ?? offsets.sort((a,b)=>Math.abs(a.shift)-Math.abs(b.shift)).find(candidate=>Math.abs(candidate.shift)<=edgeCapture);
      if (!matched || Math.min(raw.max[i]+matched.shift,box.max[i])-Math.max(raw.min[i]+matched.shift,box.min[i])<=PANEL_EPSILON) continue;
      edges[i]=matched.edge;
      moved[PANEL_AXES[i]]=matched.edge==='min'?box.min[i]:box.max[i]-(raw.max[i]-raw.min[i]);
    }
    const first=panelBox(moved);
    const pair=axis===movingThickness?{tab:chosen.id,slot:id,axis,side:-side}:{tab:id,slot:chosen.id,axis,side};
    highlight={pair,axis,side,first,second:box,aligned:Object.keys(edges).length>0};
  }
  const changed=PANEL_AXES.some(axis=>Math.abs(moved[axis]-original[axis])>PANEL_EPSILON);
  if (!changed) return {model,highlight,held:chosen,changed};
  try {
    const updated=panels.map(p=>p===original?moved:p);
    const next=buildPanelModel({...model.source,panels:updated,joints:keepContactMarks(updated,joints)},model.engineVersion);
    return {model:next,highlight,held:chosen,changed};
  } catch (error) {
    const preview={...model,parts:model.parts.map(part=>{
      if (part.id!==id) return part;
      const origin=part.frame.origin.map((v,i)=>v+(moved[PANEL_AXES[i]]-original[PANEL_AXES[i]]));
      return {...part,frame:{...part.frame,origin}};
    })};
    return {model:preview,highlight,held:chosen,changed,error:error.message};
  }
}
