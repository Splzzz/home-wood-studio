import assert from 'node:assert/strict';
import test from 'node:test';
import {BOTTOM_JOINT_ENGINE_VERSION, ENGINE_VERSION, LEGACY_ENGINE_VERSION, generateProject, TEMPLATES} from '../geometry/engine.js';
import {createProject, duplicateProject, importProjectFile, MAX_PROJECT_BYTES, openProjectStore,
  parseProject, projectFilename, serializeProject} from '../studio/projects.js';

test('режим ячеек и черновик хранятся отдельно от снимка органайзера',()=>{
  const project=createProject('organizer',undefined,{width:192,depth:106,thickness:3});
  const legacy=parseProject(serializeProject(project));
  assert.equal(legacy.sizingMode,undefined);
  project.sizingMode='cell';
  project.draft={cellWidth:'2500',cellDepth:'100,'};
  const restored=parseProject(serializeProject(project));
  assert.equal(restored.sizingMode,'cell');
  assert.deepEqual(restored.draft,project.draft);
  assert.deepEqual(restored.model,legacy.model);
  assert.throws(()=>serializeProject({...project,sizingMode:'outer'}),/Черновик/);
  assert.throws(()=>serializeProject({...createProject('open-box'),sizingMode:'cell'}),/Режим/);
});

test('все шаблоны восстанавливают точный снимок и собственную копию документа', () => {
  for (const template of TEMPLATES) {
    const source = createProject(template.id, 'Образец ' + template.name);
    source.material = 'walnut';
    source.draft = {height:'42,',depth:''};
    const copy = parseProject('\uFEFF' + serializeProject(source));
    assert.notEqual(copy.id,source.id);
    assert.equal(copy.revision,0);
    assert.deepEqual(copy.model,source.model);
    assert.deepEqual(copy.sheet,source.sheet);
    assert.deepEqual(copy.draft,source.draft);
    assert.equal(copy.material,'walnut');
    const duplicate = duplicateProject(source);
    assert.match(duplicate.name,/копия$/);
    duplicate.model.parts[0].name = 'Новое имя';
    assert.notEqual(duplicate.model.parts[0].name,source.model.parts[0].name);
    assert.notEqual(createProject(template.id).id,source.id);
  }
});

test('поддерживаются документы без параметров листа и ещё не подходящий для раскладки лист', () => {
  const project = createProject();
  delete project.sheet;
  assert.equal(parseProject(serializeProject(project)).sheet,undefined);
  project.sheet = {sheetWidth:1,sheetHeight:1,margin:2000,gap:0,quantity:100};
  assert.deepEqual(parseProject(serializeProject(project)).sheet,project.sheet);
  for (const [field,value] of [['sheetWidth',0],['sheetHeight',20001],['margin',-1],['gap',2001],['quantity',1.5]]) {
    const invalid = {...project,sheet:{...project.sheet,[field]:value}};
    assert.throws(() => serializeProject(invalid),{code:'FORMAT'});
  }
});

test('мини-комод предельных размеров сохраняет все три ящика', () => {
  const project=createProject('drawer-cabinet',undefined,{width:2400,depth:2400,height:1200,thickness:1});
  assert.deepEqual(parseProject(serializeProject(project)).model,project.model);
});

test('новая витрина сохраняет четвёртую полку, а прежняя сохраняет свои размеры и три полки', () => {
  const project=createProject('display-shelf');
  const current=parseProject(serializeProject(project)).model;
  assert.deepEqual(current.params, {width:400,depth:100,height:300,thickness:project.model.params.thickness,dividers:0,shelves:4,shelfSpacing:0});
  assert.ok(current.parts.some(part=>part.id==='shelf-4'));
  assert.ok(current.parts.some(part=>part.id==='lip-4'));
  assert.deepEqual(current.parts.slice(0,2).map(part=>part.holes.length),[8,8]);

  const oldModel=generateProject('display-shelf',{height:Math.ceil(100*Math.tan(Math.PI/6)+12*current.params.thickness+25)},ENGINE_VERSION);
  assert.deepEqual(parseProject(serializeProject({...project,model:oldModel})).model,oldModel);
  assert.deepEqual(oldModel.parts.slice(0,2).map(part=>part.holes.length),[6,6]);
  const fourShelfModel=generateProject('display-shelf',{},'1.6.0');
  assert.deepEqual(parseProject(serializeProject({...project,model:fourShelfModel})).model,fourShelfModel);
  assert.deepEqual(fourShelfModel.parts,current.parts);
  for (let shelves=2;shelves<=6;shelves++) {
    const source=createProject('display-shelf',undefined,{shelves});
    const copy=parseProject(serializeProject(source));
    assert.equal(copy.model.params.shelves,shelves);
    assert.equal(copy.model.parts.length,2+2*shelves);
    assert.deepEqual(copy.model.parts.slice(0,2).map(part=>part.holes.length),[2*shelves,2*shelves]);
  }
  for (const shelves of [1,7,2.5,'4']) {
    assert.throws(()=>generateProject('display-shelf',{shelves}),RangeError);
  }
});

