import test from 'node:test';
import {checkSheet,readDxf,readSvg} from './export-checks.mjs';
import assert from 'node:assert/strict';
import {BOTTOM_JOINT_ENGINE_VERSION, LEGACY_ENGINE_VERSION, LID_EARS_ENGINE_VERSION, SLOTTED_LID_ENGINE_VERSION, TEMPLATES, generateProject, openHingedBox, organizerCellSize, organizerOuterSize, validateParams, validateGeometry, layoutParts, validateLayout, toWorld, partArea} from '../geometry/engine.js';
import {exportSVG, exportDXF, exportCSV, exportPartSVG, exportPartDXF, exportOrganizerAssembly, exportAssembly} from '../geometry/export.js';
import {buildScene} from '../studio/viewport-mesh.js';

const close = (a,b,tolerance=1e-6) => assert.ok(Math.abs(a-b)<=tolerance,`${a} differs from ${b}`);
const getPart = (model,id) => model.parts.find(part=>part.id===id);
const ringCount = model => model.parts.reduce((count,p)=>count+p.holes.length+1,0);

test('просветы всех ячеек совпадают с поверхностями 3D-меша',()=>{
  for(const [dividers,cellWidth,cellDepth,thickness,width] of [[2,60,100,3,192],[0,60.25,100.5,4,68.25],[4,30.125,75.75,2.5,165.625]]){
    const outer=organizerOuterSize({cellWidth,cellDepth,thickness,dividers});
    assert.equal(outer.width,width);
    for(const version of [LEGACY_ENGINE_VERSION,BOTTOM_JOINT_ENGINE_VERSION,undefined]){
      const model=generateProject('organizer',{...outer,thickness,dividers},version);
      assert.deepEqual(validateGeometry(model),[]);
      const measured=organizerCellSize(model);
      close(measured.cellWidth,cellWidth);
      close(measured.cellDepth,cellDepth);
      const meshes=buildScene(model).parts;
      const sides=['left',...Array.from({length:dividers},(_,i)=>'divider-'+(i+1)),'right']
        .map(id=>meshes.find(mesh=>mesh.id===id).box);
      for(let i=1;i<sides.length;i++) close(sides[i].min[0]-sides[i-1].max[0],cellWidth);
      const front=meshes.find(mesh=>mesh.id==='front').box;
      const back=meshes.find(mesh=>mesh.id==='back').box;
      close(back.min[1]-front.max[1],cellDepth);
      assert.equal(getPart(model,'bottom').holes.length,2*dividers);
    }
  }
});

test('the lid slides in the side slots and the wall tabs interlock with the upper frame',()=>{
  for (const input of [{},{width:25,depth:25,height:15,thickness:1},{width:200,depth:200,height:200,thickness:25}]){
    const model=generateProject('sliding-lid-box',input,SLOTTED_LID_ENGINE_VERSION);
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(model.parts.length,7);
    const front=getPart(model,'front'), lid=getPart(model,'lid');
    const frame=getPart(model,'lid-frame'), side=getPart(model,'left');
    const [x,y,z]=lid.frame.origin;
    assert.equal(frame.holes.length,1);
    assert.equal(lid.holes.length,0);
    assert.ok(frame.outline.some(([px,py])=>px===frame.width/2 && py>0));
    assert.equal(y,0);
    assert.ok(front.height<z);
    const t=lid.thickness, middle=model.params.depth/2;
    assert.equal(pointInside(side.outline,middle,z+t/2),false);
    assert.equal(pointInside(side.outline,middle,z-0.1),true);
    assert.equal(pointInside(side.outline,middle,z+t+0.5),true);
    assert.equal(pointInside(side.outline,middle,frame.frame.origin[2]+t/2),true);
    assert.equal(pointInside(frame.outline,t/2,middle),false);
    close(x,0.4);
    close(frame.width-x-lid.width,0.4);
    assert.ok(Math.min(...frame.holes[0].map(([px])=>px))>x);
    assert.ok(Math.max(...frame.holes[0].map(([px])=>px))<x+lid.width);
  }
});

