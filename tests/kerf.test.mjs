import assert from 'node:assert/strict';
import test from 'node:test';
import {cuttingModel,generateProject,layoutParts,validateLayout,LEGACY_ENGINE_VERSION,TEMPLATES} from '../geometry/engine.js';
import {exportSVG,exportDXF,exportPartSVG,exportPartDXF,exportCSV} from '../geometry/export.js';
import {sheetDrawing} from '../studio/drawing.js';
import {createProject,serializeProject,parseProject} from '../studio/projects.js';
import {checkSheet,readSvg} from './export-checks.mjs';

test('zero kerf preserves legacy and current cuts',()=>{
  for(const model of [generateProject('open-box'),generateProject('open-box',{},LEGACY_ENGINE_VERSION)]){
    assert.equal(cuttingModel(model,0),model);
    assert.deepEqual(layoutParts(model,{kerf:0}),layoutParts(model));
    for(const [sheet,part] of [[exportSVG,exportPartSVG],[exportDXF,exportPartDXF]]){
      assert.equal(sheet(model,layoutParts(model,{kerf:0})),sheet(model));
      assert.equal(part(model,'front',0),part(model,'front'));
    }
  }
});

test('kerf offsets each wall edge outward and a closed slot inward',()=>{
  const model=generateProject('open-box');
  // The stock box has edge notches. Use a closed rectangular test slot in its bottom.
  const slot=[[20,20],[32,20],[32,24],[20,24]];
  model.parts[0].holes.push(slot);
  const before=structuredClone(model), kerf=0.2, cut=cuttingModel(model,kerf);
  const front=model.parts.find(part=>part.id==='front');
  const wall=cut.parts.find(part=>part.id==='front');
  const winding=Math.sign(front.outline.reduce((sum,[x,y],i,ring)=>{
    const [nx,ny]=ring[(i+1)%ring.length];
    return sum+x*ny-y*nx;
  },0));
  front.outline.forEach(([x,y],i,ring)=>{
    const [nx,ny]=ring[(i+1)%ring.length];
    const [cx,cy]=wall.outline[i];
    const normalShift=winding*((cx-x-.1)*(ny-y)-(cy-y-.1)*(nx-x))/Math.hypot(nx-x,ny-y);
    assert.ok(Math.abs(normalShift-.1)<1e-6);
  });
  assert.deepEqual(cut.parts[0].holes[0],[[20.2,20.2],[32,20.2],[32,24],[20.2,24]]);
  assert.deepEqual(model,before);
  assert.equal(exportCSV(model),exportCSV(before));
  const layout=layoutParts(model,{kerf});
  for (const sheet of layout.sheets){
    const preview=sheetDrawing(model,layout,sheet.index,850,600);
    const svg=exportSVG(model,layout,sheet.index);
    checkSheet(cut,layout,sheet,svg,exportDXF(model,layout,sheet.index));
    assert.deepEqual(preview.items.map(item=>item.part),sheet.placements.map(p=>cut.parts.find(part=>part.id===p.partId)));
  }
  for(const part of cut.parts){
    assert.deepEqual(readSvg(exportPartSVG(model,part.id,kerf)),[part.outline,...part.holes]);
    checkSheet(cut,{sheetWidth:part.width,sheetHeight:part.height},{placements:[{partId:part.id,x:0,y:0}]},
      exportPartSVG(model,part.id,kerf),exportPartDXF(model,part.id,kerf));
  }
  assert.throws(()=>cuttingModel(model,4),/Дно.*исчезает участок/);
  assert.throws(()=>cuttingModel(model,5),/Дно.*исчезает участок/);
});

test('kerf checks effective sheet bounds and neighboring trajectories',()=>{
  const model=generateProject('open-box');
  assert.throws(()=>layoutParts(model,{sheetWidth:210,kerf:.2}),/не помещается на лист/);
  const layout=layoutParts(model,{kerf:.2,gap:0,margin:0});
  assert.deepEqual(validateLayout(model,layout),[]);
  const [first,second]=layout.sheets[0].placements;
  second.x=first.x+first.width;
  second.y=first.y;
  assert.throws(()=>exportSVG(model,layout),/Лист 1.*соседней траекторией/);
  first.x=-1;
  assert.throws(()=>exportDXF(model,layout),/Лист 1.*выходит за рабочую область/);
});

test('kerf and incomplete decimal drafts are carried by project JSON',()=>{
  const project={...createProject('open-box'),kerf:.15,draft:{kerf:'0,'}};
  const restored=parseProject(serializeProject(project));
  assert.equal(restored.kerf,.15);
  assert.deepEqual(restored.draft,project.draft);
  assert.deepEqual(restored.model,project.model);
  assert.throws(()=>serializeProject({...project,kerf:-.15}),/неотрицательную ширину реза/);
  assert.equal(parseProject(serializeProject(createProject('open-box'))).kerf,undefined);
});

test('kerf works on all template defaults, including polygonal curves',()=>{
  for(const {id} of TEMPLATES){
    const model=generateProject(id), kerf=.15;
    const layout=layoutParts(model,{kerf}), cut=cuttingModel(model,kerf);
    assert.deepEqual(validateLayout(model,layout),[],id);
    for(const sheet of layout.sheets){
      checkSheet(cut,layout,sheet,exportSVG(model,layout,sheet.index),exportDXF(model,layout,sheet.index));
    }
    const restored=parseProject(serializeProject({...createProject(id),kerf}));
    assert.equal(restored.kerf,kerf);
    assert.deepEqual(restored.model,model);
  }
  const tray=generateProject('tray');
  const nominal=tray.parts.find(part=>part.holes.length);
  const compensated=cuttingModel(tray,.2).parts.find(part=>part.id===nominal.id);
  const span=(ring,axis)=>Math.max(...ring.map(p=>p[axis]))-Math.min(...ring.map(p=>p[axis]));
  for(const axis of [0,1]){
    const shrink=span(nominal.holes[0],axis)-span(compensated.holes[0],axis);
    assert.ok(shrink>=.199 && shrink<=.203);
  }
});

test('empty free projects accept stored kerf and kerf drafts in format 2',()=>{
  const project={...createProject('free'),kerf:.15,draft:{kerf:'0,'}};
  const restored=parseProject(serializeProject(project));
  assert.equal(restored.kerf,.15);
  assert.deepEqual(restored.draft,{kerf:'0,'});
  assert.deepEqual(restored.model.parts,[]);
  assert.throws(()=>serializeProject({...project,draft:{width:'200'}}));
});