test('шаг полок воспроизводится при сохранении и меняет положение пазов', () => {
  const project=createProject('display-shelf',undefined,{shelves:6,shelfSpacing:35});
  const model=parseProject(serializeProject(project)).model;
  assert.equal(model.params.shelfSpacing,35);
  assert.equal(model.parts.find(part=>part.id==='shelf-6').frame.origin[2]
    -model.parts.find(part=>part.id==='shelf-1').frame.origin[2],175);
  const previous=generateProject('display-shelf',{shelves:6},'1.7.0');
  assert.deepEqual(parseProject(serializeProject({...project,model:previous})).model,previous);
  assert.notDeepEqual(model.parts[0].holes,previous.parts[0].holes);
  assert.deepEqual(generateProject('display-shelf',{shelves:6}).parts,previous.parts);
  for (const shelfSpacing of [1,1000]) {
    assert.throws(()=>generateProject('display-shelf',{shelfSpacing}),RangeError);
  }
});

test('снимки прежней версии и детали предельных размеров записываются и читаются', () => {
  for (const template of TEMPLATES.filter(item=>['organizer','open-box','lidded-box','tray','pencil-cup'].includes(item.id))) {
    const oldProject=createProject(template.id);
    for (const version of [LEGACY_ENGINE_VERSION,BOTTOM_JOINT_ENGINE_VERSION]) {
      oldProject.model=generateProject(template.id,oldProject.model.params,version);
      const loaded=parseProject(serializeProject(oldProject));
      assert.deepEqual(loaded.model,oldProject.model);
      if (version===LEGACY_ENGINE_VERSION) assert.equal(loaded.model.parts[0].outline.length,4);
      if (template.id==='lidded-box') assert.ok(loaded.model.parts.some(part=>part.id==='lid-insert'));
    }
    const current=createProject(template.id,undefined,{width:2400,depth:2400,height:1200,thickness:1});
    assert.equal(current.model.engineVersion,ENGINE_VERSION);
    assert.deepEqual(parseProject(serializeProject(current)).model,current.model);
    oldProject.model=generateProject(template.id,oldProject.model.params,LEGACY_ENGINE_VERSION);
    oldProject.model.engineVersion=ENGINE_VERSION;
    assert.throws(()=>serializeProject(oldProject),{code:'FORMAT'});
  }
});

test('неизвестные версии файла и ядра не приводят к пересчёту', () => {
  for (const change of [
    project => { project.formatVersion = 2; },
    project => { project.model.engineVersion = '2.0.0'; },
    project => { project.model.projectVersion = 2; },
  ]) {
    const project = createProject();
    change(project);
    assert.throws(() => parseProject(JSON.stringify(project)),{code:'VERSION'});
  }
});

test('проверяются структура, согласованность снимка и лимиты файла', async () => {
  const source = createProject();
  for (const change of [
    project => { project.model.params.width += 1; },
    project => { project.model.parts[0].frame.origin[1] += 1; },
    project => { project.model.parts.pop(); },
    project => { project.model.parts[0].outline[0][0] = 999; },
    project => { project.model.parts[0].outline = Array(257).fill([0,0]); },
    project => { project.draft = {width:'2'.repeat(49)}; },
    project => { project.material = 'неизвестный'; },
    project => { project.name = '\u202eЧертёж'; },
    project => { project.model.unexpected = true; },
  ]) {
    const changed = structuredClone(source);
    change(changed);
    assert.throws(() => parseProject(JSON.stringify(changed)),{code:'FORMAT'});
  }
  assert.throws(() => parseProject('{'),{code:'FORMAT'});
  assert.throws(() => parseProject('я'.repeat(MAX_PROJECT_BYTES / 2 + 1)),{code:'SIZE'});
  let read = false;
  await assert.rejects(importProjectFile({size:MAX_PROJECT_BYTES + 1,text() { read = true; }}),{code:'SIZE'});
  assert.equal(read,false);
  await assert.rejects(importProjectFile({size:32,text() { throw new Error(); }}),{code:'READ'});
  const imported = await importProjectFile(new Blob([serializeProject(source)]));
  assert.deepEqual(imported.model,source.model);
});

test('имя файла безопасно для сохранения на распространённых файловых системах', () => {
  assert.equal(projectFilename('..\\../Набор: А* / 1'),'Набор А 1.hws.json');
  assert.equal(projectFilename('CON'),'Проект CON.hws.json');
  assert.equal(projectFilename('..'),'Проект.hws.json');
});

test('резервный режим сообщает о временном хранении, сохраняет черновик и обнаруживает конфликт', async () => {
  const store = await openProjectStore(null);
  assert.equal(store.mode,'memory');
  assert.match(store.warning,/Скачайте JSON/);
  const first = await store.save(createProject());
  const original = await store.get(first.id);
  assert.equal(first.revision,1);
  const second = await store.save({...first,name:'Серия 12',draft:{width:''}});
  assert.deepEqual((await store.get(first.id)).draft,{width:''});
  await assert.rejects(store.save({...original,name:'Старое окно'}),{code:'CONFLICT'});
  await assert.rejects(store.remove(first.id,original.revision),{code:'CONFLICT'});
  const copy = await store.save(duplicateProject(original));
  assert.notEqual(copy.id,second.id);
  const finished = await store.save({...second,draft:null,model:generateProject('organizer',{width:380})});
  assert.equal((await store.get(first.id)).model.params.width,380);
  const list = await store.list();
  assert.ok(list[0].updatedAt >= list[1].updatedAt);
  list[0].name = 'Временное изменение результата';
  assert.notEqual((await store.get(list[0].id)).name,list[0].name);
  assert.equal(finished.draft,null);
  await store.remove(finished.id,finished.revision);
  assert.equal(await store.get(first.id),null);
  await assert.rejects(store.save(finished),{code:'CONFLICT'});
});