test('Вставные направляющие входят в три сквозных паза и поддерживают крышку под рамкой',()=>{
  for(const input of [{},{width:180,depth:182,height:65,thickness:3.175},
    {width:25,depth:25,height:15,thickness:1},{width:200,depth:200,height:200,thickness:25}]){
    const model=generateProject('sliding-lid-box',input);
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(model.parts.length,9);
    const lid=getPart(model,'lid'), frame=getPart(model,'lid-frame'), front=getPart(model,'front');
    const [x,,floor]=lid.frame.origin, top=frame.frame.origin[2], t=lid.thickness;
    close(x,t+.4);
    close(top-floor-t,.4);
    assert.ok(front.height<floor);
    for(const id of ['left','right']){
      const wall=getPart(model,id), rail=getPart(model,'rail-'+id+'-lower');
      const right=id==='right';
      const [rx,ry,rz]=rail.frame.origin;
      const wallX=wall.frame.origin[0]+t/2;
      const lidEdge=right?x+lid.width:x;
      close(rz+t,floor);
      assert.equal(wall.holes.length,3);
      for(const [[a,slotZ],[b]] of wall.holes){
        close(slotZ,rz);
        const y=(a+b)/2;
        assert.ok(pointInside(rail.outline,wallX-rx,y-ry));
        assert.ok(pointInside(rail.outline,lidEdge-rx,y-ry));
        assert.ok(pointInside(wall.outline,y,floor+t/2));
        assert.ok(pointInside(wall.outline,y,top+t/2));
        assert.equal(pointInside(frame.outline,wallX,y),false);
        assert.ok(pointInside(frame.outline,lidEdge,y));
        assert.equal(pointInside(rail.outline,wallX-rx,a-ry-.01),false);
      }
      assert.equal(readDxf(exportPartDXF(model,id)).polygons.length,4);
    }
  }
});

function pointInside(ring,x,y) {
  let winding=0;
  for (let i=0;i<ring.length;i++) {
    const [x1,y1]=ring[i], [x2,y2]=ring[(i+1)%ring.length];
    const cross=(x2-x1)*(y-y1)-(x-x1)*(y2-y1);
    if (y1<=y && y2>y && cross>0) winding++;
    if (y1>y && y2<=y && cross<0) winding--;
  }
  return winding!==0;
}

test('phone stand tenons fill the matching through-slots on both sides',()=>{
  for (const params of [{},{thickness:3.175},{width:150,depth:130,height:200,thickness:25}]){
    const model=generateProject('phone-stand',params);
    assert.deepEqual(validateGeometry(model),[]);
    const {width,thickness:t}=model.params;
    const [left,right,backrest,brace]=model.parts;
    assert.equal(left.holes.length,3);
    assert.deepEqual(left.holes,right.holes);
    for (const [index,slot] of left.holes.entries()){
      const part=index<2?backrest:brace;
      const [a,b,c,d]=slot;
      const length=Math.hypot(b[0]-a[0],b[1]-a[1]);
      close(Math.hypot(d[0]-a[0],d[1]-a[1]),t);
      const v=(a[0]-part.frame.origin[1])*part.frame.v[1]+(a[1]-part.frame.origin[2])*part.frame.v[2];
      assert.ok(pointInside(part.outline,t/2,v+length/2));
      assert.ok(pointInside(part.outline,width-t/2,v+length/2));
      assert.equal(pointInside(part.outline,t/2,v-0.01),false);
      assert.equal(pointInside(part.outline,width-t/2,v+length+0.01),false);
      close(Math.hypot(c[0]-d[0],c[1]-d[1]),length);
    }
  }
});

