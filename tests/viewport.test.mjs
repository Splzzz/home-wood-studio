import test from 'node:test';
import assert from 'node:assert/strict';
import {buildScene, cameraAxes, classicPartPose, partPose, prepareDisassembly, transformPoint, translationHits, triangulateContours} from '../studio/viewport-mesh.js';
import {makeRaster} from '../studio/viewport-raster.js';
import {generateProject, LEGACY_GIFT_BAG_ENGINE_VERSION, TEMPLATES, partArea} from '../geometry/engine.js';
import {buildPanelModel} from '../geometry/panels.js';

test('Уложенные панели свободной сборки остаются на месте до 100 %',()=>{
  const scene=buildScene(buildPanelModel({panels:[
    {id:'base',name:'Дно',plane:'XY',width:100,height:70,thickness:4,x:50,y:20,z:8},
    {id:'wall',name:'Стенка',plane:'XZ',width:100,height:50,thickness:4,x:50,y:20,z:12}
  ],joints:[]}));
  for (const part of scene.parts) {
    const points=spread=>part.contourEdges.map(partPose(scene,part,spread).point);
    assert.deepEqual(points(.92),points(1));
    assert.ok(Math.abs(Math.min(...points(1).map(point=>point[2]))-scene.box.min[2])<1e-8);
  }
});

test('Общая разборка переносит детали сразу над их местами в локальной раскладке',()=>{
  for (const {id} of TEMPLATES) {
    const scene=buildScene(generateProject(id));
    const plan=prepareDisassembly(scene);
    if (plan.bottom) continue;
    for (const part of scene.parts) {
      const staged=partPose(scene,part,.88);
      const final=partPose(scene,part,1);
      for (const point of part.contourEdges) {
        const a=staged.point(point),b=final.point(point);
        assert.deepEqual(a.slice(0,2),b.slice(0,2),id);
        assert.ok(Math.abs(a[2]-b[2]-plan.lift)<1e-8,id);
      }
    }
  }
});

function areaTriangle([[ax,ay],[bx,by],[cx,cy]]) {
  return Math.abs((bx-ax)*(cy-ay)-(cx-ax)*(by-ay))/2;
}

test('Классическое разнесение увеличивает просвет между рамкой и сдвижной крышкой',()=>{
  const scene=buildScene(generateProject('sliding-lid-box'));
  const frame=scene.parts.find(part=>part.id==='lid-frame');
  const lid=scene.parts.find(part=>part.id==='lid');
  let previous=frame.box.min[2]-lid.box.max[2];
  for (let percent=1;percent<=100;percent++){
    const framePose=classicPartPose(frame,percent/100);
    const lidPose=classicPartPose(lid,percent/100);
    const gap=framePose.point(frame.box.min)[2]-lidPose.point(lid.box.max)[2];
    assert.ok(gap>previous);
    previous=gap;
  }
});

test('Рамка сдвижной крышки выходит перед створкой',()=>{
  const scene=buildScene(generateProject('sliding-lid-box'));
  partPose(scene,scene.parts[0],.5);
  const order=[...scene.disassembly.routes.keys()].map(part=>part.id);
  assert.ok(order.indexOf('lid-frame')<order.indexOf('lid'));
});

test('Разъёмные шаблоны проверены на всём пути выхода',()=>{
  const models=TEMPLATES.filter(template=>template.id!=='hinged-box').map(template=>generateProject(template.id));
  models.push(generateProject('organizer',{dividers:12}));
  models.push(generateProject('gift-bag',{},LEGACY_GIFT_BAG_ENGINE_VERSION));
  for (const model of models) {
    const scene=buildScene(model);
    partPose(scene,scene.parts[0],.5);
    const {routes,fallback,bottom,walls}=scene.disassembly;
    if (bottom) {
      for (const [part,a] of walls) for (const [other,b] of walls) {
        if (part===other) continue;
        const delta=[0,0,0];
        delta[a.axis]+=a.displacement;delta[b.axis]-=b.displacement;
        assert.equal(translationHits(part,other,delta),false,`${model.templateId} / ${part.id} / ${other.id}`);
      }
      continue;
    }
    const captured=model.templateId==='gift-bag' && model.engineVersion!==LEGACY_GIFT_BAG_ENGINE_VERSION;
    assert.equal(fallback,captured?1:0,model.templateId);
    const order=[...routes.keys()];
    for (const [index,part] of order.entries()) {
      if (captured && part.id==='front') {
        assert.equal(routes.get(part).fade,true);
        continue;
      }
      for (const obstacle of order.slice(index+1)) {
        assert.equal(translationHits(part,obstacle,routes.get(part).delta),false,
          [model.templateId,part.id,obstacle.id].join(' / '));
      }
    }
  }
});

