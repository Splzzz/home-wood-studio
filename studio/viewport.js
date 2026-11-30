import {buildScene, cameraAxes, clamp, classicPartPose, dot, easeMotion, partPose, prepareDisassembly, transformPoint} from './viewport-mesh.js';
import {makeRaster} from './viewport-raster.js';
import {openHingedBox} from '../geometry/engine.js';
import {movePanelPreview,resizePanelPreview} from './panel-drag.js';
import {jointContacts,panelBox,thicknessAxis} from '../geometry/panels.js';

const rad=Math.PI/180;
const views={iso:[29*rad,32*rad],front:[0,0],top:[0,Math.PI/2],right:[Math.PI/2,0],
  back:[Math.PI,0],left:[-Math.PI/2,0],bottom:[0,-Math.PI/2]};
const zero=[0,0,0];
const corners=box=>Array.from({length:8},(_,mask)=>box.min.map((v,k)=>mask&(1<<k)?box.max[k]:v));
function evenMotion(t) {
  const ramp=.14;
  if (t<ramp) return t*t/(2*ramp*(1-ramp));
  if (t>1-ramp) return 1-evenMotion(1-t);
  return (t-ramp/2)/(1-ramp);
}

function drawPanelFeedback(ctx,scene,camera,dpr,feedback) {
  if (!feedback) return;
  const project=p=>transformPoint(p,zero,camera);
  const point=(p,first)=>{const [x,y]=project(p);if(first)ctx.moveTo(x,y);else ctx.lineTo(x,y);};
  ctx.save();
  ctx.lineWidth=2*dpr;ctx.lineJoin='round';
  if (feedback.error && feedback.phase==='drag') {
    const mesh=scene.parts.find(part=>part.id===feedback.id);
    ctx.strokeStyle='#b52226';
    ctx.beginPath();
    for (const [a,b] of mesh.lines) {
      point(mesh.vertices[a].p,true);point(mesh.vertices[b].p);
    }
    ctx.stroke();
  } else if (feedback.highlight?.line) {
    const [start,end]=feedback.highlight.line;
    ctx.strokeStyle='#00786b';ctx.lineWidth=4*dpr;ctx.lineCap='round';
    ctx.beginPath();point(start,true);point(end);ctx.stroke();
  } else if (feedback.highlight) {
    const {axis,side,secondSide=-side,first,second}=feedback.highlight;
    const rectangle=(box,sign,fill,stroke,dashed=false)=>{
      const tangent=[0,1,2].filter(i=>i!==axis);
      ctx.beginPath();
      for (const [i,bits] of [[0,[0,0]],[1,[1,0]],[2,[1,1]],[3,[0,1]]]) {
        const p=[...box.min];
        p[axis]=sign===1?box.max[axis]:box.min[axis];
        for (const [j,k] of tangent.entries()) if (bits[j]) p[k]=box.max[k];
        point(p,i===0);
      }
      ctx.closePath();ctx.fillStyle=fill;ctx.fill();
      ctx.strokeStyle=stroke;ctx.setLineDash(dashed?[5*dpr,3*dpr]:[]);ctx.stroke();
    };
    rectangle(second,secondSide,'#00786b32','#00786b',true);
    rectangle(first,side,'#189b733d','#176544');
  }
  ctx.restore();
}

function fitScale(scene,width,height) {
  const axes=cameraAxes(...views.iso), points=corners(scene.box);
  const range=axis=>{
    const values=points.map(p=>dot(p,axis));
    return Math.max(...values)-Math.min(...values);
  };
  return Math.min(width*.78/Math.max(1,range(axes.right)),height*.67/Math.max(1,range(axes.down)));
}

function projectedFit(points,camera,width,height) {
  let reachX=1, reachY=1;
  const projection={...camera,scale:1,cx:0,cy:0};
  for (const point of points) {
    const [x,y]=transformPoint(point,zero,projection);
    reachX=Math.max(reachX,Math.abs(x));
    reachY=Math.max(reachY,Math.abs(y));
  }
  return Math.min(width*.43/reachX,height*.42/reachY);
}