for (const t of TEMPLATES) {
  test(`${t.id} has a complete, reproducible assembly at its documented outside dimensions`,()=>{
    const model=generateProject(t.id), second=generateProject(t.id);
    assert.deepEqual(model,second);
    assert.deepEqual(validateGeometry(model),[]);
    const points=model.parts.flatMap(part=>part.outline.flatMap(p=>[toWorld(part.frame,p),toWorld(part.frame,p,part.thickness)]));
    const dimensions=[model.params.width,model.params.depth,model.params.height];
    for (let axis=0;axis<3;axis++) {
      close(Math.min(...points.map(p=>p[axis])),0);
      const overhang=t.id==='hinged-box' && axis===0 ? model.params.thickness : 0;
      close(Math.max(...points.map(p=>p[axis])),dimensions[axis]+overhang);
    }
    const layout=layoutParts(model);
    assert.deepEqual(validateLayout(model,layout),[]);
    assert.deepEqual(layout,layoutParts(model));
    assert.ok(layout.utilization>0 && layout.utilization<=100);
    close(layout.area+layout.remainingArea,layout.sheets.length*layout.sheetWidth*layout.sheetHeight);
  });

  test(`${t.id} retains every contour at millimetre scale in SVG and DXF`,()=>{
    const model=generateProject(t.id), layout=layoutParts(model);
    let count=0;
    for (const sheet of layout.sheets) {
      count+=checkSheet(model,layout,sheet,exportSVG(model,layout,sheet.index),exportDXF(model,layout,sheet.index));
    }
    assert.equal(count,ringCount(model));
  });
}

test('gift bag clip tips clear the face and can deflect past the slot edge',()=>{
  const {parts,params:{thickness:t}}=generateProject('gift-bag');
  const [bottom,,front,left,right]=parts;
  assert.equal(bottom.holes.length,6);
  for (const [index,side] of [left,right].entries()) {
    const facePoints=side.outline.map(point=>{
      const delta=toWorld(side.frame,point).map((value,i)=>value-front.frame.origin[i]);
      return [front.frame.v,front.frame.n].map(axis=>axis.reduce((sum,value,i)=>sum+value*delta[i],0));
    });
    const slots=front.holes.slice(1+index*2,3+index*2);
    for (const [[,low],,,[,high]] of slots) {
      const tips=facePoints.filter(([v,n])=>n>t && v>low && v<high+t);
      const peak=Math.max(...tips.map(([v])=>v));
      assert.ok(peak>high);
      assert.ok(tips.some(([,n])=>n>1.5*t));
      assert.ok(peak-0.22*t<high);
      assert.ok(Math.min(...tips.map(([v])=>v))-0.22*t>low);
    }
  }
});

test('hinged box tabs rotate in matching wall holes and keep the same cut contours',()=>{
  const t=3.175;
  for(const leaves of [1,2]){
    const closed=generateProject('hinged-box',{thickness:t,leaves});
    const opened=openHingedBox(closed);
    assert.deepEqual(validateGeometry(opened),[]);
    for(const wallId of ['front','back']){
      const wall=getPart(closed,wallId);
      assert.equal(wall.holes.length,leaves);
      for(const part of [closed,opened].flatMap(model=>model.parts.slice(5))){
        const tabX=part.outline.filter(([x])=>x>0 && x<2*t);
        const tabEdge=(part.frame.v[1]===(wallId==='front'?1:-1) ? Math.min : Math.max)(...tabX.map(([,y])=>y));
        const vertices=tabX.filter(([,y])=>y===tabEdge);
        assert.equal(vertices.length,2);
        const corners=vertices.flatMap(point=>[0,t].map(h=>toWorld(part.frame,point,h)));
        assert.ok(corners.every(([,y])=>y>=(wallId==='front'?0:closed.params.depth-t) &&
          y<=(wallId==='front'?t:closed.params.depth)));
        assert.ok(wall.holes.some(ring=>corners.every(([x,,z])=>pointInside(ring,x,z))));
      }
    }
    assert.deepEqual(opened.parts.map(p=>p.outline),closed.parts.map(p=>p.outline));
    assert.equal(opened.parts.length,5+leaves);
    assert.notDeepEqual(opened.parts.at(-1).frame,closed.parts.at(-1).frame);
  }
  for(const thickness of [1,1.11,3.175,25]){
    const model=generateProject('hinged-box',{
      width:Math.max(25,12*thickness),depth:Math.max(25,6*thickness),
      height:Math.max(15+1.7*thickness,6*thickness),thickness,
    });
    assert.deepEqual(validateGeometry(model),[]);
  }
  assert.ok(validateParams('hinged-box',{leaves:3}).some(issue=>issue.field==='leaves'));
});

