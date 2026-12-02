import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeServer} from '../server.mjs';
import {withBrowser} from './browser-helper.mjs';
import {readDxf,readSvg} from './export-checks.mjs';

const action=key=>'[data-action="'+key+'"]';
const panels=[
  ['Дно','XY',128,88,0,0,0],
  ['Передняя стенка','XZ',128,76,0,0,4],
  ['Задняя стенка','XZ',128,76,0,84,4],
  ['Левая стенка','YZ',80,76,0,4,4],
  ['Правая стенка','YZ',80,76,124,4,4],
  ['Перегородка','YZ',80,76,62,4,4],
];
await withBrowser(makeServer(),async({cdp,click,choose,type,resize,see,q,evaluate,until,downloads,errors,screenshot})=>{
  if(process.argv.includes('--standalone')) {
    const url=new URL('../Home Wood Studio.html',import.meta.url).href;
    await cdp('Page.navigate',{url});
    await see('location.href==='+JSON.stringify(url));
  }
  const has=(el,text)=>see(q(el)+'?.textContent.includes('+JSON.stringify(text)+')',text);
  const count=n=>has('#footer-count',n+' детал');
  async function reload() {
    await evaluate('window.beforeLidTestReload=true');
    await cdp('Page.reload');
    await see('!window.beforeLidTestReload && document.readyState==="complete"');
  }
  const apply=selector=>click(selector+' [type="submit"]');
  const lidButton=action('edit-lid'), toggle=action('toggle-lid');
  const mechanismsOnly=process.argv.includes('--mechanism-screenshots');
  const shot=name=>(mechanismsOnly||process.argv.includes('--screenshots')||
    (process.argv.includes('--rail-screenshots')&&name.startsWith('inserted-rail-'))||
    (process.argv.includes('--hinge-clearance-screenshots')&&name.startsWith('hinge-clearance-'))||
    (process.argv.includes('--mirrored-hinge-screenshots')&&name.startsWith('hinge-fit-'))||
    (process.argv.includes('--hinge-position-screenshots')&&name.startsWith('hinge-position-'))||
    (process.argv.includes('--body-screenshots')&&name.startsWith('body-template-')))&&screenshot('docs/screenshots/panel-lid-'+name+'.png');
  await count(7);
  await click(action('new'));
  await click(action('new-free'));
  for(const [name,plane,width,height,x,y,z] of panels) {
    await click(action('add-panel'));
    await type('#panel-name',name);
    await choose('#panel-plane',plane);
    for(const [key,value] of Object.entries({width,height,x,y,z})) {
      const input='#panel-'+key;
      if(await evaluate(q(input)+'.valueAsNumber')!==value)await type(input,value);
    }
    await apply('#panel-form');
  }
  await count(6);
  if(process.argv.includes('--rail-screenshots')) {
    await click(lidButton);
    await choose('#lid-type','sliding');
    assert.equal(await evaluate(q('#lid-mount')+'.value'),'body-frame');
    await apply('#lid-form');
    await count(10);
    await has('#tree','Левая нижняя направляющая');
    await has('#tree','Правая нижняя направляющая');
    await click(toggle);
    await has(toggle,'Закрыть');
    await shot('inserted-rail-open');
    await click(toggle);
    const disassemble=async value=>evaluate(`(()=>{
      const range=document.querySelector('#disassembly');
      range.value=${JSON.stringify(value)};
      range.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await disassemble('85');
    await shot('inserted-rail-exploded');
    await disassemble('0');
    await click(action('save'));
    await has('#saved','Сохранено локально');
    await reload();
    await count(10);
    await click('[data-mode="drawing"]');
    await see('document.querySelectorAll("#drawing g[data-part]").length===10');
    for(const format of ['svg','dxf']){
      await click(action('export'));
      await choose('#export-format',format);
      await choose('#export-scope','part-panel-4');
      await click(action('download'));
      const file=await until(async()=>(await readdir(downloads)).find(name=>name.endsWith('panel-4.'+format)),format);
      const data=await readFile(join(downloads,file),'utf8');
      assert.equal(format==='svg'?readSvg(data).length:readDxf(data).polygons.length,4);
    }
    await click('[data-mode="model"]');
    await resize(390,844,true);
    await disassemble('85');
    await see('!'+q('#toast')+'.textContent','скрытие уведомления об экспорте');
    await shot('inserted-rail-mobile');
    assert.deepEqual(errors,[]);
    console.log('Проверены вставные направляющие, открывание, разнесение, сохранение, чертёж и SVG/DXF боковины.');
    return;
  }
  await click(lidButton);
  assert.equal(await evaluate(q('#lid-mount')+'.value'),'body-pivots');
  await choose('#lid-mount','external');
  await apply('#lid-form');
  await count(7);
  await has(toggle,'Открыть');
  await click(toggle);
  await has(toggle,'Закрыть');
  if(!mechanismsOnly)await shot('hinged-open');
  await click(toggle);
  await click(lidButton);
  await choose('#lid-type','sliding');
  await choose('#lid-mount','external');
  await apply('#lid-form');
  await count(11);
  await click(toggle);
  await has(toggle,'Закрыть');
  if(!mechanismsOnly)await shot('sliding-open');
  await click(action('undo'));
  await count(7);
  await click(action('redo'));
  await count(11);
  await click(action('save'));
  await has('#saved','Сохранено локально');
  await reload();
  await count(11);
  await has(toggle,'Открыть');
  await click('[data-mode="drawing"]');
  await see('document.querySelectorAll("#drawing g[data-part]").length===11');
  for(const format of ['svg','dxf']) {
    await click(action('export'));
    await choose('#export-format',format);
    await choose('#export-scope','part-case-lid');
    await click(action('download'));
    const file=await until(async()=>(await readdir(downloads)).find(name=>name.endsWith('.'+format)),format);
    const data=await readFile(join(downloads,file),'utf8');
    const contour=[[0,0],[127,0],[127,88],[0,88]];
    if(format==='svg')assert.deepEqual(readSvg(data),[contour]);
    else assert.deepEqual(readDxf(data),{millimetres:true,polygons:[{
      points:contour.map(([x,y])=>[x,88-y]),layer:'CUT',closed:true,count:4,
    }]});
  }
  await click('[data-mode="model"]');
  await click(lidButton);
  await choose('#lid-type','hinged');
  await choose('#lid-mount','pivots');
  await type('#lid-count',3);
  await apply('#lid-form');
  await count(15);
  await has(toggle,'Открыть створки');
  await shot('pivots-closed');
  await click(toggle);
  await has(toggle,'Закрыть створки');
  await shot('pivots-open');
  await click(toggle);
  const aligned=()=>evaluate(`(()=>{ const buttons=[...document.querySelectorAll('.panel-actions button')];
    const sizes=buttons.map(button=>button.getBoundingClientRect());
    return sizes.length>=4 && sizes.every(size=>Math.abs(size.width-sizes[0].width)<1 && size.height===sizes[0].height);
  })()`);
  assert.equal(await aligned(),true);
  await click(lidButton);
  await choose('#lid-type','sliding');
  const mounts=()=>evaluate('Array.from('+q('#lid-mount')+'.options, option=>option.value)');
  assert.deepEqual(await mounts(),['body-frame','external']);
  assert.equal(await evaluate(q('#lid-count')+'.disabled'),true);
  await apply('#lid-form');
  await count(10);
  await has('#tree','Цельная рамка крышки');
  await has('#tree','Левая нижняя направляющая');
  await has('#tree','Правая нижняя направляющая');
  await click(toggle);
  await click(action('save'));
  await has('#saved','Сохранено локально');
  await reload();
  await count(10);
  await click(action('export'));
  await choose('#export-format','dxf');
  await choose('#export-scope','part-case-lid-frame');
  await click(action('download'));
  const frameFile=await until(async()=>(await readdir(downloads)).find(name=>name.endsWith('case-lid-frame.dxf')),'рамка DXF');
  const frame=readDxf(await readFile(join(downloads,frameFile),'utf8'));
  assert.equal(frame.millimetres,true);
  assert.equal(frame.polygons.length,2);
  assert.ok(frame.polygons.every(p=>p.closed && p.layer==='CUT'));
  await resize(390,844,true);
  assert.equal(await aligned(),true);
  await evaluate(q('.panel-actions')+'.scrollIntoView({block:"center"})');
  await shot('aligned-mobile');
  await click(lidButton);
  assert.equal(await evaluate(q('#lid-type')+'.value'),'sliding');
  assert.equal(await evaluate(q('#lid-mount')+'.value'),'body-frame');
  assert.deepEqual(await mounts(),['body-frame','external']);
  assert.equal(await evaluate(q('#lid-form')+'.scrollWidth<='+q('#lid-form')+'.clientWidth'),true);
  await shot('mechanism-mobile');
  await click('#lid-remove');
  await count(6);
  await resize(1440,960);
  await click(lidButton);
  assert.equal(await evaluate(q('#lid-mount')+'.value'),'body-pivots');
  await type('#lid-count',3);
  const firstOffset='[aria-label="Смещение створки 1"]';
  await type(firstOffset,-20);
  await apply('#lid-form');
  await has('.dialog-error','Створка 1');
  await type(firstOffset,5);
  await apply('#lid-form');
  await count(9);
  await shot('hinge-position-closed');
  await shot('hinge-fit-triple');
  await click(toggle);
  await shot('body-pivots');
  await click(toggle);
  await click(lidButton);
  assert.equal(await evaluate(q(firstOffset)+'.valueAsNumber'),5);
  await shot('hinge-position-form');
  await type('#lid-count',2);
  await type(firstOffset,0);
  await apply('#lid-form');
  await count(8);
  await shot('hinge-fit-double-closed');
  await click(toggle);
  await shot('hinge-fit-double-open');
  await click(toggle);
  await click(lidButton);
  await type('#lid-count',1);
  await apply('#lid-form');
  await count(7);
  await shot('hinge-fit-single-closed');
  await click(toggle);
  await shot('hinge-fit-single-open');
  await click(toggle);
  await click(lidButton);
  await type(firstOffset,30);
  await apply('#lid-form');
  await count(7);
  await shot('hinge-clearance-inward');
  await click(toggle);
  await shot('hinge-clearance-inward-open');
  await click(toggle);
  await click(lidButton);
  assert.equal(await evaluate(q(firstOffset)+'.valueAsNumber'),30);
  await type(firstOffset,0);
  await apply('#lid-form');
  await count(7);
  await shot('hinge-clearance-edge');
  await click(lidButton);
  await choose('#lid-type','sliding');
  assert.equal(await evaluate(q('#lid-mount')+'.value'),'body-frame');
  await apply('#lid-form');
  await count(10);
  assert.equal(await evaluate(q('#tree')+'.textContent.includes("ключ рамки")'),false);
  await click(toggle);
  await shot('body-template-open');
  await click(toggle);
  await evaluate(`(()=>{const range=document.querySelector('#disassembly');
    range.value='65';range.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await shot('body-template-exploded');
  await evaluate(`(()=>{const range=document.querySelector('#disassembly');
    range.value='0';range.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await click(action('save'));
  await has('#saved','Сохранено локально');
  await reload();
  await count(10);
  await click(action('export'));
  await choose('#export-format','dxf');
  await choose('#export-scope','part-panel-4');
  await click(action('download'));
  const wallFile=await until(async()=>(await readdir(downloads)).find(name=>name.endsWith('panel-4.dxf')),'стенка DXF');
  const wall=readDxf(await readFile(join(downloads,wallFile),'utf8'));
  assert.equal(wall.polygons.length,4);
  assert.ok(wall.polygons.every(p=>p.closed && p.layer==='CUT'));
  await resize(390,844,true);
  await click(lidButton);
  await shot('body-template-mobile');
  assert.deepEqual(errors,[]);
  console.log('Проверены накладные и встроенные крепления, три створки, история, сохранение, SVG/DXF и выравнивание на 390 px.');
});

