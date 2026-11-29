import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeServer} from '../server.mjs';
import {layoutParts} from '../geometry/engine.js';
import {withBrowser} from './browser-helper.mjs';
import {checkSheet} from './export-checks.mjs';

const action=key=>'[data-action="'+key+'"]';
const reference=[
  ['Дно','XY',120,80,4,0,0,0,[]],
  ['Левая стенка','YZ',80,92,4,0,0,4,[1]],
  ['Правая стенка','YZ',80,92,4,116,0,4,[1]],
  ['Крышка','XY',120,80,4,0,0,96,[2,3]],
  ['Полка','XY',112,80,6,4,0,44,[2,3]],
];
await withBrowser(makeServer(),async({cdp,click,choose,type,resize,see,q,evaluate,until,downloads,errors})=>{
  if(process.argv.includes('--standalone')) {
    const url=new URL('../Home Wood Studio.html',import.meta.url).href;
    await cdp('Page.navigate',{url});
    await see('location.href==='+JSON.stringify(url));
  }
  const has=(el,text)=>see(q(el)+'?.textContent.includes('+JSON.stringify(text)+')',text);
  const submit='#panel-form [type="submit"]';
  const closed=()=>see('!'+q('#modal')+'.open');
  await has('#footer-count','7 деталей');
  await click(action('new'));
  await click(action('new-free'));
  await has('#status','Добавьте первую панель');
  await has('#saved','Сохранено локально');
  await cdp('Page.reload');
  await has('#footer-count','0 деталей');
  await click(action('export'));
  assert.deepEqual(await evaluate('Array.from('+q('#export-format')+'.options,o=>o.value)'),['json']);
  await click('#modal '+action('close'));
  for(const [name,plane,width,height,thickness,x,y,z,neighbours] of reference) {
    await click(action('add-panel'));
    await type('#panel-name',name);
    await choose('#panel-plane',plane);
    for(const [key,value] of Object.entries({width,height,thickness,x,y,z})) {
      const input='#panel-'+key;
      if (await evaluate(q(input)+'.valueAsNumber')!==value) await type(input,value);
    }
    for(const neighbour of neighbours) await click('[name="joint"][value="panel-'+neighbour+'"]');
    await click(submit);
    await closed();
  }
  await has('#fields','120 × 80 × 100');
  await click(action('edit-panel'));
  await type('#panel-width',110);
  await click(submit);
  await has('.dialog-error','соприкасаться');
  await type('#panel-width',112);
  await type('#panel-height','75.5');
  await click(submit);
  await closed();
  await has('#fields','112 × 75,5');
  await click(action('edit-panel'));
  await click('#panel-remove');
  await has('#footer-count','4 детали');
  await click(action('undo'));
  await has('#footer-count','5 деталей');
  await click(action('redo'));
  await has('#footer-count','4 детали');
  await click(action('undo'));
  await click(action('save'));
  await has('#saved','Сохранено локально');
  await cdp('Page.reload');
  await has('#footer-count','5 деталей');
  await click('[data-mode="drawing"]');
  await see('document.querySelectorAll("#drawing g[data-part]").length===5');
  await click('[data-mode="layout"]');
  await has('#sheet-step','1 / 2');
  await click('[data-page="1"]');
  await has('#sheet-step','2 / 2');
  await resize(320,760,true);
  await click(action('add-panel'));
  assert.equal(await evaluate(q('#panel-form')+'.scrollWidth<='+q('#panel-form')+'.clientWidth'),true);
  await click('#modal '+action('close'));
  await click(action('export'));
  await choose('#export-format','zip');
  await click(action('download'));
  const zip=await until(async()=>(await readdir(downloads)).find(f=>f.endsWith('.zip')),'загрузка ZIP');
  const dir=join(downloads,'checked');
  await mkdir(dir);
  const run=promisify(execFile);
  if(process.platform==='win32')await run('tar.exe',['-xf',join(downloads,zip),'-C',dir]);
  else await run('unzip',['-q',join(downloads,zip),'-d',dir]);
  const json=(await readdir(dir)).find(f=>f.endsWith('.hws.json'));
  const project=JSON.parse(await readFile(join(dir,json),'utf8'));
  assert.equal(project.formatVersion,2);
  const {model}=project;
  const layout=layoutParts(model,project.sheet);
  assert.deepEqual(model.params,{width:120,depth:80,height:100,thickness:null});
  assert.equal(model.source.joints.length,6);
  const pairs=model.source.joints.map(pair=>[...pair].sort().join('/')).sort();
  assert.deepEqual(pairs,reference.flatMap((r,i)=>r[8].map(n=>'panel-'+n+'/panel-'+(i+1))).sort());
  const csv=(await readFile(join(dir,'parts.csv'),'utf8')).trim().split(/\r?\n/).slice(1);
  assert.equal(csv.length,5);
  for(const [i,p] of model.parts.entries()) {
    const [name,,w,h,t]=reference[i];
    assert.deepEqual([p.name,p.width,p.height,p.thickness],[name,w,i===4?75.5:h,t]);
    assert.deepEqual(csv[i].split(';').slice(0,6),[p.id,p.name,1,p.width,p.height,p.thickness].map(v=>'"'+v+'"'));
  }
  const stock=await readFile(join(dir,'material.txt'),'utf8');
  for(const sheet of layout.sheets){
    const prefix=join(dir,'sheets',String(sheet.index+1));
    checkSheet(model,layout,sheet,await readFile(prefix+'.svg','utf8'),await readFile(prefix+'.dxf','utf8'));
    const gauges=new Set(sheet.placements.map(p=>model.parts.find(part=>part.id===p.partId).thickness));
    assert.equal(gauges.size,1);
    assert.ok(stock.includes('Лист '+(sheet.index+1)+' · '+[...gauges][0]+' мм'));
  }
  assert.deepEqual(errors,[]);
  console.log('Корпус 120 × 80 × 100 мм, 5 панелей и 6 стыков. Проверены отмена, повтор, сохранение, CSV и контуры SVG/DXF на двух листах толщиной 4 и 6 мм.');
});