test('double leaves share a straight seam along their entire closing edge',()=>{
  const dimensions={width:173.35,depth:102.7,thickness:3.175,leaves:2};
  const model=generateProject('hinged-box',dimensions);
  const edges=model.parts.slice(-2).map(part=>part.outline.filter(([x])=>x===part.width)
    .map(point=>toWorld(part.frame,point)).sort((a,b)=>a[1]-b[1]));
  for(const edge of edges){
    assert.equal(edge.length,2);
    close(edge[0][0],dimensions.width/2);
    close(edge[1][0],dimensions.width/2);
    close(edge[0][1],-dimensions.thickness);
    close(edge[1][1],dimensions.depth+dimensions.thickness);
    close(edge[0][2],getPart(model,'left').height);
    close(edge[1][2],getPart(model,'right').height);
  }
  edges[0].forEach((point,i)=>point.forEach((value,j)=>close(value,edges[1][i][j])));
  assert.deepEqual(model.parts,generateProject('hinged-box',dimensions,LID_EARS_ENGINE_VERSION).parts);
});

test('the single lid reaches both closing corners and its grip extends past the box',()=>{
  const params={width:173.35,depth:102.7,thickness:3.175,leaves:1};
  const model=generateProject('hinged-box',params);
  const wall=getPart(model,'right'), lid=getPart(model,'leaf-1');
  const legacy=getPart(generateProject('hinged-box',params,LID_EARS_ENGINE_VERSION),'leaf-1');
  const freeEdge=part=>Math.max(...part.outline.filter(([,y])=>y===params.thickness).map(([x])=>x));
  const oldShoulder=freeEdge(legacy);
  for(const y of [0,lid.height]){
    const corner=toWorld(lid.frame,[Math.max(...lid.outline.filter(point=>Math.abs(point[1]-y)<1e-7).map(([x])=>x)),y]);
    close(corner[0],params.width);
    close(corner[1],y===0?0:params.depth);
    close(corner[2],wall.height);
  }
  assert.ok(toWorld(legacy.frame,[oldShoulder,0])[0]<wall.frame.origin[0]);
  close(lid.frame.origin[2],wall.height);
  close(toWorld(lid.frame,[lid.width,0])[0],params.width+params.thickness);
  assert.deepEqual(validateGeometry(model),[]);
});

test('corner joints partition each external corner into complementary finger bands',()=>{
  for (const t of TEMPLATES.filter(item=>['organizer','open-box','lidded-box','tray','pencil-cup','sliding-lid-box'].includes(item.id))) {
    const model=generateProject(t.id), wall=getPart(model,'front'), side=getPart(model,'left');
    const levels=[...new Set(wall.outline.map(p=>p[1]))].sort((a,b)=>a-b);
    for (let i=2;i<levels.length;i++) {
      const z=(levels[i]+levels[i-1])/2;
      for (const x of [0.35,0.7].map(f=>f*model.params.thickness)) {
        for (const y of [0.35,0.7].map(f=>f*model.params.thickness)) {
          assert.equal(Number(pointInside(wall.outline,x,z))+Number(pointInside(side.outline,y,z)),1);
          assert.equal(Number(pointInside(wall.outline,wall.width-x,z))+Number(pointInside(side.outline,side.width-y,z)),1);
        }
      }
    }
  }
});

