import test from 'node:test';
import assert from 'node:assert/strict';
import {ADJUSTABLE_HINGES_VERSION,BODY_LID_VERSION,buildPanelModel,CLEARANCE_HINGES_VERSION,EDGE_PANEL_VERSION,INSERTED_RAIL_PANEL_VERSION,jointContacts,LEGACY_PANEL_VERSION,LID_MECHANISMS_VERSION,LID_PANEL_VERSION,MIRRORED_HINGES_VERSION,openPanelLid,PANEL_VERSION,SLOTTED_BODY_LID_VERSION,throughContacts} from '../geometry/panels.js';
import {generateProject,layoutParts,toWorld,validateGeometry,validateLayout} from '../geometry/engine.js';
import {createProject,duplicateProject,parseProject,serializeProject} from '../studio/projects.js';
import {buildScene} from '../studio/viewport-mesh.js';
import {movePanelPreview,resizePanelPreview} from '../studio/panel-drag.js';
import {exportPartDXF,exportPartSVG} from '../geometry/export.js';
import {readDxf,readSvg} from './export-checks.mjs';
import {connectPanelJoints} from '../geometry/panels.js';

const bottom={id:'base',name:'Дно',width:120,height:80,thickness:4,plane:'XY',x:-60,y:0,z:0};
const back={...bottom,id:'back',name:'Стенка',plane:'XZ',z:4,height:92,thickness:6};
const source={panels:[bottom,back],joints:[['back','base']]};

test('Массовый подбор меняет готовый стык, если он блокирует соседний',async()=>{
  const floor={...bottom,width:40,height:120,x:0};
  const first={...back,plane:'YZ',x:4,width:120,height:30,thickness:4};
  const second={...first,id:'second',x:8};
  const original={type:'through-tabs',tab:first.id,slot:floor.id,axis:2,side:-1,count:2,width:49};
  const base=buildPanelModel({panels:[floor,first,second],joints:[original]});
  const connected=await connectPanelJoints(base);
  assert.deepEqual(base.source.joints,[original]);
  assert.deepEqual(connected.source.panels,base.source.panels);
  assert.equal(connected.source.joints.length,2);
  assert.notDeepEqual(connected.source.joints.find(joint=>joint.tab===first.id),original);
  assert.ok(connected.source.joints.every(({count,width})=>count>=2 && width>=4));
  assert.deepEqual(buildPanelModel(connected.source,connected.engineVersion),connected);
});

test('Выборка боковины исчезает при смещении оси внутрь и возвращается у края',()=>{
  const panels=[
    ['base','XY',128,88,0,0,0],['front','XZ',128,76,0,0,4],['rear','XZ',128,76,0,84,4],
    ['left','YZ',80,76,0,4,4],['right','YZ',80,76,124,4,4],
  ].map(([id,plane,width,height,x,y,z])=>({id,name:id,plane,width,height,x,y,z,thickness:4}));
  const build=offsets=>buildPanelModel({panels,joints:[],
    lid:{type:'hinged',mount:'body-pivots',count:offsets.length,thickness:4,offsets}},CLEARANCE_HINGES_VERSION);
  const base=buildPanelModel({panels,joints:[]},EDGE_PANEL_VERSION);
  const rim=build([0]), inward=build([30]), pair=build([12,-12]), triple=build([12,0,0]);
  assert.notDeepEqual(rim.parts[3].outline,base.parts[3].outline);
  for(const model of [inward,pair,triple]) {
    assert.deepEqual(model.parts.slice(3,5),base.parts.slice(3,5));
    assert.ok(model.parts[5].frame.origin[0]>4);
    assert.equal(exportPartDXF(model,'left'),exportPartDXF(base,'left'));
    assert.ok(openPanelLid(model).parts[5].frame.u[2]>.9);
  }
  assert.deepEqual(build([0]),rim);
  assert.deepEqual(parseProject(serializeProject({...createProject('free'),model:inward})).model,inward);
});

