import {cuttingModel,partArea} from '../geometry/engine.js';

const NS='http://www.w3.org/2000/svg';
const mono='var(--mono, Consolas, monospace)';
const ink='var(--active-text, #335c42)';
const subdued='var(--sub, #647267)';
const clamp=(value,low,high)=>Math.max(low,Math.min(high,value));
const number=value=>Number(value.toFixed(2)).toLocaleString('ru-RU');

/** Coordinates are passed directly to SVG, in the same order as the cutting export. */
export function contourPath(part) {
  return [part.outline,...part.holes].map(ring=>ring.map(([x,y],index)=>(index?'L':'M')+x+' '+y).join(' ')+' Z').join(' ');
}

/** Preview placement is independent of physical sheet placement. A row layout is
 * chosen at fit scale while reserving screen space for inscriptions and dimensions. */
export function arrangeDrawing(parts,width,height,dimensions=false) {
  if (!parts.length) return {items:[],scale:1};
  const padX=Math.min(width*.12,54),padY=Math.min(height*.14,57);
  const insetX=dimensions?35:17, insetY=dimensions?47:27;
  let best;
  for (let cols=1;cols<=Math.min(parts.length,8);cols++) {
    const rows=[];
    for (let i=0;i<parts.length;i+=cols) rows.push(parts.slice(i,i+cols));
    const maxH=rows.map(row=>Math.max(...row.map(p=>p.height)));
    const scale=Math.max(.001,Math.min(
      ...rows.map(row=>(width-2*padX-insetX*row.length)/row.reduce((sum,p)=>sum+p.width,0)),
      (height-2*padY-insetY*rows.length)/maxH.reduce((a,b)=>a+b,0)
    ));
    if (!best || scale>best.scale) best={rows,maxH,scale};
  }
  const {rows,maxH,scale}=best, items=[];
  const totalH=maxH.reduce((sum,h)=>sum+h*scale+insetY,0);
  let y=(height-totalH)/2;
  rows.forEach((row,index)=>{
    const rowW=row.reduce((sum,p)=>sum+p.width*scale+insetX,0);
    let x=(width-rowW)/2+insetX/3;
    for (const part of row) {
      items.push({part,x,y:y+17+(maxH[index]-part.height)*scale/2,scale,copy:1});
      x+=part.width*scale+insetX;
    }
    y+=maxH[index]*scale+insetY;
  });
  return {items,scale};
}

export function sheetDrawing(model,layout,index,width,height) {
  const sheet=layout?.sheets?.[index];
  if (!sheet) return null;
  const padX=Math.min(width*.14,59),padY=Math.min(height*.18,66);
  const scale=Math.max(.001,Math.min((width-2*padX)/layout.sheetWidth,(height-2*padY)/layout.sheetHeight));
  const w=layout.sheetWidth*scale,h=layout.sheetHeight*scale,x=(width-w)/2,y=(height-h)/2;
  const byId=new Map(cuttingModel(model,layout.kerf).parts.map(p=>[p.id,p]));
  const areas=new Map(model.parts.map(p=>[p.id,partArea(p)]));
  let cutArea=0;
  const items=sheet.placements.flatMap(placement=>{
    const part=byId.get(placement.partId);
    if (!part) return [];
    cutArea+=areas.get(part.id);
    return [{part,x:x+placement.x*scale,y:y+placement.y*scale,scale,copy:placement.copy}];
  });
  return {items,scale,x,y,w,h,utilization:100*cutArea/(layout.sheetWidth*layout.sheetHeight)};
}