test('the four walls fill only their matching bottom recesses and keep the original assembly above the bottom',()=>{
  for (const template of TEMPLATES.filter(item=>['organizer','open-box','lidded-box','tray','pencil-cup'].includes(item.id))) {
    for (const input of [{}, {width:2400,depth:2350,height:1200,thickness:1}, {thickness:3.175}]) {
      const model=generateProject(template.id,input,BOTTOM_JOINT_ENGINE_VERSION);
      const legacy=generateProject(template.id,input,LEGACY_ENGINE_VERSION);
      const {width,depth,thickness:t}=model.params;
      const base=getPart(model,'bottom');
      assert.deepEqual(validateGeometry(model),[]);
      assert.deepEqual(base.holes,getPart(legacy,'bottom').holes);

      let removedArea=0, tenonCount=0;
      for (const id of ['front','back','left','right']) {
        const wall=getPart(model,id), previous=getPart(legacy,id);
        const worldRings=(part,rings)=>rings.map(ring=>ring.map(p=>toWorld(part.frame,p)));
        assert.deepEqual(worldRings(wall,wall.holes),worldRings(previous,previous.holes));
        assert.deepEqual(worldRings(wall,[wall.outline.slice(0,previous.outline.length)]),worldRings(previous,[previous.outline]));
        const tips=wall.outline.filter(([,z])=>z===0);
        assert.ok(tips.length>=2 && tips.length%2===0);
        const endpoints=[0,...tips.map(([u])=>u),wall.width];
        for (let i=1;i<endpoints.length;i++) {
          const u=(endpoints[i-1]+endpoints[i])/2;
          const inTenon=i%2===0;
          for (const extrusion of [t/4,3*t/4]) {
            const [x,y]=toWorld(wall.frame,[u,t/2],extrusion);
            assert.equal(pointInside(wall.outline,u,t/2),inTenon);
            assert.equal(pointInside(base.outline,x,y),!inTenon);
          }
          if (inTenon) {
            const a=endpoints[i-1], b=endpoints[i];
            assert.ok(a>t && b<wall.width-t && b-a>=t);
            for (const u of [a,b]) for (const z of [0,t]) {
              const [x,y]=toWorld(wall.frame,[u,0],z);
              assert.ok(base.outline.some(([bx,by])=>Math.abs(bx-x)<1e-7 && Math.abs(by-y)<1e-7));
            }
            removedArea+=(b-a)*t;
            tenonCount++;
          }
        }
      }
      assert.equal(base.outline.length,4+4*tenonCount);
      close(partArea(getPart(legacy,'bottom'))-partArea(base),removedArea);
      assert.deepEqual(model.parts.slice(5),legacy.parts.slice(5));
      for (const x of [t/2,width-t/2]) for (const y of [t/2,depth-t/2]) {
        assert.ok(pointInside(base.outline,x,y));
      }
    }
  }
});

test('every organizer tab matches exactly one base mortise, for one to twelve dividers',()=>{
  for (const dividers of [1,2,7,12]) {
    const model=generateProject('organizer',{dividers,width:550,depth:125.3,thickness:3.6});
    const base=getPart(model,'bottom');
    assert.equal(base.holes.length,2*dividers);
    const allSeams=[];
    for (const part of model.parts.filter(p=>p.id.startsWith('divider-'))) {
      const tips=part.outline.filter(([u,v])=>v===0);
      assert.equal(tips.length,4);
      for (let j=0;j<tips.length;j+=2) {
        const low=toWorld(part.frame,tips[j]), high=toWorld(part.frame,tips[j+1],part.thickness);
        const hole=base.holes.find(h=>Math.abs(h[0][0]-low[0])<1e-7 && Math.abs(h[0][1]-low[1])<1e-7);
        assert.ok(hole);
        close(hole[2][0],high[0]);close(hole[2][1],high[1]);close(low[2],0);close(high[2],0);
        allSeams.push(hole);
      }
    }
    assert.equal(new Set(allSeams).size,base.holes.length);
  }
});