test('Проушины обходят углы, смещение двигает створку и ушко входит в контур реза',()=>{
  const panels=[
    ['base','XY',128,88,0,0,0],['front','XZ',120,76,4,0,4],['rear','XZ',120,76,4,84,4],
    ['left','YZ',88,76,0,0,4],['right','YZ',88,76,124,0,4],
  ].map(([id,plane,width,height,x,y,z])=>({id,name:id,plane,width,height,x,y,z,thickness:4}));
  const joints=[{type:'corner-teeth',tab:'front',slot:'left',axis:0,side:-1,edgeSide:-1,count:2,width:10}];
  const build=(offsets,version=ADJUSTABLE_HINGES_VERSION)=>buildPanelModel({panels,joints,
    lid:{type:'hinged',mount:'body-pivots',count:offsets.length,thickness:4,...(version===ADJUSTABLE_HINGES_VERSION?{offsets}:{})}},version);
  assert.throws(()=>build([0],SLOTTED_BODY_LID_VERSION),/непрерывного участка/);
  const automatic=build([0,0]), shifted=build([5,0]);
  const [leaf,second]=shifted.parts.slice(-2);
  assert.equal(leaf.frame.origin[0]-automatic.parts.at(-2).frame.origin[0],5);
  assert.deepEqual(second,automatic.parts.at(-1));
  assert.ok(leaf.frame.origin[1]<0);
  assert.ok(leaf.outline.length>20);
  assert.equal(readDxf(exportPartDXF(shifted,leaf.id)).polygons[0].points.length,leaf.outline.length);
  const open=openPanelLid(shifted).parts.at(-2);
  assert.ok(toWorld(open.frame,[2.4,0],2).every((v,i)=>Math.abs(v-toWorld(leaf.frame,[2.4,0],2)[i])<1e-8));
  assert.deepEqual(parseProject(serializeProject({...createProject('free'),model:shifted})).model,shifted);
  assert.throws(()=>build([-20,0]),/Створка 1/);
  for(const count of [1,2,3,8]) {
    const model=buildPanelModel({...automatic.source,lid:{...automatic.source.lid,count,offsets:Array(count).fill(0)}},MIRRORED_HINGES_VERSION);
    const leaves=model.parts.slice(-count),opened=openPanelLid(model).parts.slice(-count);
    assert.equal(leaves[0].frame.origin[0],0);
    assert.equal(leaves.at(-1).frame.origin[0]+leaves.at(-1).width,count===1?131:128);
    if(count===1) {
      assert.equal(leaves[0].frame.origin[1],0);
      assert.ok(leaves[0].outline.some(([u,v])=>u>128 && v>4 && v<84));
    }
    if(count===2) {
      const reflect=part=>part.outline.map(([u,v])=>[128-part.frame.origin[0]-u,v]);
      const pointKey=([u,v])=>[u.toFixed(5),v.toFixed(5)].join(',');
      assert.deepEqual(reflect(leaves[0]).map(pointKey).sort(),
        leaves[1].outline.map(([u,v])=>pointKey([leaves[1].frame.origin[0]+u,v])).sort());
      assert.ok(opened[1].frame.u[2]<-.9);
    }
    for(const [i,leaf] of leaves.entries()) {
      const [a,b]=leaf.outline.filter(([,v])=>v===leaf.height);
      const axis=(a[0]+b[0])/2;
      const pivot=toWorld(leaf.frame,[axis,leaf.height],2);
      assert.ok(toWorld(opened[i].frame,[axis,leaf.height],2).every((v,j)=>Math.abs(v-pivot[j])<1e-8));
      if(i===0 || count===2) {
        const panel=model.parts.find(part=>part.id===(i===0?'left':'right'));
        const corner=i===0?0:leaf.width;
        const root=panel.outline.filter(([u])=>u>4 && u<84);
        assert.ok(root.length>=2);
        const top=Math.min(...root.map(([,v])=>v))+panel.frame.origin[2];
        for(let angle=0;angle<=85;angle++) {
          const r=angle*Math.PI/180;
          const z=pivot[2]-Math.abs(axis-corner)*Math.sin(r)-2*Math.cos(r);
          assert.ok(z>top);
        }
      }
    }
    assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
  }
});