function groundShadow(ctx,scene,camera,spread,dpr) {
  if (camera.eye[2]<.05) return;
  const [x,y,z]=scene.box.min, [X,Y]=scene.box.max;
  const points=[[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]];
  ctx.save();
  for (const [dx,dy,blur,alpha] of [[6,5,9,.18],[1,1,2.8,.18]]) {
    ctx.fillStyle='rgba(86,69,43,'+alpha*(1-spread*.65)+')';
    ctx.filter='blur('+clamp(blur*camera.scale,1*dpr,28*dpr)+'px)';
    ctx.beginPath();
    points.forEach((p,i)=>{
      const q=transformPoint(p,[dx,dy,-.05],camera);
      if (i) ctx.lineTo(q[0],q[1]); else ctx.moveTo(q[0],q[1]);
    });
    ctx.closePath();ctx.fill();
  }
  ctx.restore();
}

function dimension(ctx,a,b,offset,label,dpr) {
  const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
  if (length<45*dpr) return;
  const ux=dx/length,uy=dy/length,nx=-uy,ny=ux;
  const span=offset*dpr, sign=Math.sign(offset);
  ctx.save();ctx.lineWidth=.85*dpr;
  ctx.strokeStyle='#668979';ctx.fillStyle='#416553';
  ctx.beginPath();
  for (const p of [a,b]) {
    ctx.moveTo(p[0]+nx*sign*3*dpr,p[1]+ny*sign*3*dpr);
    ctx.lineTo(p[0]+nx*(span+4*dpr*sign),p[1]+ny*(span+4*dpr*sign));
  }
  ctx.moveTo(a[0]+nx*span,a[1]+ny*span);ctx.lineTo(b[0]+nx*span,b[1]+ny*span);ctx.stroke();
  for (const [p,dir] of [[a,1],[b,-1]]) {
    const x=p[0]+nx*span,y=p[1]+ny*span;
    ctx.beginPath();ctx.moveTo(x,y);
    ctx.lineTo(x+ux*dir*5*dpr+nx*1.6*dpr,y+uy*dir*5*dpr+ny*1.6*dpr);
    ctx.lineTo(x+ux*dir*5*dpr-nx*1.6*dpr,y+uy*dir*5*dpr-ny*1.6*dpr);
    ctx.closePath();ctx.fill();
  }
  ctx.translate((a[0]+b[0])/2+nx*(span+sign*10*dpr),(a[1]+b[1])/2+ny*(span+sign*10*dpr));
  let angle=Math.atan2(dy,dx);
  if (angle>Math.PI/2 || angle< -Math.PI/2) angle+=Math.PI;
  ctx.rotate(angle);ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='500 '+(Math.max(10,Math.min(12,length/dpr/12))*dpr)+'px "IBM Plex Mono", Consolas, monospace';
  ctx.fillText(label,0,0);ctx.restore();
}