test('the single lid rests on the rim and lifts vertically clear of the two wall stops',()=>{
  for (const input of [{},{width:25,depth:25,height:30,thickness:6},{width:2400,depth:2399.75,height:1200,thickness:3.175}]) {
    const model=generateProject('lidded-box',input);
    const {width,depth,height,thickness:t}=model.params;
    const lid=getPart(model,'lid'), front=getPart(model,'front'), back=getPart(model,'back');
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(model.parts.length,6);
    assert.equal(getPart(model,'lid-insert'),undefined);
    close(lid.frame.origin[2],height-t);
    close(back.height,height-t);
    close(front.height,height-t);
    assert.equal(pointInside(front.outline,width/2,height-t-0.5),false);
    assert.equal(pointInside(front.outline,t/2,height-t-0.5),true);
    assert.ok(pointInside(lid.outline,width/2,t/2));
    for (const id of ['left','right']) {
      const side=getPart(model,id);
      const [a,b]=side.outline.filter(([,v])=>Math.abs(v-height)<1e-7).map(([u])=>u).sort((a,b)=>a-b);
      const isLeft=id==='left';
      const edge=isLeft?0:width, inner=isLeft?t+0.35:width-t-0.35;
      const y0=a-0.35,y1=b+0.35;
      for (const x of [edge,inner]) for (const y of [y0,y1]) {
        assert.ok(lid.outline.some(([u,v])=>Math.abs(u-x)<1e-7 && Math.abs(v-y)<1e-7));
      }
      for (const level of [height-0.75*t,height-0.25*t]) {
        assert.ok(pointInside(side.outline,(a+b)/2,level));
        assert.equal(pointInside(side.outline,(a+t)/2,level),false);
        assert.equal(pointInside(lid.outline,isLeft?t/2:width-t/2,(a+b)/2),false);
      }
      assert.ok(pointInside(lid.outline,isLeft?t/2:width-t/2,(a+t)/2));
    }
    assert.deepEqual(model.parts[0],generateProject('lidded-box',input,BOTTOM_JOINT_ENGINE_VERSION).parts[0]);
  }
});

test('the pencil panel engages two closed side slots exactly and is captured below the rim',()=>{
  for (const input of [{},{width:100.5,depth:102.5,height:100,thickness:25},{width:201.375,depth:85.125,thickness:3.175}]) {
    const model=generateProject('pencil-cup',input);
    const {width,depth,height,thickness:t}=model.params;
    const guide=getPart(model,'pencil-guide');
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(model.parts.length,6);
    assert.equal(guide.holes.length,9);
    close(guide.frame.origin[2],height-2*t);
    for (const id of ['left','right']) {
      const wall=getPart(model,id), isLeft=id==='left';
      assert.equal(wall.holes.length,1);
      const edge=isLeft?0:width, x=isLeft?t:width-t;
      const ends=guide.outline.filter(([u])=>u===edge).map(p=>toWorld(guide.frame,p)[1]).sort((a,b)=>a-b);
      const slot=wall.holes[0].map(p=>toWorld(wall.frame,p));
      close(Math.min(...slot.map(p=>p[1])),ends[0]);
      close(Math.max(...slot.map(p=>p[1])),ends[1]);
      close(Math.min(...slot.map(p=>p[2])),height-2*t);
      close(Math.max(...slot.map(p=>p[2])),height-t);
      const center=(ends[0]+ends[1])/2;
      assert.ok(ends[0]>t && ends[1]<depth-t);
      assert.ok(pointInside(guide.outline,(x+edge)/2,center-t));
      assert.ok(pointInside(wall.outline,center,height-t/2));
      assert.ok(pointInside(wall.outline,center,height-2.5*t));
    }
    for (const id of ['bottom','front','back']) {
      assert.deepEqual(getPart(model,id),getPart(generateProject('pencil-cup',input,BOTTOM_JOINT_ENGINE_VERSION),id));
    }
  }
});