test('Крепления без клея вырезаются на стенках и сохраняют нижние стыки',()=>{
  const panels=[
    ['base','XY',128,88,0,0,0],['front','XZ',128,76,0,0,4],['rear','XZ',128,76,0,84,4],
    ['left','YZ',80,76,0,4,4],['right','YZ',80,76,124,4,4],
    ['divider','YZ',80,76,62,4,4],
  ].map(([id,plane,width,height,x,y,z])=>({id,name:id,plane,width,height,x,y,z,thickness:4}));
  const joints=[{type:'through-tabs',tab:'divider',slot:'front',axis:1,side:-1,count:2,width:10}];
  const build=(type,mount,count,rows=panels)=>buildPanelModel({panels:rows,joints,
    lid:{type,mount,count,thickness:4}},BODY_LID_VERSION);
  const base=buildPanelModel({panels,joints},EDGE_PANEL_VERSION);
  const hinges=build('hinged','body-pivots',3);
  assert.equal(hinges.parts.length,9);
  const [floor,front,rear]=hinges.parts;
  assert.deepEqual(floor,base.parts[0]);
  assert.deepEqual(front.holes.slice(0,2),base.parts[1].holes);
  assert.deepEqual(front.outline.filter(([,z])=>z<base.parts[1].height-1e-8),
    base.parts[1].outline.filter(([,z])=>z<base.parts[1].height-1e-8));
  for(const [i,leaf] of hinges.parts.slice(-3).entries()) {
    const [hx,hz]=front.holes[i+2][0];
    const pivot=toWorld(leaf.frame,[2.4,0],2);
    assert.ok(toWorld(front.frame,[hx-.69*4,hz],4).every((v,j)=>Math.abs(v-pivot[j])<1e-8));
    assert.ok(rear.holes[i]);
  }
  assert.equal(readDxf(exportPartDXF(hinges,front.id)).polygons.length,6);
  assert.ok(openPanelLid(hinges).parts.at(-1).frame.u[2]>.9);

  const slider=build('sliding','body-frame',1);
  for(const id of ['left','right']) {
    const wall=slider.parts.find(part=>part.id===id);
    assert.equal(wall.holes.length,1);
    assert.ok(wall.height>76);
  }
  assert.ok(slider.parts.some(part=>part.id==='case-key-left'));
  assert.ok(slider.parts.some(part=>part.id==='case-key-right'));
  assert.ok(!slider.parts.some(part=>part.id.startsWith('case-rail')));
  const fitted=buildPanelModel(slider.source,SLOTTED_BODY_LID_VERSION);
  const template=generateProject('sliding-lid-box',{width:128,depth:88,height:fitted.params.height,thickness:4},'1.4.0');
  const part=(model,id)=>model.parts.find(item=>item.id===id);
  assert.deepEqual(fitted.parts.map(p=>p.id),[...panels.map(p=>p.id),'case-lid','case-lid-frame']);
  for(const [id,templateId] of [['case-lid','lid'],['case-lid-frame','lid-frame']]) {
    assert.deepEqual(part(fitted,id).outline,part(template,templateId).outline);
    assert.deepEqual(part(fitted,id).holes,part(template,templateId).holes);
    assert.ok(part(fitted,id).frame.origin.every((v,i)=>Math.abs(v-part(template,templateId).frame.origin[i])<1e-8));
  }
  for(const id of ['left','right']) {
    const toothLocations=item=>item.outline.filter(([,v])=>Math.abs(v-item.height)<1e-8)
      .map(([u])=>toWorld(item.frame,[u,item.height])[1]).sort((a,b)=>a-b);
    assert.deepEqual(toothLocations(part(fitted,id)),toothLocations(part(template,id)));
    assert.equal(part(fitted,id).holes.length,0);
    assert.equal(readDxf(exportPartDXF(fitted,id)).polygons.length,1);
  }
  assert.deepEqual(part(fitted,'front'),part(base,'front'));
  const inserted=buildPanelModel(slider.source,INSERTED_RAIL_PANEL_VERSION);
  const opened=openPanelLid(inserted);
  const lid=part(inserted,'case-lid');
  assert.ok(part(opened,lid.id).frame.origin[1]<lid.frame.origin[1]);
  assert.deepEqual(part(inserted,'front'),part(base,'front'));
  assert.deepEqual(part(inserted,'divider'),part(base,'divider'));
  for(const id of ['left','right']){
    const wall=part(inserted,id), rail=part(inserted,'case-rail-'+id);
    assert.equal(wall.holes.length,3);
    assert.equal(readDxf(exportPartDXF(inserted,id)).polygons.length,4);
    assert.equal(rail.frame.origin[2]+rail.thickness,lid.frame.origin[2]);
    assert.deepEqual(part(opened,rail.id),rail);
  }
  for(const model of [hinges,slider,fitted,inserted,build('hinged','pivots',2),build('sliding','frame',1)]) {
    assert.deepEqual(validateLayout(model,layoutParts(model)),[]);
    assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
  }
  assert.throws(()=>build('hinged','body-pivots',2,panels.filter(part=>part.id!=='rear')),/задняя стенка/);
  assert.throws(()=>build('sliding','frame',1,panels.filter(part=>part.id!=='left')),/левая стенка/);
  assert.throws(()=>build('sliding','body-frame',1,panels.map(p=>p.id==='right'?{...p,height:70}:p)),/правая стенка/);
});

