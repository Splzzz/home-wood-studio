import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPanelModel} from '../geometry/panels.js';
import {layoutParts,toWorld,validateGeometry,validateLayout} from '../geometry/engine.js';
import {createProject,duplicateProject,parseProject,serializeProject} from '../studio/projects.js';

const bottom={id:'base',name:'Дно',width:120,height:80,thickness:4,plane:'XY',x:-60,y:0,z:0};
const back={...bottom,id:'back',name:'Стенка',plane:'XZ',z:4,height:92,thickness:6};
const source={panels:[bottom,back],joints:[['back','base']]};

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

test('Формат 2 сохраняет пустой и собранный проекты и проверяет снимок при импорте',()=>{
  const empty=createProject('free');
  for (const project of [empty,{...empty,model:buildPanelModel(source)}]) {
    const copy=parseProject(serializeProject(project));
    assert.deepEqual(copy.model,project.model);
    assert.notEqual(copy.id,project.id);
    assert.deepEqual(duplicateProject(project).model,project.model);
  }
  const altered={...empty,model:buildPanelModel(source)};
  altered.model.parts[0].outline[1][0]++;
  assert.throws(()=>parseProject(JSON.stringify(altered)),/Снимок/);
  altered.model.engineVersion='2.1.0';
  assert.throws(()=>parseProject(JSON.stringify(altered)),{code:'VERSION'});
  assert.equal(parseProject(serializeProject(createProject('open-box'))).formatVersion,1);
});