function drawDimensions(ctx,scene,camera,dpr,box=scene.box) {
  const {min,max}=box, [x,y,z]=min, [X,Y,Z]=max;
  const p=(u,v,w)=>transformPoint([u,v,w],zero,camera);
  const format=n=>Number(n.toFixed(2)).toLocaleString('ru-RU')+' мм';
  const sideX=camera.eye[0]>0?X:x, sideY=camera.eye[1]>0?Y:y;
  const corner=p(sideX,sideY,z);
  const projectedCenter=transformPoint(scene.center,zero,camera);
  const dim=(a,b,label,space)=>{
    const midpoint=[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const side=-(b[1]-a[1])*(midpoint[0]-projectedCenter[0])+(b[0]-a[0])*(midpoint[1]-projectedCenter[1]);
    dimension(ctx,a,b,space*(side<0?-1:1),label,dpr);
  };
  dim(corner,p(sideX===X?x:X,sideY,z),format(X-x),18);
  dim(corner,p(sideX,sideY===Y?y:Y,z),format(Y-y),18);
  dim(p(sideX===X?x:X,sideY,z),p(sideX===X?x:X,sideY,Z),format(Z-z),15);
}

/** A still image shares the interactive viewer's geometry, surfaces and lens.
 * Logical dimensions come from the canvas attributes (135 × 75 by default). */
export function renderThumbnail(canvas,model) {
  const scene=buildScene(openHingedBox(model));
  const ctx=canvas.getContext('2d');
  const logicalWidth=Number(canvas.getAttribute('width')) || 135;
  const logicalHeight=Number(canvas.getAttribute('height')) || 75;
  canvas.width=logicalWidth;canvas.height=logicalHeight;
  ctx.clearRect(0,0,logicalWidth,logicalHeight);
  if (!scene) return;
  const dpr=2,width=logicalWidth*dpr,height=logicalHeight*dpr;
  const axes=cameraAxes(...views.iso);
  const camera={...axes,center:scene.center,perspective:false,
    scale:fitScale(scene,width,height)*1.13,cx:width/2,cy:height*.47};
  const raster=makeRaster(canvas.ownerDocument);
  const frame=raster.render(scene,camera,{width,height,dpr,spread:0,
    selected:null,hidden:new Set(),style:'solid',lighting:1});
  ctx.save();ctx.scale(1/dpr,1/dpr);
  groundShadow(ctx,scene,camera,0,dpr);
  ctx.drawImage(frame.canvas,0,0);ctx.restore();
  raster.clear();
}

/** Mount a dependency-free, depth-buffered viewer of the kernel's extruded contours. */
export function createViewport(container,{onSelect,onZoom,onCameraChange,onSpread,onPanelMove,onPanelFeedback}={}) {
  const document=container.ownerDocument, win=document.defaultView;
  const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
  canvas.style.cssText='display:block;width:100%;height:100%;touch-action:none;outline-offset:-3px;cursor:grab';
  canvas.tabIndex=0;canvas.setAttribute('role','group');
  canvas.setAttribute('aria-label','3D-модель изделия. Стрелки вращают модель, плюс и минус меняют масштаб. Home возвращает исходный вид.');
  container.append(canvas);
  const raster=makeRaster(document), events=new win.AbortController();
  let scene=null, model=null, frame=null, scheduled=0, disposed=false;
  let previewScene=null, cameraScene=null, frameCamera=null, feedback=null, committingPanel=false;
  let axisHandles=[];
  const state={yaw:views.iso[0],elevation:views.iso[1],zoom:1,panX:0,panY:0,view:'iso',mode:'orbit',
    spread:0,disassemblyMode:'flat',projection:'perspective',style:'solid',hidden:new Set(),selected:null,
    dimensions:false,lighting:1,background:'',showShadow:true};
  const pointers=new Map();
  let gesture=null, dragged=false, spreadAnimation=null;
  const reducedMotion=win.matchMedia('(prefers-reduced-motion: reduce)');

  function drawNow(time=win.performance.now()) {
    if (scheduled) win.cancelAnimationFrame(scheduled);
    scheduled=0;
    if (disposed) return;
    const box=canvas.getBoundingClientRect();
    if (box.width<1 || box.height<1) return;
    const dpr=Math.min(1.6,Math.max(1.25,win.devicePixelRatio || 1),Math.sqrt(1600000/(box.width*box.height)));
    const width=Math.max(1,Math.round(box.width*dpr)),height=Math.max(1,Math.round(box.height*dpr));
    if (canvas.width!==width || canvas.height!==height) {canvas.width=width;canvas.height=height;}
    ctx.clearRect(0,0,width,height);
    if (state.background) {ctx.fillStyle=state.background;ctx.fillRect(0,0,width,height);}
    if (spreadAnimation) {
      const {from,to,start,duration}=spreadAnimation;
      const progress=reducedMotion.matches?1:clamp((time-start)/duration,0,1);
      const eased=state.disassemblyMode==='classic'?1-(1-progress)**3:evenMotion(progress);
      state.spread=progress===1?to:from+(to-from)*eased;
      if (progress===1) spreadAnimation=null;
      else redraw();
      onSpread?.(state.spread);
    }
    if (!scene) {frame=null;return;}
    frame=paintModel(ctx,width,height,dpr,state.spread);
  }
  function paintModel(context,width,height,dpr,spread,assembled=false) {
    const displayed=assembled?scene:previewScene??scene;
    const displayedModel=assembled?model:gesture?.result?.model??model;
    const basis=assembled?scene:cameraScene??scene;
    const classic=state.disassemblyMode==='classic';
    const poses=spread?displayed.parts.map(part=>classic
      ? classicPartPose(part,spread):partPose(displayed,part,spread)):null;
    const tracking=classic?0:easeMotion(Math.min(1,spread*12));
    const center=basis.center;
    const axes=cameraAxes(state.yaw,state.elevation),distance=basis.radius*5.5;
    const camera={...axes,center,distance,position:center.map((n,i)=>n+axes.eye[i]*distance),perspective:state.projection==='perspective',
      scale:fitScale(basis,width,height),cx:width*.5+state.panX*dpr,cy:height*.475+state.panY*dpr};
    if (!assembled) {
      const reserve=basis.parts.flatMap(part=>corners(part.box).map(point=>point.map((value,i)=>value+part.explosion[i])));
      camera.scale=Math.min(camera.scale,projectedFit(reserve,camera,width,height));
      if (poses && !classic) {
        const points=displayed.parts.flatMap((part,index)=>{
          const pose=poses[index];
          return part.contourEdges.map(point=>pose.point(point).map((value,i)=>
            center[i]+(value-center[i])*pose.opacity));
        });
        const fit=projectedFit(points,camera,width,height);
        camera.scale=Math.min(fit,camera.scale+(fit-camera.scale)*tracking);
      }
    }
    camera.scale*=state.zoom;
    if (state.showShadow && state.style!=='wireframe' && !state.hidden.size && tracking<1) {
      context.save();context.globalAlpha=1-tracking;
      groundShadow(context,displayed,camera,spread,dpr);
      context.restore();
    }
    const related=new Set();
    if (!assembled && !spread && onPanelMove && displayedModel.templateId==='free' && state.selected) {
      for (const {tab,slot} of jointContacts(displayedModel.source.panels)) {
        if (tab===state.selected) related.add(slot);
        if (slot===state.selected) related.add(tab);
      }
    }
    const rendered=raster.render(displayed,camera,{...state,related,spread,width,height,dpr,poses});
    context.drawImage(rendered.canvas,0,0);
    if (state.dimensions && tracking<1) {
      const box=model.templateId==='hinged-box'
        ? {min:zero,max:[model.params.width,model.params.depth,model.params.height]}
        : displayed.box;
      context.save();context.globalAlpha=1-tracking;
      drawDimensions(context,displayed,camera,dpr,box);
      context.restore();
    }
    if (!assembled) {
      frameCamera=camera;
      drawPanelFeedback(context,displayed,camera,dpr,feedback);
      drawAxisHandles(context,displayed,displayedModel,camera,dpr);
    }
    return rendered;
  }
  function drawAxisHandles(context,displayed,displayedModel,camera,dpr) {
    axisHandles=[];
    if (!onPanelMove || model.templateId!=='free' || state.spread || spreadAnimation || state.hidden.has(state.selected)) return;
    const part=displayed.parts.find(p=>p.id===state.selected);
    const panel=displayedModel.source.panels.find(p=>p.id===state.selected);
    if (!part || !panel) return;
    const [x,y]=transformPoint(part.center,zero,camera);
    context.save();
    context.lineWidth=2*dpr;context.font='bold '+11*dpr+'px sans-serif';
    context.textAlign='center';context.textBaseline='middle';
    for (const [axis,color] of ['#a82c27','#24683b','#275eaf'].entries()) {
      const endpoint=part.center.map((v,i)=>v+(i===axis?1:0));
      const [u,v]=transformPoint(endpoint,zero,camera);
      const dx=u-x,dy=v-y,length=Math.hypot(dx,dy);
      if (length<camera.scale*.15) continue;
      const ux=dx/length,uy=dy/length, tip=56*dpr;
      const point=n=>[x+ux*n,y+uy*n];
      const [tx,ty]=point(tip),[bx,by]=point(tip-9*dpr);
      context.strokeStyle=color;context.fillStyle=color;
      context.beginPath();context.moveTo(...point(0));context.lineTo(tx,ty);context.stroke();
      context.beginPath();context.moveTo(tx,ty);context.lineTo(bx-uy*4*dpr,by+ux*4*dpr);
      context.lineTo(bx+uy*4*dpr,by-ux*4*dpr);context.closePath();context.fill();
      const [lx,ly]=point(65*dpr);
      context.fillText('XYZ'[axis],lx,ly);
      axisHandles.push({axis,id:part.id,x,y,ux,uy,length,dpr});
    }
    const box=panelBox(panel),normal=thicknessAxis(panel);
    for (const [field,vector] of [['width',part.frame.u],['height',part.frame.v]]) for (const direction of [-1,1]) {
      const axis=vector.findIndex(Boolean);
      const anchor=box.min.map((v,i)=>i===axis?(direction===1?box.max[i]:v):
        i===normal?(camera.eye[i]>0?box.max[i]:v):(v+box.max[i])/2);
      const [px,py]=transformPoint(anchor,zero,camera);
      const [u,v]=transformPoint(anchor.map((n,i)=>n+direction*vector[i]),zero,camera);
      const length=Math.hypot(u-px,v-py);
      if (length<camera.scale*.15) continue;
      const ux=(u-px)/length,uy=(v-py)/length;
      const x=px+ux*10*dpr,y=py+uy*10*dpr;
      const point=(along,across=0)=>[x+(ux*along-uy*across)*dpr,y+(uy*along+ux*across)*dpr];
      context.lineCap='round';context.lineJoin='round';
      context.beginPath();context.moveTo(...point(-7));context.lineTo(...point(7));
      context.moveTo(...point(2,-5));context.lineTo(...point(7));context.lineTo(...point(2,5));
      context.lineWidth=5*dpr;context.strokeStyle='#fff';context.stroke();
      context.lineWidth=2*dpr;context.strokeStyle='#69418b';context.stroke();
      if (gesture?.panel?.field===field && gesture.panel.direction===direction) {
        const text=Number(panel[field].toFixed(2)).toLocaleString('ru-RU')+' мм';
        const tx=clamp(x+ux*25*dpr,31*dpr,context.canvas.width-31*dpr),ty=y+uy*17*dpr;
        context.lineWidth=3*dpr;context.strokeStyle='#fff';context.strokeText(text,tx,ty);
        context.fillStyle='#55306f';context.fillText(text,tx,ty);context.lineWidth=2*dpr;
      }
      axisHandles.push({axis,field,direction,id:part.id,x,y,ux,uy,length,dpr});
    }
    context.restore();
  }
  function hitAxis(clientX,clientY) {
    const box=canvas.getBoundingClientRect();
    const rx=canvas.width/box.width,ry=canvas.height/box.height;
    let hit=null,nearest=Infinity;
    for (const handle of [...axisHandles].reverse()) {
      const {x,y,ux,uy,dpr}=handle;
      const dx=(clientX-box.left)*rx-x,dy=(clientY-box.top)*ry-y;
      if (handle.field) {
        if (Math.hypot(dx,dy)<=10*dpr) return {...handle,rx,ry};
        continue;
      }
      const along=dx*ux+dy*uy,distance=Math.abs(dx*uy-dy*ux);
      if (along<19*dpr || along>72*dpr || distance>8*dpr || distance>=nearest) continue;
      hit={...handle,rx,ry};nearest=distance;
    }
    return hit;
  }
  function redraw() {
    if (!disposed && !scheduled) scheduled=win.requestAnimationFrame(drawNow);
  }
  function signalView(view) {
    if (view!==state.view) {state.view=view;onCameraChange?.(view);}
  }
  function orbit(dx,dy) {
    state.yaw+=dx*.009;
    state.elevation=clamp(state.elevation+dy*.009,-Math.PI/2,Math.PI/2);
    signalView('custom');redraw();
  }
  function zoomBy(factor,anchor) {
    if (!Number.isFinite(factor) || factor<=0) return;
    const next=clamp(state.zoom*factor,.2,6);
    if (next===state.zoom) return;
    if (anchor) {
      const ratio=next/state.zoom,box=canvas.getBoundingClientRect();
      const x=anchor[0]-box.width*.5,y=anchor[1]-box.height*.475;
      state.panX=x-(x-state.panX)*ratio;state.panY=y-(y-state.panY)*ratio;
    }
    state.zoom=next;onZoom?.(Math.round(next*100));redraw();
  }
  function setView(view) {
    if (!Object.hasOwn(views,view)) return;
    [state.yaw,state.elevation]=views[view];signalView(view);redraw();
  }
  function setRotation(yaw,elevation) {
    state.yaw=yaw*rad;state.elevation=elevation*rad;
    signalView('custom');redraw();
  }
  function fit() {
    cameraScene=null;state.panX=0;state.panY=0;state.zoom=1;onZoom?.(100);redraw();
  }
  function hit(x,y) {
    if (!scene || !frame) return;
    const box=canvas.getBoundingClientRect();
    const px=Math.floor((x-box.left)*frame.width/box.width),py=Math.floor((y-box.top)*frame.height/box.height);
    if (px<0||py<0||px>=frame.width||py>=frame.height) return;
    const index=py*frame.width+px, owner=frame.owner[index];
    if (!owner) return;
    const {distance,perspective,right,down,scale}=frameCamera;
    // Camera-facing plane through the selected surface pixel. Its depth stays
    // fixed while the pointer moves, including under perspective projection.
    const q=perspective?distance/Math.max(distance*.05,distance-frame.depth[index]):1;
    return {id:scene.parts[owner-1].id,right,down,sx:frame.width/(box.width*scale*q),sy:frame.height/(box.height*scale*q)};
  }
  function pick(id) {
    state.selected=id??null;
    onSelect?.(state.selected);redraw();
  }
  function panelFeedback(value) {
    feedback=value;
    onPanelFeedback?.(value);redraw();
  }
  function endPanel(allowMove) {
    const result=gesture?.result;
    if (!result) return;
    previewScene=null;
    if (allowMove && !result.error && result.changed) {
      cameraScene??=scene;
      committingPanel=true;
      try {onPanelMove(result.model);} finally {committingPanel=false;}
    }
    panelFeedback(allowMove
      ? {phase:'end',highlight:result.error?null:result.highlight,error:result.error,id:result.id}
      : null);
    gesture.result=null;gesture.panel=null;
  }
  function dragPanel(p) {
    const {id,right,down,sx,sy,axis,field,direction,ux,uy,rx,ry,length}=gesture.panel;
    const x=p[0]-gesture.start[0],y=p[1]-gesture.start[1];
    const delta=axis===undefined?right.map((v,i)=>v*x*sx+down[i]*y*sy)
      :zero.map((_,i)=>i===axis?(x*rx*ux+y*ry*uy)/length:0);
    const result=field?resizePanelPreview(model,id,field,delta[axis],gesture.result?.held,state.hidden,direction):
      movePanelPreview(model,id,delta,gesture.result?.held,state.hidden,axis);
    previewScene=result.model===model?null:buildScene(result.model,previewScene);
    gesture.last=p;gesture.result={...result,id};
    panelFeedback({...result,id,field,phase:'drag'});
  }
  const listen=(event,listener,options={})=>canvas.addEventListener(event,listener,{...options,signal:events.signal});
  const coords=e=>[e.clientX,e.clientY];
  const length=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const middle=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  listen('pointerdown',e=>{
    if (e.button>2) return;
    canvas.focus({preventScroll:true});canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,coords(e));
    if (pointers.size===1) {
      dragged=false;
      gesture={start:coords(e),last:coords(e),button:e.button,
        pan:e.button!==1&&(e.shiftKey||e.button===2||state.mode==='pan')};
      if (onPanelMove && model?.templateId==='free' && !gesture.pan && e.button===0 && e.pointerType==='mouse'
          && state.spread===0 && !spreadAnimation) {
        if (scheduled) drawNow();
        gesture.panel=hitAxis(...gesture.start)??hit(...gesture.start);
        if (gesture.panel) {
          pick(gesture.panel.id);
          if (!model.source.panels.some(panel=>panel.id===gesture.panel.id)) gesture.panel=null;
          if (feedback) panelFeedback(null);
        }
      }
    } else {
      endPanel(false);gesture.panel=null;dragged=true;
    }
    canvas.style.cursor='grabbing';e.preventDefault();
  });
  listen('pointermove',e=>{
    if (!pointers.has(e.pointerId) || !gesture) return;
    const p=coords(e),old=[...pointers.values()];
    pointers.set(e.pointerId,p);
    const current=[...pointers.values()];
    if (current.length===2) {
      const a=middle(...old),b=middle(...current);
      state.panX+=b[0]-a[0];state.panY+=b[1]-a[1];
      const size=length(...old);
      if (size>3) zoomBy(length(...current)/size);
      redraw();return;
    }
    if (!dragged && length(gesture.start,p)<4) return;
    dragged=true;
    if (gesture.panel) {
      dragPanel(p);
      return;
    }
    if (gesture.cancelled) return;
    const dx=p[0]-gesture.last[0],dy=p[1]-gesture.last[1];
    if (gesture.pan) {state.panX+=dx;state.panY+=dy;redraw();}
    else orbit(dx,dy);
    gesture.last=p;
  });
  const endPointer=(e,allowPick)=>{
    if (!pointers.has(e.pointerId)) return;
    if (allowPick && gesture.panel && length(gesture.last,coords(e))>0 && (dragged || length(gesture.start,coords(e))>=4)) {
      dragPanel(coords(e));dragged=true;
    }
    if (gesture.result) endPanel(allowPick);
    else if (allowPick && !dragged && !gesture.pan && gesture.button===0 && gesture.panel?.axis===undefined) {
      const selected=hit(e.clientX,e.clientY)?.id;
      if (!selected && feedback) panelFeedback(null);
      pick(selected);
    }
    pointers.delete(e.pointerId);
    const remaining=[...pointers.values()];
    if (remaining.length) {gesture.start=gesture.last=remaining[0];dragged=true;}
    else {gesture=null;canvas.style.cursor=state.mode==='select'?'default':'grab';}
  };
  listen('pointerup',e=>endPointer(e,true));
  listen('pointercancel',e=>endPointer(e,false));
  listen('lostpointercapture',e=>endPointer(e,false));
  listen('contextmenu',e=>e.preventDefault());
  listen('auxclick',e=>{if(e.button===1)e.preventDefault();});
  listen('wheel',e=>{
    e.preventDefault();
    if (gesture?.panel) return;
    const box=canvas.getBoundingClientRect();
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?box.height:1);
    zoomBy(Math.exp(-clamp(delta,-600,600)*.0015),[e.clientX-box.left,e.clientY-box.top]);
  },{passive:false});
  listen('keydown',e=>{
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (gesture?.panel || gesture?.cancelled) {
      if (e.key==='Escape') {
        endPanel(false);gesture.panel=null;gesture.cancelled=true;dragged=true;
      }
      e.preventDefault();e.stopPropagation();return;
    }
    const keys={ArrowLeft:()=>orbit(-12,0),ArrowRight:()=>orbit(12,0),ArrowUp:()=>orbit(0,8),ArrowDown:()=>orbit(0,-8),
      '+':()=>zoomBy(1.2),'=':()=>zoomBy(1.2),'-':()=>zoomBy(1/1.2),Home:()=>{setView('iso');fit();},
      Escape:()=>{panelFeedback(null);pick(null);}};
    if (Object.hasOwn(keys,e.key)) {e.preventDefault();keys[e.key]();}
  });
  const observer=new win.ResizeObserver(redraw);observer.observe(container);
  return {
    setModel(value) {
      if (value===model) return;
      if (!committingPanel) {
        cameraScene=null;
        if (gesture?.panel) {endPanel(false);gesture.panel=null;gesture.cancelled=true;}
        if (feedback) panelFeedback(null);
      }
      scene=buildScene(value,scene);model=value;
      const ids=new Set(scene?.parts.map(part=>part.id));
      state.hidden=new Set([...state.hidden].filter(id=>ids.has(id)));
      if (!ids.has(state.selected)) state.selected=null;
      redraw();
    },
    setSelected(id) {state.selected=id || null;redraw();},
    setExploded(value,{animate=false,mode=state.disassemblyMode}={}) {
      const t=Number(value);
      if (!Number.isFinite(t)) return;
      const to=clamp(t,0,1);
      if (mode!==state.disassemblyMode) {
        state.disassemblyMode=mode;
        state.spread=0;
        spreadAnimation=null;
        if (animate && !reducedMotion.matches) onSpread?.(0);
      }
      if (to>0 && feedback) panelFeedback(null);
      if (animate && !reducedMotion.matches && to!==state.spread) {
        const classic=mode==='classic';
        if (scene && !classic) prepareDisassembly(scene);
        const duration=classic?250:240+Math.abs(to-state.spread)*Math.min(2850,1150+(scene?.parts.length??1)*110);
        spreadAnimation={from:state.spread,to,start:win.performance.now(),duration};
      } else {
        spreadAnimation=null;
        state.spread=to;
        onSpread?.(to);
      }
      redraw();
    },
    setMode(mode) {
      if (!['orbit','pan','select'].includes(mode)) return;
      state.mode=mode;canvas.style.cursor=mode==='select'?'default':'grab';
    },
    setDimensions(value) {state.dimensions=!!value;redraw();},
    setHidden(ids) {
      state.hidden=new Set(ids || []);
      const pair=feedback?.highlight?.pair;
      if (pair && (state.hidden.has(pair.tab)||state.hidden.has(pair.slot))) panelFeedback(null);
      redraw();
    },
    setRenderStyle(style) {if (['solid','transparent','wireframe'].includes(style)) {state.style=style;redraw();}},
    setProjection(projection) {if (['orthographic','perspective'].includes(projection)) {state.projection=projection;redraw();}},
    setLighting(value) {if (Number.isFinite(value)) {state.lighting=clamp(value,.3,1.6);redraw();}},
    setBackground(color) {state.background=color || '';redraw();},
    fit,setView,setRotation,zoomBy,
    exportImage({background='#f5f4ef',assembled=false}={}) {
      drawNow();
      const output=document.createElement('canvas');output.width=canvas.width;output.height=canvas.height;
      const out=output.getContext('2d');if (background) {out.fillStyle=background;out.fillRect(0,0,output.width,output.height);}
      if (assembled && scene) {
        const dpr=canvas.width/canvas.getBoundingClientRect().width;
        paintModel(out,output.width,output.height,dpr,0,true);
        // The raster reuses its owner buffer, so restore the interactive frame.
        drawNow();
      } else out.drawImage(canvas,0,0);
      return new Promise((resolve,reject)=>output.toBlob(blob=>blob?resolve(blob):reject(new Error('Не удалось создать PNG.')),'image/png'));
    },
    destroy(){disposed=true;observer.disconnect();events.abort();if(scheduled) win.cancelAnimationFrame(scheduled);raster.clear();canvas.remove();}
  };
}