test('Несколько створок, поворотные опоры и пазовая рамка дают воспроизводимые контуры',()=>{
  const build=(type,mount,count)=>buildPanelModel({...source,lid:{type,mount,count,thickness:4}},LID_MECHANISMS_VERSION);
  const roundTrip=model=>assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
  for (const mount of ['external','pivots']) {
    const model=build('hinged',mount,4);
    const opened=openPanelLid(model);
    assert.equal(model.parts.length,2+(mount==='pivots'?12:4));
    for (const id of ['case-lid','case-lid-2','case-lid-3','case-lid-4']) {
      const leaf=model.parts.find(part=>part.id===id), open=opened.parts.find(part=>part.id===id);
      assert.deepEqual(open.outline,leaf.outline);
      assert.notDeepEqual(open.frame,leaf.frame);
      if(mount==='pivots') {
        const pivot=toWorld(leaf.frame,[2.4,0],2);
        const front=model.parts.find(part=>part.id===id+'-front');
        const [hx,hz]=front.holes[0][0];
        const holeCenter=toWorld(front.frame,[hx-.69*4,hz],4);
        const close=(a,b)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<1e-8));
        close(holeCenter,pivot);
        close(toWorld(open.frame,[2.4,0],2),pivot);
        assert.equal(readDxf(exportPartDXF(model,front.id)).polygons.length,2);
      }
    }
    roundTrip(model);
  }
  const model=build('sliding','frame',1);
  const frame=model.parts.find(part=>part.id==='case-lid-frame'), rail=model.parts.find(part=>part.id==='case-rail-left');
  assert.equal(frame.holes.length,1);
  assert.equal(frame.outline.filter(([x])=>x===4).length,6);
  assert.equal(rail.outline.filter(([,z])=>z===rail.height).length,6);
  assert.equal(readSvg(exportPartSVG(model,frame.id)).length,2);
  assert.deepEqual(validateLayout(model,layoutParts(model)),[]);
  roundTrip(model);
  assert.ok(build('hinged','pivots',8).parts.some(part=>part.id==='case-lid-8-back'));
  assert.throws(()=>build('hinged','pivots',9),/число створок/);
  assert.throws(()=>buildPanelModel({...source,lid:{type:'hinged',mount:'pivots',count:8,thickness:6}},
    LID_MECHANISMS_VERSION),/Увеличьте корпус/);
});

test('Крышка свободной сборки сохраняет корпус, пересчитывается и экспортируется в закрытом положении',()=>{
  for (const [type,count] of [['hinged',1],['sliding',5]]) {
    const model=buildPanelModel({...source,lid:{type,thickness:4}},LID_PANEL_VERSION);
    const lid=model.parts.find(part=>part.id==='case-lid');
    assert.deepEqual(model.parts.slice(0,2),buildPanelModel(source).parts);
    assert.equal(model.parts.length,2+count);
    assert.equal(lid.frame.origin[2],96);
    assert.deepEqual(validateGeometry(model),[]);
    assert.deepEqual(validateLayout(model,layoutParts(model)),[]);
    const opened=openPanelLid(model);
    const openLid=opened.parts.find(part=>part.id===lid.id);
    assert.deepEqual(openLid.outline,lid.outline);
    if (type==='hinged') {
      const pivot=[0,lid.height];
      assert.ok(toWorld(openLid.frame,pivot,lid.thickness).every((v,i)=>
        Math.abs(v-toWorld(lid.frame,pivot,lid.thickness)[i])<1e-8));
      assert.ok(openLid.frame.origin[2]>lid.frame.origin[2]);
    } else {
      assert.ok(openLid.frame.origin[1]<lid.frame.origin[1]);
      assert.equal(openLid.frame.origin[2],lid.frame.origin[2]);
    }
    assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
    const moved=movePanelPreview(model,'back',[0,0,12],null,new Set());
    assert.equal(moved.model.parts.find(part=>part.id===lid.id).frame.origin[2],108);
    assert.deepEqual(moved.model.source.lid,model.source.lid);
  }
  assert.throws(()=>buildPanelModel({...source,lid:{type:'sliding',thickness:0}},LID_PANEL_VERSION),/толщину/);
  assert.throws(()=>buildPanelModel({...source,lid:{type:'hinged',thickness:4}},EDGE_PANEL_VERSION));
});

