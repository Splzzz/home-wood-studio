import test from 'node:test';
import assert from 'node:assert/strict';
import {buildScene, cameraAxes, transformPoint, triangulateContours} from '../studio/viewport-mesh.js';
import {makeRaster,findMaterial} from '../studio/viewport-raster.js';
import {generateProject, TEMPLATES, partArea} from '../geometry/engine.js';

function areaTriangle([[ax,ay],[bx,by],[cx,cy]]) {
  return Math.abs((bx-ax)*(cy-ay)-(cx-ax)*(by-ay))/2;
}

test('В разнесённой коробке рамка целиком выше крышки, а крышка выше стенок',()=>{
  const {parts}=buildScene(generateProject('sliding-lid-box'));
  const frame=parts.find(part=>part.id==='lid-frame');
  const lid=parts.find(part=>part.id==='lid');
  assert.ok(frame.box.min[2]+frame.explosion[2]>lid.box.max[2]+lid.explosion[2]);
  assert.ok(frame.explosion[2]>lid.explosion[2]);
});

test('Треугольники лицевых граней сохраняют площадь реальных деталей с пазами и отверстиями',()=>{
  for (const template of TEMPLATES) {
    const model=generateProject(template.id);
    for (const part of model.parts) {
      const mesh=triangulateContours([part.outline,...part.holes]);
      const total=mesh.reduce((sum,triangle)=>sum+areaTriangle(triangle),0);
      assert.ok(Math.abs(total-partArea(part))<.00001,part.id);
    }
    const {size}=buildScene(model);
    const {width,depth,height,thickness}=model.params;
    assert.deepEqual(size.map(Math.round),[width+(template.id==='hinged-box'?thickness:0),depth,height]);
  }
});

test('Камера использует Z вверх, пресет спереди показывает ширину и высоту',()=>{
  const camera={...cameraAxes(0,0),center:[0,0,0],cx:120,cy:60,scale:1,perspective:false};
  assert.deepEqual(transformPoint([10,5,3],[0,0,0],camera),[130,57,-5,1]);
});

test('Изменение параметров сохраняет меши деталей с теми же контурами и положением',()=>{
  const initial=buildScene(generateProject('organizer'));
  const next=buildScene(generateProject('organizer',{dividers:3}),initial);
  assert.equal(initial.parts.find(p=>p.id==='front'),next.parts.find(p=>p.id==='front'));
  assert.notEqual(initial.parts[0],next.parts[0]);
  assert.equal(next.parts.length,8);
});

function memoryCanvas() {
  return {createElement:()=>({getContext:()=>({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){}})})};
}
function rasterOptions(width,height) {
  return {width,height,material:'birch',spread:0,hidden:new Set(),selected:null,style:'solid',lighting:1,dpr:1};
}
function camera(scene,preset,scale,width,height) {
  return {...cameraAxes(...preset),center:scene.center,cx:width/2,cy:height/2,scale,perspective:false};
}

test('Буфер глубины выбирает переднюю стенку и открывает перегородки после скрытия',()=>{
  const scene=buildScene(generateProject('organizer')), width=180,height=120;
  const raster=makeRaster(memoryCanvas()), params=rasterOptions(width,height);
  const view=camera(scene,[0,0],.6,width,height);
  const p=Math.floor(width/2)+Math.floor(height/2)*width;
  const solid=raster.render(scene,view,params);
  assert.equal(scene.parts[solid.owner[p]-1].id,'front');
  assert.equal(solid.owner[0],0);
  assert.equal(solid.data[4*p+3],255);
  const uncovered=raster.render(scene,view,{...params,hidden:new Set(['front'])});
  assert.equal(scene.parts[uncovered.owner[p]-1].id,'back');
});

test('Сетка карандашницы оставляет видимые сквозные отверстия в изолированной детали',()=>{
  const scene=buildScene(generateProject('pencil-cup')),plate=scene.parts.find(p=>p.id==='pencil-guide');
  assert.ok(plate);
  const width=180,height=180,view=camera(scene,[0,Math.PI/2],1.7,width,height), params=rasterOptions(width,height);
  const frame=makeRaster(memoryCanvas()).render(scene,view,{...params,hidden:new Set(scene.parts.filter(p=>p!==plate).map(p=>p.id))});
  const model=generateProject('pencil-cup');
  for (const ring of model.parts.find(p=>p.id===plate.id).holes) {
    const [u,v]=ring.reduce(([x,y],p)=>[x+p[0]/ring.length,y+p[1]/ring.length],[0,0]);
    const [x,y]=transformPoint([u+plate.frame.origin[0],v+plate.frame.origin[1],plate.frame.origin[2]],[0,0,0],view);
    assert.equal(frame.owner[(y|0)*width+(x|0)],0);
  }
});

test('Материалы принимают подписи интерфейса и безопасное значение по умолчанию',()=>{
  assert.equal(findMaterial('Фанера берёзовая'),'birch');
  assert.equal(findMaterial('МДФ 6 мм'),'mdf');
  assert.equal(findMaterial({name:'Дуб'}),'oak');
  assert.equal(findMaterial('Неизвестный материал'),'birch');
});
