import assert from 'node:assert/strict';
import test from 'node:test';
import {generateProject,layoutParts,partArea,TEMPLATES} from '../geometry/engine.js';
import {contourPath,arrangeDrawing,sheetDrawing} from '../studio/drawing.js';

test('2D использует все вершины внешнего контура и отверстий ядра',()=>{
  for (const tmpl of TEMPLATES) for (const part of generateProject(tmpl.id).parts) {
    const runs=contourPath(part).split(' Z').filter(run=>run.trim());
    assert.equal(runs.length,1+part.holes.length);
    assert.deepEqual(runs.map(run=>run.trim().split(/[ML]/).slice(1).map(pair=>pair.trim().split(' ').map(Number))),
      [part.outline,...part.holes]);
  }
});

test('Чертёж вписывает каждую деталь в мобильную и настольную область без наложения',()=>{
  for (const [w,h] of [[300,250],[510,420],[900,650]]) for (const dims of [true,false]) {
    const model=generateProject('organizer',{dividers:12});
    const {items,scale}=arrangeDrawing(model.parts,w,h,dims);
    assert.equal(items.length,model.parts.length);assert.ok(scale>0);
    items.forEach(({x,y,part},i)=>{
      const right=x+part.width*scale,bottom=y+part.height*scale;
      assert.ok(x>=0 && y>=0 && right<=w && bottom<=h);
      for (const other of items.slice(0,i)) {
        assert.ok(right<=other.x || x>=other.x+other.part.width*scale
          || bottom<=other.y || y>=other.y+other.part.height*scale);
      }
    });
  }
});

test('Положение и загрузка каждого листа вычислены по фактической раскладке',()=>{
  const model=generateProject('organizer'),layout=layoutParts(model,{sheetWidth:350,sheetHeight:250,quantity:2});
  assert.ok(layout.sheets.length>1);
  for (const [i,sheet] of layout.sheets.entries()) {
    const output=sheetDrawing(model,layout,i,750,550);
    assert.equal(output.items.length,sheet.placements.length);
    let area=0;
    for (const [j,item] of output.items.entries()) {
      const placement=sheet.placements[j];
      assert.equal(item.part.id,placement.partId);
      assert.ok(Math.abs((item.x-output.x)/output.scale-placement.x)<1e-8);
      assert.ok(Math.abs((item.y-output.y)/output.scale-placement.y)<1e-8);
      assert.equal(item.copy,placement.copy);area+=partArea(item.part);
    }
    assert.ok(Math.abs(output.utilization-area*100/(layout.sheetWidth*layout.sheetHeight))<1e-8);
  }
  assert.equal(sheetDrawing(model,null,0,800,600),null);
  assert.equal(sheetDrawing(model,layout,layout.sheets.length,800,600),null);
});