test('Плоскость XZ, отрицательная координата и стык дают согласованные габариты',()=>{
  const model=buildPanelModel(source);
  assert.deepEqual(validateGeometry(model),[]);
  assert.deepEqual(model.params,{width:120,depth:80,height:96,thickness:null});
  assert.deepEqual(toWorld(model.parts[1].frame,[120,92],6),[60,0,96]);
  const layout=layoutParts(model,{quantity:2});
  assert.equal(layout.sheets.length,2);
  assert.deepEqual(validateLayout(model,layout),[]);
  const mixed=structuredClone(layout);
  mixed.sheets[0].placements.push(mixed.sheets[1].placements.pop());
  assert.ok(validateLayout(model,mixed).some(e=>e.message.includes('толщины')));
});

test('Общие ребро и точка, зазор, проникновение и повтор пары отклоняются',()=>{
  for(const change of [{y:80},{x:60,y:80},{z:5},{z:3}]){
    assert.throws(()=>buildPanelModel({...source,panels:[bottom,{...back,...change}]}));
  }
  for(const pair of [['base','back'],['base','base'],['absent','back']]){
    assert.throws(()=>buildPanelModel({...source,joints:[...source.joints,pair]}));
  }
  assert.throws(()=>buildPanelModel({panels:[bottom,{...back,z:3}],joints:[]}),/Пересекаются/);
});

test('Перенос снимает старую отметку контакта после разъединения панелей',()=>{
  const legacy=buildPanelModel(source,LEGACY_PANEL_VERSION);
  const moved=movePanelPreview(legacy,'back',[0,0,12],null,new Set());
  assert.equal(moved.model.engineVersion,LEGACY_PANEL_VERSION);
  assert.deepEqual(moved.model.source.joints,[]);
  assert.deepEqual(legacy.source.joints,source.joints);
});

test('Формат 2 сохраняет пустой и собранный проекты и проверяет снимок при импорте',()=>{
  const empty=createProject('free');
  for (const project of [empty,{...empty,model:buildPanelModel(source,LEGACY_PANEL_VERSION)},{...empty,model:buildPanelModel(source)}]) {
    const copy=parseProject(serializeProject(project));
    assert.deepEqual(copy.model,project.model);
    assert.notEqual(copy.id,project.id);
    assert.deepEqual(duplicateProject(project).model,project.model);
  }
  const altered={...empty,model:buildPanelModel(source)};
  altered.model.parts[0].outline[1][0]++;
  assert.throws(()=>parseProject(JSON.stringify(altered)),/Снимок/);
  altered.model.engineVersion='2.99.0';
  assert.throws(()=>parseProject(JSON.stringify(altered)),{code:'VERSION'});
  assert.equal(parseProject(serializeProject(createProject('open-box'))).formatVersion,1);
});

const wall={id:'wall',name:'Боковина',width:80,height:100,thickness:4,plane:'YZ',x:0,y:0,z:0};
const shelf={id:'shelf',name:'Полка',width:120,height:60,thickness:6,plane:'XY',x:4,y:0,z:30};
const cut={type:'through-tabs',tab:'shelf',slot:'wall',axis:0,side:-1,count:2,width:12};
const joined={panels:[wall,shelf],joints:[cut]};