test('tray and pencil guide have through holes, including a tall narrow tray',()=>{
  for (const model of [generateProject('tray'),generateProject('tray',{width:90,depth:25,height:310,thickness:1})]) {
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(getPart(model,'left').holes.length,1);
    assert.equal(getPart(model,'right').holes.length,1);
  }
  const guide=getPart(generateProject('pencil-cup'),'pencil-guide');
  assert.equal(guide.holes.length,9);
  assert.ok(partArea(guide)<guide.width*guide.height);
});

test('known bad numeric and design inputs fail before generation',()=>{
  for (const params of [{width:NaN},{height:Infinity},{depth:-1},{thickness:0},{width:'240'},{dividers:1.5},{dividers:20},{width:25,thickness:8}]) {
    assert.ok(validateParams('organizer',params).length);
    assert.throws(()=>generateProject('organizer',params),RangeError);
  }
  assert.throws(()=>generateProject('toString'),RangeError);
  assert.throws(()=>generateProject('pencil-cup',{width:40}),RangeError);
  assert.throws(()=>generateProject('tray',{height:28}),RangeError);
});

test('independent validation detects damaged contours, holes, units, IDs and frames',()=>{
  const badRings=[[[0,0],[10,10],[0,10],[10,0]],[[0,0],[1,0],[1,0],[0,1]]];
  for (const ring of badRings) {
    const model=generateProject();model.parts[0].outline=ring;
    assert.ok(validateGeometry(model).length);
  }
  for (const change of [
    m=>{m.units='in';},m=>{m.parts[1].id='bottom';},m=>{m.parts[1].frame.n=[0,0,1];},
    m=>{m.parts[0].holes.push(m.parts[0].holes[0]);},m=>{m.parts[0].holes[0][1]=[-1,0];},
    m=>{m.parts[1].width+=1;},m=>{m.parts[1].frame.origin[0]=Infinity;},
  ]) {
    const model=generateProject();change(model);
    assert.ok(validateGeometry(model).length);assert.throws(()=>exportSVG(model));
  }
});

test('multi-sheet layout places every copy inside one sheet with minimum clearance',()=>{
  const model=generateProject(), quantity=3;
  const layout=layoutParts(model,{sheetWidth:300,sheetHeight:230,gap:7,margin:8,quantity});
  assert.ok(layout.sheets.length>1);
  assert.deepEqual(validateLayout(model,layout),[]);
  assert.equal(layout.sheets.flatMap(s=>s.placements).length,quantity*model.parts.length);
  assert.throws(()=>exportDXF(model,layout,layout.sheets.length));
  assert.throws(()=>layoutParts(model,{sheetWidth:10}));
  assert.throws(()=>layoutParts(model,{quantity:0}));
  const overlapped=structuredClone(layoutParts(model));
  Object.assign(overlapped.sheets[0].placements[1],{x:5,y:5});
  assert.ok(validateLayout(model,overlapped).length);
  assert.throws(()=>exportSVG(model,overlapped));
  const escaped=structuredClone(layout);
  escaped.sheets[0].placements[0].x=-1;
  assert.ok(validateLayout(model,escaped).length);
  const missing=structuredClone(layout);missing.sheets.pop();
  assert.ok(validateLayout(model,missing).length);
});

test('single part exports ignore unrelated panels and CSV safely serializes names and quantities',()=>{
  const model=generateProject();
  const part=getPart(model,'bottom');
  const svg=exportPartSVG(model,'bottom'), dxf=readDxf(exportPartDXF(model,'bottom'));
  assert.match(svg,/width="240mm" height="160mm"/);
  assert.equal(readSvg(svg).length,1+part.holes.length);
  assert.equal(dxf.polygons.length,1+part.holes.length);
  assert.throws(()=>exportPartSVG(model,'no-such-part'));
  model.parts[0].name='=sum("1";2)';
  const csv=exportCSV(model,3);
  assert.equal(csv.charCodeAt(0),0xfeff);
  assert.match(csv,/"'=sum\(""1"";2\)";"3"/);
  assert.equal(csv.trimEnd().split('\r\n').length,model.parts.length+1);
});

