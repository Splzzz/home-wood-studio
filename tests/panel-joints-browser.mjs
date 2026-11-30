import assert from 'node:assert/strict';
import {readFile,readdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {makeServer} from '../server.mjs';
import {buildPanelModel,LEGACY_PANEL_VERSION} from '../geometry/panels.js';
import {layoutParts} from '../geometry/engine.js';
import {createProject,serializeProject} from '../studio/projects.js';
import {contourPath} from '../studio/drawing.js';
import {buildScene,cameraAxes,dot,transformPoint} from '../studio/viewport-mesh.js';
import {readDxf,readSvg} from './export-checks.mjs';
import {withBrowser} from './browser-helper.mjs';

const action=name=>'[data-action="'+name+'"]';
const base={width:120,height:60,thickness:6,plane:'XY',x:15,y:1.5,z:24};
const shelf={...base,id:'panel-2',name:'Полка'};
const wall={...base,id:'panel-1',name:'Боковина',plane:'YZ',width:80,height:100,thickness:4,x:0,y:0,z:0};
const approx=(value,expected,tolerance=.06)=>assert.ok(Math.abs(value-expected)<=tolerance,value+' ≠ '+expected);
const findings=new URL('../docs/screenshots/',import.meta.url);

await withBrowser(makeServer(),async({cdp,click,choose,type,resize,see,q,evaluate,until,downloads,errors,frame,screenshot})=>{
  const snap=async name=>{
    if(process.argv.includes('--screenshots') || name==='joint-connect-all-mobile' && process.argv.includes('--connect-all-screenshots'))
      await screenshot(fileURLToPath(new URL('panel-'+name+'.png',findings)));
  };
  const has=(el,text)=>see(q(el)+'?.textContent.includes('+JSON.stringify(text)+')',text);
  const closed=()=>see('!'+q('#modal')+'.open');
  const saved=()=>has('#saved','Сохранено локально');
  const current=()=>evaluate(`new Promise((resolve,reject)=>{
    const db=indexedDB.open('home-wood-studio');
    db.onsuccess=()=>{const request=db.result.transaction('projects').objectStore('projects').get(localStorage.getItem('hws.last'));
      request.onsuccess=()=>{db.result.close();resolve(request.result);};
      request.onerror=()=>{db.result.close();reject(request.error);};};
    db.onerror=()=>reject(db.error);
  })`);
  async function key(key,code,virtual,modifiers=0) {
    for(const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key,code,modifiers,windowsVirtualKeyCode:virtual});
  }
  async function mouse(type,[x,y]) {
    const moving=type==='mouseMoved';
    await cdp('Input.dispatchMouseEvent',{type,x,y,button:moving?'none':'left',buttons:type==='mouseReleased'?0:1,clickCount:moving?0:1});
  }
  async function pointFor(model,point,view,orthographic=false) {
    const [left,top,w,h,width,height]=await evaluate(`(()=>{const c=document.querySelector('#viewport canvas'),b=c.getBoundingClientRect();
      return [b.left,b.top,b.width,b.height,c.width,c.height];})()`);
    const scene=buildScene(model);
    const iso=cameraAxes(29*Math.PI/180,32*Math.PI/180);
    const axes=view==='front'?cameraAxes(0,0):iso;
    const {center,box}=scene, distance=scene.radius*5.5;
    const corners=({min,max})=>Array.from({length:8},(_,mask)=>min.map((v,i)=>mask&(1<<i)?max[i]:v));
    const span=axis=>{
      const dots=corners(box).map(p=>dot(p,axis));
      return Math.max(1,Math.max(...dots)-Math.min(...dots));
    };
    const reach=[axes.right,axes.down].map(axis=>Math.max(1,...scene.parts.flatMap(part=>corners(part.box)
      .map(p=>Math.abs(dot(p.map((v,i)=>v+part.explosion[i]-center[i]),axis))))));
    const scale=Math.min(width*.78/span(iso.right),height*.67/span(iso.down),width*.43/reach[0],height*.42/reach[1]);
    const [x,y,,factor]=transformPoint(point,[0,0,0],{...axes,center,distance,scale,cx:width*.5,cy:height*.475,perspective:!orthographic});
    return {
      start:[left+x*w/width,top+y*h/height],
      at:delta=>[left+(x+dot(delta,axes.right)*scale*factor)*w/width,top+(y+dot(delta,axes.down)*scale*factor)*h/height],
      axes,
    };
  }
  async function download(format,part) {
    const previous=await readdir(downloads);
    await click(action('export'));
    await choose('#export-format',format);
    if(part) await choose('#export-scope','part-'+part);
    await click(action('download'));
    await closed();
    const file=await until(async()=>(await readdir(downloads)).find(f=>!previous.includes(f)&&f.endsWith('.'+format)),format);
    return {path:join(downloads,file),text:await readFile(join(downloads,file),'utf8')};
  }
  async function importFile(path) {
    await click(action('projects'));
    await see(q('#import-file'));
    const {root}=await cdp('DOM.getDocument');
    const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#import-file'});
    await cdp('DOM.setFileInputFiles',{nodeId,files:[path]});
    await closed();await saved();
  }
  async function assertDrawings(model) {
    await see('document.querySelectorAll("#drawing g[data-part] > path").length===2');
    for(const part of model.parts) assert.equal(await evaluate(q('#drawing g[data-part="'+part.id+'"] > path')+'.getAttribute("d")'),contourPath(part));
  }

  const demo=process.argv.includes('--demo');
  if(demo||process.argv.includes('--standalone')){
    const url=new URL(demo?'../Home Wood Studio — демо.html#studio':'../Home Wood Studio.html',import.meta.url).href;
    await cdp('Page.navigate',{url});await see('location.href==='+JSON.stringify(url));
  }
  await has('#footer-count','7 деталей');
  assert.equal(await evaluate(q('.template-shelf')+'.open'),false);
  const collapsedHeight=await evaluate(q('#viewport')+'.clientHeight');
  await click('#templates-toggle');
  await see(q('.template-shelf')+'.open');
  assert.ok(await evaluate(q('#viewport')+'.clientHeight')<collapsedHeight);
  await snap('templates-open');
  await evaluate(q('#templates-toggle')+'.focus()');
  await key(' ','Space',32);
  await see('!'+q('.template-shelf')+'.open');
  assert.equal(await evaluate(q('#viewport')+'.clientHeight'),collapsedHeight);
  await snap('templates-closed');
  await click(action('new'));await click(action('new-free'));
  for (const {id,name,plane,...values} of [wall,shelf]) {
    await click(action('add-panel'));await type('#panel-name',name);await choose('#panel-plane',plane);
    for (const [key,value] of Object.entries(values)) if(await evaluate(q('#panel-'+key)+'.valueAsNumber')!==value) await type('#panel-'+key,value);
    await click('#panel-form [type="submit"]');await closed();
  }
  await saved();
  const initial=(await current()).model;
  assert.deepEqual(initial.source.panels,[wall,shelf]);
  await click(action('dimensions'));
  await frame();
  const canvas=q('#viewport canvas');
  const empty=await evaluate(`(()=>{const b=${canvas}.getBoundingClientRect();return [b.left+b.width*.88,b.top+b.height*.28];})()`);
  const rotated=[empty[0]+30,empty[1]+18];
  await mouse('mousePressed',empty);await mouse('mouseReleased',empty);await frame();
  const beforeOrbit=await evaluate(canvas+'.toDataURL()');
  await mouse('mousePressed',empty);await mouse('mouseMoved',rotated);await mouse('mouseReleased',rotated);await frame();
  assert.notEqual(await evaluate(canvas+'.toDataURL()'),beforeOrbit);
  assert.deepEqual((await current()).model,initial);
  await key('Home','Home',36);await frame();
  const iso=await pointFor(initial,[75,31.5,30],'iso');
  const desired=(x,z)=>[x,-(iso.axes.eye[0]*x+iso.axes.eye[2]*z)/iso.axes.eye[1],z];

  // A simple click selects the part without changing the assembly.
  await mouse('mousePressed',iso.start);await mouse('mouseReleased',iso.start);
  assert.ok(await evaluate(q(action('edit-panel'))+'!==null'));
  assert.deepEqual((await current()).model,initial);

  // Escape cancels preview and release. A drop through the solid wall also rolls back.
  await mouse('mousePressed',iso.start);await mouse('mouseMoved',iso.at(desired(-8,6)));
  await has('#panel-feedback-text','Контакт');
  await key('Escape','Escape',27);
  await mouse('mouseMoved',iso.at(desired(-5,8)));await mouse('mouseReleased',iso.at(desired(-5,8)));
  assert.deepEqual((await current()).model,initial);
  await mouse('mousePressed',iso.start);await mouse('mouseMoved',iso.at(desired(-24,4)));
  await has('#panel-feedback-text','Пересекаются панели');
  assert.ok(await evaluate(q('#panel-feedback')+'.classList.contains("invalid")'));
  await mouse('mouseReleased',iso.at(desired(-24,4)));
  assert.deepEqual((await current()).model,initial);

  await mouse('mousePressed',iso.start);await mouse('mouseMoved',iso.at(desired(-8,6)));
  await has('#panel-feedback-text','Кромки выровнены');
  // The raw face is now 6 mm away. An acquired face still holds at that distance.
  await mouse('mouseMoved',iso.at(desired(-5,8)));
  await has('#panel-feedback-text','Кромки выровнены');
  await snap('snap');
  await mouse('mouseReleased',iso.at(desired(-5,8)));
  await saved();
  const positioned=(await current()).model;
  const position=positioned.source.panels[1];
  assert.equal(position.x,4);assert.equal(position.y,0);approx(position.z,32);
  assert.equal(position.plane,'XY');assert.equal(positioned.source.joints.length,0);
  await click(action('snapped-joint'));
  await has('#dialog-title','Создать стык');
  await choose('#joint-tab','panel-1');
  await has('#joint-error','Боковина');
  assert.equal(await evaluate(q('#joint-apply')+'.disabled'),true);
  await choose('#joint-tab','panel-2');
  await type('#joint-width',45);
  await has('#joint-error','Полка');
  assert.equal(await evaluate(q('#joint-apply')+'.disabled'),true);
  await type('#joint-width',12);
  await see('!'+q('#joint-apply')+'.disabled && document.querySelectorAll("#joint-drawings path").length===2');
  assert.equal(await evaluate(q('#joint-count')+'.valueAsNumber'),2);
  const previewPaths=await evaluate('Array.from(document.querySelectorAll("#joint-drawings path"),p=>p.getAttribute("d"))');
  await snap('joint-preview');
  await click('#joint-apply');await closed();await saved();
  const applied=(await current()).model;
  const [side,tab]=applied.parts;
  assert.equal(side.holes.length,2);assert.equal(tab.outline.length,12);assert.equal(tab.width,124);
  assert.deepEqual(previewPaths,[contourPath(tab),contourPath(side)]);
  await click('[data-mode="drawing"]');
  await assertDrawings(applied);await snap('joint-drawings');
  for(const part of applied.parts){
    const svg=(await download('svg',part.id)).text, dxf=readDxf((await download('dxf',part.id)).text);
    assert.match(svg,new RegExp('width="'+part.width+'mm" height="'+part.height+'mm"'));
    const rings=readSvg(svg),expected=[part.outline,...part.holes];
    assert.equal(rings.length,expected.length);
    assert.equal(dxf.millimetres,true);assert.equal(dxf.polygons.length,expected.length);
    for(const [i,poly] of dxf.polygons.entries()){
      assert.ok(poly.closed);assert.equal(poly.layer,'CUT');assert.equal(poly.count,expected[i].length);
      for(const [j,[x,y]] of poly.points.entries()){
        approx(x,expected[i][j][0],1e-6);approx(part.height-y,expected[i][j][1],1e-6);
        approx(rings[i][j][0],x,1e-6);approx(rings[i][j][1],part.height-y,1e-6);
      }
    }
  }
  await click('[data-mode="layout"]');
  const placement=layoutParts(applied).sheets.findIndex(s=>s.placements.some(p=>p.partId===tab.id));
  for(let i=0;i<placement;i++) await click('[data-page="1"]');
  await see(q('#drawing g[data-part="panel-2"]')+'?.getAttribute("aria-label").includes("124 × 60 мм")');

  await click('[data-mode="model"]');await click(action('camera'));
  await choose('#view-name','front');await choose('#view-proj','orthographic');
  await click(action('camera-apply'));await click(action('fit'));await frame();
  const front=await pointFor(applied,[64,0,position.z+3],'front',true);
  await mouse('mousePressed',front.start);await mouse('mouseMoved',front.at([0,0,10]));
  await has('#panel-feedback-text','Контакт');
  await mouse('mouseReleased',front.at([0,0,10]));await saved();
  const raised=(await current()).model;
  const heightChange=raised.source.panels[1].z-position.z;
  approx(heightChange,10);
  for(const [i,hole] of raised.parts[0].holes.entries()) for(const [j,[u,v]] of hole.entries()) {
    approx(u,side.holes[i][j][0],1e-6);approx(v-side.holes[i][j][1],heightChange,1e-6);
  }
  await key('z','KeyZ',90,2);await saved();
  await until(async()=>JSON.stringify((await current()).model)===JSON.stringify(applied),'одна отмена всего переноса');
  await click(action('edit-panel'));await type('#panel-z',position.z+10);
  await click('#panel-form [type="submit"]');await closed();await saved();
  const numeric=(await current()).model;
  approx(numeric.parts[0].holes[0][0][1]-side.holes[0][0][1],10,1e-6);
  await key('z','KeyZ',90,2);await saved();
  assert.deepEqual((await current()).model,applied);
  await click(action('fit'));await frame();
  const invalidate=await pointFor(applied,[64,0,position.z+3],'front',true);
  const edge=invalidate.at([0,0,95-position.z]);
  await mouse('mousePressed',invalidate.start);await mouse('mouseMoved',edge);
  await has('#panel-feedback-text','паз выходит за контур');
  await snap('joint-invalid');
  await mouse('mouseReleased',edge);await has('#panel-feedback-text','Боковина');
  assert.deepEqual((await current()).model,applied);
  await mouse('mousePressed',invalidate.start);await mouse('mouseMoved',invalidate.at([12,0,0]));
  await has('#panel-feedback-text','сохранять контакт');
  await mouse('mouseReleased',invalidate.at([12,0,0]));
  assert.deepEqual((await current()).model,applied);

  await click(action('save'));await saved();
  const projectId=(await current()).id;
  await cdp('Page.reload');await has('#footer-count','2 детали');await saved();
  assert.equal((await current()).id,projectId);
  assert.deepEqual((await current()).model,applied);
  await click('[data-mode="drawing"]');await assertDrawings(applied);
  const backup=await download('json');
  assert.deepEqual(JSON.parse(backup.text).model,applied);
  await importFile(backup.path);
  assert.notEqual((await current()).id,projectId);
  assert.deepEqual((await current()).model,applied);
  await click('[data-mode="drawing"]');await assertDrawings(applied);
  await click('#drawing g[data-part="panel-2"]');
  await click(action('edit-joint'));await type('#joint-width',10);await click('#joint-apply');await closed();await saved();
  assert.equal((await current()).model.source.joints[0].width,10);
  await click(action('undo'));await saved();assert.deepEqual((await current()).model,applied);
  await click(action('edit-joint'));await click('#joint-remove');await closed();await saved();
  const removed=(await current()).model;
  assert.deepEqual(removed,positioned);await assertDrawings(removed);
  await click(action('undo'));await saved();assert.deepEqual((await current()).model,applied);
  await click(action('redo'));await saved();assert.deepEqual((await current()).model,positioned);

  await resize(390,840,true);
  await click(action('create-joint'));
  assert.equal(await evaluate(q('#joint-form')+'.scrollWidth<='+q('#joint-form')+'.clientWidth'),true);
  assert.ok(await evaluate(q('#joint-apply')+'.getBoundingClientRect().bottom<='+q('#modal')+'.getBoundingClientRect().bottom'));
  await snap('joint-mobile');
  await click('#modal '+action('close'));
  await resize(1440,960);
  const legacy={...createProject('free','Панели 2.0.0'),model:buildPanelModel({...positioned.source,joints:[['panel-1','panel-2']]},LEGACY_PANEL_VERSION)};
  const oldPath=join(downloads,'legacy.hws.json');
  await writeFile(oldPath,serializeProject(legacy));
  await importFile(oldPath);
  assert.deepEqual((await current()).model,legacy.model);
  await click('[data-mode="drawing"]');await assertDrawings(legacy.model);
  await click('#drawing g[data-part="panel-2"]');await click(action('create-joint'));await click('#joint-apply');await closed();await saved();
  assert.equal((await current()).model.engineVersion,'2.1.0');
  await click(action('undo'));await saved();assert.deepEqual((await current()).model,legacy.model);
  await click(action('edit-panel'));await type('#panel-z',0);
  await click('#panel-form [type="submit"]');await closed();await saved();
  const cornerBase=(await current()).model;
  await click(action('create-joint'));await has('#joint-type','угловые зубцы');
  await see('!'+q('#joint-apply')+'.disabled');
  await snap('corner-preview');
  await click('#joint-apply');await closed();await saved();
  const corner=(await current()).model;
  assert.equal(corner.engineVersion,'2.2.0');
  assert.equal(corner.source.joints[0].type,'corner-teeth');
  for (const part of corner.parts) {
    assert.equal(part.outline.length,12);
    assert.deepEqual(part.holes,[]);
    assert.equal(readSvg((await download('svg',part.id)).text)[0].length,12);
    assert.equal(readDxf((await download('dxf',part.id)).text).polygons[0].count,12);
  }
  await assertDrawings(corner);
  await click(action('undo'));await saved();assert.deepEqual((await current()).model,cornerBase);
  await click('[data-mode="model"]');await snap('axis-handles');await click(action('camera'));
  await choose('#view-name','front');await choose('#view-proj','orthographic');
  await click(action('camera-apply'));await click(action('fit'));await frame();
  const handle=await pointFor(cornerBase,[64,30,3],'front',true);
  const start=[handle.start[0],handle.start[1]-52],end=[start[0]+18,start[1]-27];
  await mouse('mousePressed',start);await mouse('mouseMoved',end);await mouse('mouseReleased',end);await saved();
  const axisMoved=(await current()).model.source.panels[1];
  assert.equal(axisMoved.x,4);assert.equal(axisMoved.y,0);assert.ok(axisMoved.z>4);
  await key('z','KeyZ',90,2);await saved();assert.deepEqual((await current()).model,cornerBase);
  await click(action('create-joint'));await click('#joint-apply');await closed();await saved();
  await click(action('add-panel'));
  await type('#panel-name','Вторая боковина');await choose('#panel-plane','YZ');
  for (const [key,value] of Object.entries({width:80,height:100,thickness:4,x:124,y:0,z:6})) {
    if (await evaluate(q('#panel-'+key)+'.valueAsNumber')!==value) await type('#panel-'+key,value);
  }
  await click('#panel-form [type="submit"]');await closed();await saved();
  await click('button[data-part="panel-1"]');
  await click(action('create-joint'));
  assert.equal(await evaluate(q('#joint-pair')+'.value'),'panel-2:panel-3');
  await has('#joint-type','зубцы по общей кромке');
  await snap('edge-joint');
  await click('#joint-apply');await closed();await saved();
  const multi=(await current()).model;
  assert.equal(multi.source.joints.length,2);
  assert.deepEqual(multi.source.joints[0],corner.source.joints[0]);
  assert.deepEqual([multi.source.joints[1].tab,multi.source.joints[1].slot],['panel-2','panel-3']);
  assert.equal(multi.source.joints[1].type,'edge-teeth');
  assert.equal(multi.engineVersion,'2.3.0');
  await click(action('camera'));await choose('#view-name','iso');
  await click(action('camera-apply'));await click(action('fit'));await frame();
  const sides=await Promise.all([[4,40,70],[128,40,75]].map(point=>pointFor(multi,point,'iso',true)));
  const colors=()=>evaluate(`(()=>{
    const c=document.querySelector('#viewport canvas'),b=c.getBoundingClientRect(),g=c.getContext('2d');
    return ${JSON.stringify(sides.map(side=>side.start))}.map(([x,y])=>{
      return Array.from(g.getImageData(Math.floor((x-b.left)*c.width/b.width),
        Math.floor((y-b.top)*c.height/b.height),1,1).data);
    });
  })()`);
  await click('button[data-part="panel-1"]');await frame();
  const plainColors=await colors();
  await click('button[data-part="panel-2"]');await frame();
  const contactColors=await colors();
  for (const [i,rgba] of contactColors.entries()) {
    assert.equal(rgba[3],255);
    assert.ok(rgba[0]<plainColors[i][0]);
  }
  await snap('resize-and-neighbors');
  await click(action('undo'));await saved();
  await click(action('camera'));await choose('#view-name','front');await click(action('camera-apply'));
  await click('button[data-part="panel-3"]');await click(action('edit-panel'));
  await type('#panel-x',128);await type('#panel-z',10);
  await click('#panel-form [type="submit"]');await closed();await saved();
  const beforeEdge=(await current()).model;
  await click(action('fit'));await frame();
  const outerEdge=await pointFor(beforeEdge,[130,0,30],'front',true);
  const closeToEdge=outerEdge.at([-2.5,0,-2.5]);
  await mouse('mousePressed',outerEdge.start);await mouse('mouseMoved',closeToEdge);
  await has('#panel-feedback-text','Кромки выровнены');
  await snap('edge-aligned');
  await mouse('mouseReleased',closeToEdge);await saved();
  const aligned=(await current()).model.source.panels[2];
  assert.deepEqual([aligned.x,aligned.y,aligned.z],[124,0,6]);
  await key('z','KeyZ',90,2);await saved();assert.deepEqual((await current()).model,beforeEdge);
  await click(action('fit'));await frame();
  const sizeEdge=await pointFor(beforeEdge,[128,40,110],'front',true);
  const sizeHandle=[sizeEdge.start[0],sizeEdge.start[1]-10];
  await mouse('mousePressed',sizeHandle);
  await mouse('mouseMoved',[sizeHandle[0],sizeHandle[1]-24]);
  await has('#panel-feedback-text','Изменение размера');
  await mouse('mouseReleased',[sizeHandle[0],sizeHandle[1]-24]);await saved();
  const resized=(await current()).model.source.panels[2];
  assert.ok(resized.height>100);
  assert.deepEqual({...resized,height:100},beforeEdge.source.panels[2]);
  await key('z','KeyZ',90,2);await saved();assert.deepEqual((await current()).model,beforeEdge);
  await click(action('edit-panel'));await type('#panel-z',6);
  await click('#panel-form [type="submit"]');await closed();await saved();
  await click('button[data-part="panel-2"]');await click(action('fit'));await frame();
  const beforeSizeSnap=(await current()).model;
  const widthEdge=await pointFor(beforeSizeSnap,[124,30,0],'front',true);
  const widthHandle=[widthEdge.start[0]+10,widthEdge.start[1]];
  const nearFace=widthEdge.at([3,0,0]);nearFace[0]+=10;
  await mouse('mousePressed',widthHandle);await mouse('mouseMoved',nearFace);
  await has('#panel-feedback-text','Размер привязан к грани');
  await snap('resize-snap');
  await mouse('mouseReleased',nearFace);await saved();
  const widened=(await current()).model.source.panels[1];
  assert.equal(widened.width,124);
  assert.deepEqual({...widened,width:120},beforeSizeSnap.source.panels[1]);
  await key('z','KeyZ',90,2);await saved();assert.deepEqual((await current()).model,beforeSizeSnap);
  await click('button[data-part="panel-3"]');await click(action('fit'));await frame();
  const lowerEdge=await pointFor(beforeSizeSnap,[128,40,6],'front',true);
  const lowerHandle=[lowerEdge.start[0],lowerEdge.start[1]+10];
  const shorter=[lowerHandle[0],lowerHandle[1]-25];
  await mouse('mousePressed',lowerHandle);await mouse('mouseMoved',shorter);
  await has('#panel-feedback-text','Изменение размера');
  await mouse('mouseReleased',shorter);await saved();
  const shortened=(await current()).model.source.panels[2];
  assert.ok(shortened.z>6 && shortened.height<100);
  approx(shortened.z+shortened.height,106,1e-6);
  assert.equal(shortened.thickness,4);
  await key('z','KeyZ',90,2);await saved();assert.deepEqual((await current()).model,beforeSizeSnap);
  const floor={...shelf,id:'floor',name:'Дно',width:40,height:120,thickness:4,x:0,y:0,z:0};
  const rib={...wall,id:'rib-a',name:'Перегородка 1',width:120,height:30,x:4,y:0,z:4};
  const nextRib={...rib,id:'rib-b',name:'Перегородка 2',x:8};
  const firstJoint={type:'through-tabs',tab:rib.id,slot:floor.id,axis:2,side:-1,count:2,width:12};
  const conflictBase=buildPanelModel({panels:[floor,rib,nextRib],joints:[firstJoint]});
  const conflictPath=join(downloads,'conflict.hws.json');
  await writeFile(conflictPath,serializeProject({...createProject('free','Конфликт пазов'),model:conflictBase}));
  await importFile(conflictPath);
  await resize(390,844);
  await click(action('create-joint'));
  await has('#joint-error','паз пересекает другой вырез или касается его');
  await see(q('#joint-apply')+'.disabled');
  await snap('joint-connect-all-mobile');
  await click('#joint-connect-all');await closed();await saved();
  const connected=(await current()).model;
  assert.deepEqual(connected.source.panels,conflictBase.source.panels);
  assert.deepEqual(connected.source.joints[0],firstJoint);
  assert.equal(connected.source.joints.length,2);
  assert.ok(connected.source.joints[1].count>=2 && connected.source.joints[1].width>=4);
  assert.equal(connected.parts.find(part=>part.id===floor.id).holes.length,
    connected.source.joints.reduce((sum,joint)=>sum+joint.count,0));
  await resize(1440,960);
  await click(action('undo'));await saved();assert.deepEqual((await current()).model,conflictBase);
  await click(action('redo'));await saved();assert.deepEqual((await current()).model,connected);

  const tiny=buildPanelModel({panels:[floor,{...rib,width:5,y:1}],joints:[]});
  const tinyPath=join(downloads,'short-contact.hws.json');
  await writeFile(tinyPath,serializeProject({...createProject('free','Короткий контакт'),model:tiny}));
  await importFile(tinyPath);
  await click(action('create-joint'));
  await click('#joint-connect-all');
  await has('#joint-auto-status','не хватает места для двух шипов');
  assert.deepEqual((await current()).model,tiny);
  console.log('Массовый подбор проверен при конфликте пазов и коротком контакте. Подтверждены сохранение, отмена и повтор.');
  assert.deepEqual(errors,[]);
  console.log('Проверены перенос мышью, захват и скольжение, Esc, два сквозных шипа, чертежи, SVG/DXF, раскладка, перемещение на 10 мм, диагностика, история, IndexedDB и перенос JSON версий 2.0.0 и 2.1.0.');
});