test('Маркер размера удерживает ближайшую грань и оставляет противоположный край на месте',()=>{
  const base={...shelf,z:0};
  const target={...wall,x:128,z:6};
  const model=buildPanelModel({panels:[base,target],joints:[]});
  const resize=(delta,held)=>resizePanelPreview(model,base.id,'width',delta,held);
  const first=resize(3);
  assert.equal(first.highlight.resizeSnap,target.id);
  assert.deepEqual(first.model.source.panels[0],{...base,width:124});
  assert.equal(resize(9,first.held).model.source.panels[0].width,124);
  assert.equal(resize(12,first.held).highlight,null);
  assert.equal(resizePanelPreview(model,base.id,'width',3,null,new Set([target.id])).model.source.panels[0].width,123);
  const opposite=resizePanelPreview(model,base.id,'height',-10,null,new Set(),-1);
  assert.deepEqual(opposite.model.source.panels[0],{...base,y:10,height:50});
});

test('Общая кромка прилипает в пределах 3 мм и удерживается до 6 мм',()=>{
  const model=buildPanelModel({panels:[{...wall,z:8},{...shelf,x:6,z:0}],joints:[]});
  const move=(delta,held)=>movePanelPreview(model,'shelf',delta,held,new Set());
  assert.equal(move([2,0,0]).highlight,null);
  const captured=move([0,0,0]);
  assert.deepEqual(captured.highlight.line,[[4,0,8],[4,60,8]]);
  assert.equal(captured.model.source.panels[1].x,4);
  assert.deepEqual(move([3,0,0],captured.held).highlight.line,captured.highlight.line);
  assert.equal(move([5,0,0],captured.held).highlight,null);
});

test('Список включает три смежные пары, включая общую кромку',()=>{
  const panels=[{...wall,z:6},{...shelf,y:4,z:0},
    {...wall,id:'front',plane:'XZ',width:120,x:4}];
  const pairs=jointContacts(panels);
  assert.equal(pairs.length,3);
  const {tab,slot,axis,side,edgeSide}=pairs.find(p=>p.edge);
  const model=buildPanelModel({panels,joints:[{...cut,type:'edge-teeth',tab,slot,axis,side,edgeSide}]},EDGE_PANEL_VERSION);
  assert.deepEqual(validateGeometry(model),[]);
  assert.deepEqual(model.parts.map(p=>p.outline.length),[12,16,4]);
  for (const id of [tab,slot]) {
    const {outline,height}=model.parts.find(p=>p.id===id);
    const [svg]=readSvg(exportPartSVG(model,id));
    const dxf=readDxf(exportPartDXF(model,id));
    assert.ok(dxf.millimetres && dxf.polygons[0].closed);
    assert.equal(svg.length,outline.length);
    for (const [i,[x,y]] of dxf.polygons[0].points.entries()) {
      assert.ok(Math.abs(x-svg[i][0])<1e-6 && Math.abs(height-y-svg[i][1])<1e-6);
    }
  }
  assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
});

test('Угловые зубцы и открытые вырезы дополняют друг друга на обеих кромках',()=>{
  for (const [z,edgeSide] of [[0,-1],[94,1]]) {
    const source={panels:[wall,{...shelf,z}],joints:[{...cut,type:'corner-teeth',edgeSide}]};
    const model=buildPanelModel(source,'2.2.0');
    assert.deepEqual(validateGeometry(model),[]);
    assert.deepEqual(model.parts.map(p=>p.outline.length),[12,12]);
    assert.deepEqual(model.parts.map(p=>p.holes.length),[0,0]);
    assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
    assert.throws(()=>buildPanelModel(source,PANEL_VERSION),/вид и параметры/);
  }
});