test('Шарнир с заблокированным выходом исчезает до переноса и остаётся доступен при сборке',()=>{
  const scene=buildScene(generateProject('hinged-box'));
  partPose(scene,scene.parts[0],.5);
  const {routes,total}=scene.disassembly;
  const [part,route]=[...routes].find(([,item])=>item.fade);
  const midpoint=.88*(route.start+route.segments[0].distance/2)/total;
  assert.ok(partPose(scene,part,midpoint).opacity<1e-8);
  assert.ok(partPose(scene,part,midpoint-.01).opacity>0);
  assert.ok(partPose(scene,part,midpoint+.01).opacity>0);
  assert.equal(partPose(scene,part,0).opacity,1);
  assert.equal(partPose(scene,part,1).opacity,1);
});

test('Дно остаётся на месте, детали раскрываются наружу и не опускаются ниже опоры',()=>{
  function boxAt(scene,part,spread) {
    const pose=partPose(scene,part,spread);
    const points=part.contourEdges.map(pose.point);
    return [Math.min,Math.max].map(fn=>[0,1,2].map(i=>fn(...points.map(p=>p[i]))));
  }
  for (const id of ['organizer','open-box','lidded-box','tray']) {
    const scene=buildScene(generateProject(id));
    for (let percent=1;percent<=100;percent++) {
      const spread=percent/100;
      const boxes=scene.parts.map(part=>[part,boxAt(scene,part,spread)]);
      const [bottom,base]=boxes.find(([part])=>part.id==='bottom');
      assert.ok(scene.disassembly.bottom);
      assert.deepEqual(base,boxAt(scene,bottom,0));
      for (const [i,[part,[min,max]]] of boxes.entries()) {
        assert.ok(min[2]>=base[0][2]-1e-7,`${id} / ${percent} / ${part.id}`);
        if (spread<(id==='lidded-box' ? .57 : .40)) continue;
        for (const [other,[lo,hi]] of boxes.slice(i+1)) {
          assert.ok(min.some((value,axis)=>value>=hi[axis]-1e-7 || max[axis]<=lo[axis]+1e-7),
            [id,percent,part.id,other.id].join(' / '));
        }
      }
    }
  }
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

test('Полная разборка укладывает жёсткие детали на опору с единым зазором',()=>{
  const models=TEMPLATES.map(template=>generateProject(template.id));
  const oblique=structuredClone(models[0]);
  const angle=Math.PI/6;
  oblique.parts[0].frame={origin:[12,34,56],u:[1,0,0],
    v:[0,Math.cos(angle),Math.sin(angle)],n:[0,-Math.sin(angle),Math.cos(angle)]};
  models.push(oblique);
  for (const model of models) {
    const original=JSON.stringify(model);
    const scene=buildScene(model);
    const boxes=scene.parts.map(part=>{
      const assembled=partPose(scene,part,0);
      const flat=partPose(scene,part,1),middle=partPose(scene,part,.75);
      const [a,b]=part.vertices.map(vertex=>vertex.p);
      const distance=(p,q)=>Math.hypot(...p.map((v,i)=>v-q[i]));
      assert.deepEqual(assembled.point(a),a);
      const normal=flat.normal(part.frame.n);
      assert.ok(Math.abs(normal[0])+Math.abs(normal[1])<1e-8);
      for (const pose of [middle,flat]) {
        assert.ok(Math.abs(distance(pose.point(a),pose.point(b))-distance(a,b))<1e-8);
      }
      const points=part.vertices.map(({p})=>flat.point(p));
      assert.ok(points.every(p=>Math.min(Math.abs(p[2]-scene.box.min[2]),
        Math.abs(p[2]-scene.box.min[2]-part.thickness))<1e-8));
      const range=(axis,fn)=>fn(...points.map(point=>point[axis]));
      return [range(0,Math.min),range(1,Math.min),range(0,Math.max),range(1,Math.max)];
    });
    for (const [i,a] of boxes.entries()) for (const b of boxes.slice(i+1)) {
      assert.ok(Math.max(b[0]-a[2],a[0]-b[2],b[1]-a[3],a[1]-b[3])>=12-1e-8);
    }
    for (const axis of scene.disassembly.bottom?[]:[0,1]) {
      const low=Math.min(...boxes.map(box=>box[axis]));
      const high=Math.max(...boxes.map(box=>box[axis+2]));
      assert.ok(Math.abs((low+high)/2-scene.center[axis])<1e-8);
    }
    assert.equal(JSON.stringify(model),original);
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
  return {width,height,spread:0,hidden:new Set(),selected:null,style:'solid',lighting:1,dpr:1};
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