export function createDrawing(container,{onSelect,onZoom}={}) {
  const document=container.ownerDocument,win=document.defaultView;
  function svg(tag,attributes={},contents) {
    const element=document.createElementNS(NS,tag);
    for (const [name,value] of Object.entries(attributes)) element.setAttribute(name,String(value));
    if (contents!==undefined) element.textContent=contents;
    return element;
  }
  const surface=svg('svg',{width:'100%',height:'100%',tabindex:0,role:'group','aria-label':'Чертёж деталей'});
  surface.style.cssText='display:block;touch-action:none;user-select:none;outline-offset:-3px;overflow:hidden';
  const group=svg('g');
  surface.append(group);container.append(surface);
  const state={mode:'drawing',model:null,layout:null,sheet:0,selected:null,dims:false,tool:'select',zoom:1,px:0,py:0};
  let width=0,height=0,scheduled=0,disposed=false,records=[];
  const events=new win.AbortController(), pointers=new Map();
  let gesture=null;
  function label(parent,x,y,contents,attrs={}) {
    const node=svg('text',{x,y,'pointer-events':'none','font-size':11,'font-family':'inherit',fill:subdued,...attrs},contents);
    parent.append(node);return node;
  }
  function dimension(parent,x1,y1,x2,y2,value,side) {
    const horizontal=y1===y2,len=horizontal?x2-x1:y2-y1;
    if (Math.abs(len)<24) return;
    const ox=horizontal?0:side*8,oy=horizontal?side*8:0;
    const ax=x1+ox,ay=y1+oy,bx=x2+ox,by=y2+oy;
    const dx=horizontal?1:0,dy=horizontal?0:1;
    let path='M'+ax+' '+ay+' L'+bx+' '+by+' ';
    for (const [x,y] of [[x1,y1],[x2,y2]]) {
      path+='M'+(x+ox*.3)+' '+(y+oy*.3)+' L'+(x+ox*1.36)+' '+(y+oy*1.36)+' ';
      path+='M'+(x+ox-dx*2-dy*2)+' '+(y+oy-dy*2+dx*2)+' l'+(dx*4+dy*4)+' '+(dy*4-dx*4)+' ';
    }
    parent.append(svg('path',{d:path,stroke:subdued,'stroke-width':.7,'vector-effect':'non-scaling-stroke',fill:'none'}));
    const tx=(ax+bx)/2+(horizontal?0:side*9),ty=(ay+by)/2+(horizontal?side*9:0);
    label(parent,tx,ty,number(value),{'font-family':mono,'text-anchor':'middle','dominant-baseline':'middle',
      'font-size':9.5,...(!horizontal?{transform:'rotate(-90 '+tx+' '+ty+')'}:{})});
  }
  function partVisual(item,isSheet) {
    const {part,x,y,scale,copy}=item,w=part.width*scale,h=part.height*scale;
    const select=svg('g',{'data-part':part.id,'data-copy':copy,role:'button',tabindex:0,
      'aria-label':part.name+' · '+number(part.width)+' × '+number(part.height)+' мм'});
    select.style.cursor=state.tool==='pan'?'grab':'pointer';
    select.append(svg('title',{},part.name+' · '+number(part.width)+' × '+number(part.height)+' мм'));
    const path=svg('path',{d:contourPath(part),transform:'translate('+x+' '+y+') scale('+scale+')',
      'fill-rule':'evenodd','vector-effect':'non-scaling-stroke','stroke-linejoin':'round'});
    select.append(path);
    const labelLength=Math.max(5,Math.floor((w-4)/6));
    const title=part.name.length>labelLength?part.name.slice(0,labelLength-1)+'…':part.name;
    if (!isSheet || (w>47 && h>22)) {
      label(select,isSheet?x+w/2:x,isSheet?y+h/2:y-6,title,{
        'font-weight':500,'font-size':isSheet?9.5:11,'text-anchor':isSheet?'middle':'start',
        'dominant-baseline':isSheet?'central':'auto',fill:ink});
    }
    group.append(select);
    let dims=null;
    if (state.dims) {
      dims=svg('g',{'pointer-events':'none','data-dimensions':part.id});
      dimension(dims,x,y+h,x+w,y+h,part.width,1);
      dimension(dims,x+w,y,x+w,y+h,part.height,1);
      group.append(dims);
    }
    records.push({id:part.id,path,select,dims,isSheet});
  }
  function colorSelection() {
    for (const {id,path,select,dims,isSheet} of records) {
      const selected=id===state.selected;
      select.setAttribute('aria-pressed',String(selected));
      path.setAttribute('fill',selected?'var(--active,#e1eadb)':isSheet?'var(--shade,#f1f2e9)':'var(--paper,#fffef8)');
      path.setAttribute('stroke',selected?ink:'var(--sub,#647267)');
      path.setAttribute('stroke-width',selected?2:1.15);
      if (dims && isSheet) dims.style.display=selected?'':'none';
    }
  }
  function transform() {
    group.setAttribute('transform','translate('+(state.px+width*(1-state.zoom)/2)+' '+(state.py+height*(1-state.zoom)/2)+') scale('+state.zoom+')');
  }
  function render() {
    scheduled=0;
    if (disposed) return;
    const box=surface.getBoundingClientRect();
    width=box.width;height=box.height;
    if (width<1 || height<1) return;
    surface.setAttribute('viewBox','0 0 '+width+' '+height);
    group.replaceChildren();records=[];transform();
    if (!state.model) return;
    if (state.mode==='drawing') {
      const {items}=arrangeDrawing(state.model.parts,width,height,state.dims);
      for (const item of items) partVisual(item,false);
    } else {
      const sheet=sheetDrawing(state.model,state.layout,state.sheet,width,height);
      if (!sheet) {
        label(group,width/2,height/2,'Раскладка недоступна',{'font-size':13,'text-anchor':'middle'});
        return;
      }
      const {x,y,w,h,items,scale,utilization}=sheet;
      group.append(svg('rect',{x,y,width:w,height:h,fill:'var(--paper,#fffef8)',stroke:'var(--sub,#68796e)','stroke-width':1.15}));
      const m=state.layout.margin*scale;
      if (m>1 && w>2*m && h>2*m) group.append(svg('rect',{x:x+m,y:y+m,width:w-2*m,height:h-2*m,fill:'none',
        stroke:'var(--grid,#c8ccbc)','stroke-dasharray':'3 3','stroke-width':1}));
      const gauge=state.model.templateId==='free' && items.length?' · толщина '+number(items[0].part.thickness)+' мм':'';
      label(group,x,y-10,'Лист '+(state.sheet+1)+' · '+number(state.layout.sheetWidth)+' × '+number(state.layout.sheetHeight)+' мм'+gauge,{'font-family':mono,'font-size':10});
      if (w>255) label(group,x+w,y-10,'Использовано '+number(utilization)+'%',{'font-family':mono,'font-size':10,'text-anchor':'end'});
      for (const item of items) partVisual(item,true);
      if (state.dims) {
        dimension(group,x,y+h,x+w,y+h,state.layout.sheetWidth,1);
        dimension(group,x+w,y,x+w,y+h,state.layout.sheetHeight,1);
      }
    }
    colorSelection();
  }
  function redraw() {if (!disposed && !scheduled) scheduled=win.requestAnimationFrame(render);}
  function fit() {
    state.px=0;state.py=0;state.zoom=1;transform();onZoom?.(100);
  }
  function zoomBy(factor,x=width/2,y=height/2) {
    if (!Number.isFinite(factor) || factor<=0) return;
    const next=clamp(state.zoom*factor,.12,12),ratio=next/state.zoom;
    const anchorX=x-width/2,anchorY=y-height/2;
    state.px=anchorX-(anchorX-state.px)*ratio;state.py=anchorY-(anchorY-state.py)*ratio;
    state.zoom=next;transform();onZoom?.(Math.round(next*100));
  }
  function choose(id) {state.selected=id || null;colorSelection();onSelect?.(state.selected);}
  function local(e) {const box=surface.getBoundingClientRect();return [e.clientX-box.left,e.clientY-box.top];}
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const listen=(type,fn,opts={})=>surface.addEventListener(type,fn,{...opts,signal:events.signal});
  listen('pointerdown',e=>{
    if (e.button>2) return;
    const p=local(e),target=e.target.closest?.('[data-part]'),pan=state.tool==='pan'||e.shiftKey||e.button!==0;
    pointers.set(e.pointerId,p);surface.setPointerCapture(e.pointerId);
    surface.focus({preventScroll:true});
    if (pointers.size===1) gesture={id:target?.dataset.part,pan:pan||!target,start:p,last:p,dragged:false,canPick:!pan};
    else gesture.dragged=true;
    e.preventDefault();
  });
  listen('pointermove',e=>{
    if (!gesture || !pointers.has(e.pointerId)) return;
    const previous=[...pointers.values()],p=local(e);pointers.set(e.pointerId,p);
    const all=[...pointers.values()];
    if (all.length===2) {
      const a=mid(...previous),b=mid(...all),prevLength=distance(...previous);
      if (prevLength>2) zoomBy(distance(...all)/prevLength,...a);
      state.px+=b[0]-a[0];state.py+=b[1]-a[1];transform();return;
    }
    if (!gesture.dragged && distance(gesture.start,p)<4) return;
    gesture.dragged=true;
    if (gesture.pan) {state.px+=p[0]-gesture.last[0];state.py+=p[1]-gesture.last[1];transform();}
    gesture.last=p;
  });
  function release(e,pick) {
    if (!gesture || !pointers.has(e.pointerId)) return;
    if (pick && gesture.canPick && !gesture.dragged) choose(gesture.id);
    pointers.delete(e.pointerId);
    if (pointers.size) {gesture.start=gesture.last=[...pointers.values()][0];gesture.dragged=true;gesture.pan=true;}
    else gesture=null;
  }
  listen('pointerup',e=>release(e,true));listen('pointercancel',e=>release(e,false));listen('lostpointercapture',e=>release(e,false));
  listen('contextmenu',e=>e.preventDefault());
  listen('wheel',e=>{
    e.preventDefault();
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?height:1);
    zoomBy(Math.exp(-clamp(delta,-600,600)*.0015),...local(e));
  },{passive:false});
  listen('keydown',e=>{
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key==='Enter'||e.key===' ') {
      const id=e.target.closest?.('[data-part]')?.dataset.part;
      if (!id) return;choose(id);
    } else if (e.key==='Home') fit();
    else if (e.key==='+' || e.key==='=') zoomBy(1.2);
    else if (e.key==='-') zoomBy(1/1.2);
    else if (e.key==='Escape') choose(null);
    else if (e.key.startsWith('Arrow')) {
      state.px+=e.key==='ArrowRight'?20:e.key==='ArrowLeft'?-20:0;
      state.py+=e.key==='ArrowDown'?20:e.key==='ArrowUp'?-20:0;transform();
    } else return;
    e.preventDefault();
  });
  const observer=new win.ResizeObserver(redraw);observer.observe(container);
  return {
    setModel(model){if (state.model!==model) {state.model=model;redraw();}},
    setMode(mode){
      if (!['drawing','layout'].includes(mode)||state.mode===mode) return;
      state.mode=mode;surface.setAttribute('aria-label',mode==='drawing'?'Чертёж деталей':'Раскладка деталей на листе');fit();redraw();
    },
    setSelected(id){state.selected=id || null;colorSelection();},
    setDimensions(value){if (state.dims!==!!value) {state.dims=!!value;redraw();}},
    setLayout(layout){state.layout=layout;state.sheet=clamp(state.sheet,0,Math.max(0,(layout?.sheets.length||1)-1));redraw();},
    setSheet(index){
      if (!Number.isInteger(index)) return;
      const next=clamp(index,0,Math.max(0,(state.layout?.sheets.length||1)-1));
      if (next!==state.sheet) {state.sheet=next;fit();redraw();}
    },
    setTool(tool){if (!['pan','select'].includes(tool)) return;state.tool=tool;surface.style.cursor=tool==='pan'?'grab':'default';
      for (const {select} of records) select.style.cursor=tool==='pan'?'grab':'pointer';},
    zoomBy,fit,
    destroy(){disposed=true;observer.disconnect();events.abort();if (scheduled) win.cancelAnimationFrame(scheduled);surface.remove();}
  };
}