test('Шипы проходят через всю толщину пазов. Один снимок задаёт меши, размещение и резервный JSON',()=>{
  const model=buildPanelModel(joined);
  assert.equal(model.engineVersion,PANEL_VERSION);
  const [slot,tab]=model.parts;
  assert.deepEqual(slot.holes,[[[12,30],[24,30],[24,36],[12,36]],[[36,30],[48,30],[48,36],[36,36]]]);
  assert.equal(tab.outline.length,12);
  assert.equal(tab.width,124);
  assert.deepEqual(tab.frame.origin,[0,0,30]);
  assert.deepEqual(validateGeometry(model),[]);
  const meshes=buildScene(model).parts;
  assert.deepEqual(meshes[1].box.min,[0,0,30]);
  assert.ok([12,24,36,48].every(y=>meshes[1].vertices.some(({p})=>p[0]===0&&p[1]===y)));
  assert.ok(slot.holes.flat().every(point=>[0,4].every(h=>meshes[0].vertices.some(({p})=>p.every((v,i)=>v===toWorld(slot.frame,point,h)[i])))));
  assert.equal(layoutParts(model).sheets.flatMap(s=>s.placements).find(p=>p.partId==='shelf').width,124);
  assert.deepEqual(parseProject(serializeProject({...createProject('free'),model})).model,model);
  assert.throws(()=>buildPanelModel(joined,LEGACY_PANEL_VERSION),/вид и параметры/);
});

test('Для двух направлений всех осей технологический стык строится вдоль фактической пласти',()=>{
  const panels=['XY','XZ','YZ'].map((plane,i)=>({...shelf,id:'part-'+i,plane,width:80,height:80,x:20,y:20,z:20,thickness:4}));
  for (const [i,axis] of ['z','y','x'].entries()) for (const side of [-1,1]) {
    const tab=panels[(i+1)%3];
    const slot={...panels[i],x:0,y:0,z:0,[axis]:side<0?16:100,width:130,height:130};
    const [pair]=throughContacts([tab,slot]);
    const model=buildPanelModel({panels:[tab,slot],joints:[{...cut,tab:pair.tab,slot:pair.slot,axis:pair.axis,side:pair.side}]});
    assert.equal(pair.side,side);
    assert.deepEqual(validateGeometry(model),[]);
    assert.equal(model.parts[1].holes.length,2);
    assert.ok([model.parts[0].width,model.parts[0].height].includes(84));
  }
});

test('Проверяются потеря контакта, кромки, перекрытие пазов, размер шипов и пересечение материала',()=>{
  const changed=(values)=>buildPanelModel({...joined,panels:[wall,{...shelf,...values}]});
  assert.deepEqual(changed({z:40}).parts[0].holes[0][0],[12,40]);
  assert.throws(()=>changed({z:94}),/Боковина.*касается кромки/);
  assert.throws(()=>changed({x:5}),/Полка.*сохранять контакт/);
  assert.throws(()=>buildPanelModel({...joined,joints:[{...cut,width:30}]}),/Полка.*не помещаются/);
  const opposite={...shelf,x:-120,id:'another',name:'Вторая полка'};
  assert.throws(()=>buildPanelModel({panels:[...joined.panels,opposite],
    joints:[cut,{...cut,tab:opposite.id,side:1}]}),/Боковина.*пересекает другой вырез/);
  const third={...opposite,x:-116,z:29};
  assert.throws(()=>buildPanelModel({panels:[...joined.panels,third],joints:[cut]}),/Пересекаются панели/);
});

test('Перенос держит торец у ближайшей грани и сохраняет кромку до порога отпускания',()=>{
  const model=buildPanelModel({panels:[wall,{...shelf,x:15,y:6}],joints:[]});
  const move=(delta,held)=>movePanelPreview(model,'shelf',delta,held,new Set());
  assert.equal(move([-6,0,0]).highlight,null);
  const captured=move([-8,-4,4]);
  assert.deepEqual([captured.model.source.panels[1].x,captured.model.source.panels[1].y,captured.model.source.panels[1].z],[4,0,34]);
  assert.equal(captured.highlight.pair.slot,'wall');
  const sliding=move([-5,-1,14],captured.held);
  assert.deepEqual([sliding.model.source.panels[1].x,sliding.model.source.panels[1].y,sliding.model.source.panels[1].z],[4,0,44]);
  assert.equal(move([-2,1,14],sliding.held).highlight,null);
  assert.match(move([-24,0,0],captured.held).error,/Пересекаются/);
  const nearest={...wall,id:'near',x:5};
  const two=buildPanelModel({panels:[wall,nearest,shelf].map(p=>p===shelf?{...p,x:16}:p),joints:[]});
  assert.equal(movePanelPreview(two,'shelf',[-5,0,0],null,new Set()).highlight.pair.slot,'near');
});