test('supported fractional material and product dimensions stay finite on a parameter grid',()=>{
  for (const t of TEMPLATES) {
    for (const thickness of [1,3.175,6.1,13]) {
      for (const scale of [0.8,1.222,2]) {
        const input={width:t.defaults.width*scale,depth:t.defaults.depth*scale,height:t.defaults.height*scale,thickness};
        if (validateParams(t.id,input).length) continue;
        assert.deepEqual(validateGeometry(generateProject(t.id,input)),[]);
      }
    }
  }
});

test('organizer diagram follows the saved parts, slot count and CSV order',()=>{
  for (const dividers of [1,12]) {
    const model=generateProject('organizer',{dividers,width:320.125,thickness:3.175});
    model.parts.reverse();
    model.parts[0].name='Вставка «А & Б»';
    const svg=exportOrganizerAssembly(model);
    assert.deepEqual(Array.from(svg.matchAll(/data-row="([^"]+)"/g),m=>m[1]),model.parts.map(p=>p.id));
    assert.equal((svg.match(/data-slot=/g)||[]).length,dividers*2);
    assert.equal((svg.match(/data-callout=/g)||[]).length,dividers+5);
    assert.match(svg,/Вставка «А &amp; Б»/);
    assert.doesNotMatch(svg,/NaN|Infinity/);
  }
  assert.throws(()=>exportOrganizerAssembly(generateProject('open-box')),RangeError);
});

test('open-box diagram uses the saved frames and numbers one set of parts in CSV order',()=>{
  const model=generateProject('open-box',{width:201.25,depth:150.5,thickness:3.5});
  model.parts.reverse();
  getPart(model,'bottom').frame.origin[0]=0.5;
  const svg=exportAssembly(model);
  const points=svg.match(/<polygon data-part="bottom" points="([^"]+)"/)[1].split(' ').map(p=>p.split(',').map(Number));
  const base=getPart(model,'bottom');
  assert.equal(points.length,base.outline.length);
  points.forEach(([x,y],i)=>{
    const [bx,by]=toWorld(base.frame,base.outline[i],base.thickness);
    close(x,bx);close(y,by);
  });
  assert.match(svg,/data-bottom-recesses="bottom"/);
  const legacy=exportAssembly(generateProject('open-box',model.params,LEGACY_ENGINE_VERSION));
  assert.doesNotMatch(legacy,/data-bottom-recesses=/);
  assert.deepEqual(Array.from(svg.matchAll(/data-row="([^"]+)"/g),m=>m[1]),model.parts.map(p=>p.id));
  assert.equal((svg.match(/data-callout=/g)||[]).length,5);
  assert.doesNotMatch(svg,/data-slot=|перегород|NaN|Infinity/);
  assert.throws(()=>exportAssembly(generateProject('tray')),RangeError);
});

test('non-finite polygon area and over-budget geometry fail before geometric comparison',()=>{
  const model=generateProject();
  model.parts[0].outline=[[0,0],[1e280,0],[1e280,1e280],[0,1e280]];
  model.parts[0].width=model.parts[0].height=1e280;
  assert.ok(validateGeometry(model).length);
  const ring=Array.from({length:900},(_,i)=>[i,i]);
  model.parts[0].holes=Array.from({length:8},()=>ring);
  assert.match(validateGeometry(model)[0].message,/6000/);
});

test('layout validator rejects empty, duplicate or oversized sheet records',()=>{
  const model=generateProject();
  for (const mutate of [
    l=>l.sheets.push({index:1,placements:[]}),
    l=>{l.sheets[0].index=1;},
    l=>{l.quantity=10000000;},
    l=>{l.sheets[0].placements.push(l.sheets[0].placements[0]);},
  ]) {
    const layout=layoutParts(model);mutate(layout);
    assert.ok(validateLayout(model,layout).length);
    assert.throws(()=>exportDXF(model,layout));
  }
});
