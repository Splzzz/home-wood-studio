import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeServer} from '../server.mjs';
import {withBrowser} from './browser-helper.mjs';
import {generateProject,cuttingModel,layoutParts} from '../geometry/engine.js';
import {contourPath} from '../studio/drawing.js';
import {exportPartSVG,exportPartDXF,exportSVG,exportDXF} from '../geometry/export.js';
import {checkSheet} from './export-checks.mjs';

function zipEntries(buffer){
  const files=new Map();
  for(let i=0;buffer.readUInt32LE(i)===0x04034b50;){
    assert.equal(buffer.readUInt16LE(i+8),0);
    const size=buffer.readUInt32LE(i+18), nameLength=buffer.readUInt16LE(i+26);
    const name=buffer.toString('utf8',i+30,i+30+nameLength);
    const start=i+30+nameLength+buffer.readUInt16LE(i+28);
    files.set(name,buffer.subarray(start,start+size));
    i=start+size;
  }
  return files;
}

await withBrowser(makeServer(),async({cdp,evaluate,click,choose,type,resize,see,until,q,frame,screenshot,errors,downloads})=>{
  const standalone=process.argv.includes('--standalone');
  if(standalone){
    const url=new URL('../Home Wood Studio.html',import.meta.url).href;
    await cdp('Page.navigate',{url});
    await see('location.href === '+JSON.stringify(url));
  }
  const action=name=>'[data-action="'+name+'"]';
  const field='[data-field="kerf"]';
  const notice=pattern=>see(`${pattern}.test(document.querySelector('#dialog-body')?.textContent ?? '')`);
  async function selectTemplate(id){
    const card='#templates [data-template="'+id+'"]';
    await see('!!'+q(card),'загрузка шаблонов');
    if(!await evaluate(q('.template-shelf')+'.open'))await click('#templates-toggle');
    await click(card);
  }
  const openExport=async format=>{
    await click('.project-actions '+action('export'));
    await choose('#export-format',format);
  };
  async function download(format,scope){
    const directory=await mkdtemp(join(downloads,'kerf-'));
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
    await openExport(format);
    if(scope)await choose('#export-scope',scope);
    if(format!=='json')await notice(/Включена · 0,15 мм.*Повторная компенсация/);
    await click(action('download'));
    return until(async()=>{
      const name=(await readdir(directory)).find(name=>name.endsWith('.'+format));
      return name&&join(directory,name);
    },'скачивание '+format);
  }
  await selectTemplate('open-box');
  await see(q(field)+'?.value === "0"');
  await openExport('svg');
  await notice(/Выключена · 0 мм/);
  await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  await type(field,'0,15');
  await see(q('#saved')+'?.textContent.includes("Сохранено локально")');
  await cdp('Page.reload');
  await see(q(field)+'?.value === "0,15"');

  const model=generateProject('open-box'), kerf=.15, layout=layoutParts(model,{kerf});
  const cut=cuttingModel(model,kerf);
  await click('[data-mode="layout"]');
  await frame();
  const preview=await evaluate(`Array.from(document.querySelectorAll('#drawing g[data-part] path'),path=>{
    const matrix=path.transform.baseVal.consolidate().matrix;
    return {d:path.getAttribute('d'),x:matrix.e,y:matrix.f,scale:matrix.a};
  })`);
  const placements=layout.sheets[0].placements;
  assert.deepEqual(preview.map(path=>path.d),placements.map(({partId})=>contourPath(cut.parts.find(p=>p.id===partId))));
  for(const [i,path] of preview.entries()){
    assert.ok(Math.abs((path.x-preview[0].x)/path.scale-(placements[i].x-placements[0].x))<0.0001);
    assert.ok(Math.abs((path.y-preview[0].y)/path.scale-(placements[i].y-placements[0].y))<0.0001);
  }

  const svg=await readFile(await download('svg','sheet-0'),'utf8');
  const dxf=await readFile(await download('dxf','sheet-0'),'utf8');
  checkSheet(cut,layout,layout.sheets[0],svg,dxf);
  assert.equal(await readFile(await download('svg','part-front'),'utf8'),exportPartSVG(model,'front',kerf));
  assert.equal(await readFile(await download('dxf','part-front'),'utf8'),exportPartDXF(model,'front',kerf));
  const archive=zipEntries(await readFile(await download('zip')));
  for(const {index} of layout.sheets){
    assert.equal(archive.get('sheets/'+(index+1)+'.svg').toString(),exportSVG(model,layout,index));
    assert.equal(archive.get('sheets/'+(index+1)+'.dxf').toString(),exportDXF(model,layout,index));
  }
  const json=await download('json');
  const backup=JSON.parse(await readFile(json,'utf8'));
  assert.equal(backup.kerf,kerf);
  assert.deepEqual(backup.model,model);

  await type(field,'-1');
  await see(q('#field-error-kerf')+'?.textContent.includes("неотрицательную")');
  await click('.project-actions '+action('export'));
  assert.deepEqual(await evaluate('Array.from(document.querySelector("#export-format").options,option=>option.value)'),['json']);
  await click('#modal '+action('close'));
  await type(field,'100');
  await openExport('dxf');
  await notice(/Деталь «/);
  assert.equal(await evaluate(q(action('download'))+'.disabled'),true);
  await click('#modal '+action('close'));

  await click('.main-nav '+action('projects'));
  await cdp('Page.setInterceptFileChooserDialog',{enabled:true});
  await click(action('import'));
  const {root}=await cdp('DOM.getDocument');
  const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#import-file'});
  await cdp('DOM.setFileInputFiles',{nodeId,files:[json]});
  await see('!'+q('#modal')+'.open','импорт резервной копии');
  await see(q(field)+'?.value === "0,15"');
  assert.notEqual(await evaluate('localStorage.getItem("hws.last")'),backup.id);
  await type(field,'0.15');
  await see(q('#saved')+'?.textContent.includes("Сохранено локально")');
  await cdp('Page.reload');
  await see(q(field)+'?.value === "0,15"');

  await click('[data-mode="model"]');
  await see('!'+q('#toast')+'.textContent','закрытие уведомления');
  for(const width of [390,320]){
    await resize(width,844,true);
    await evaluate(q(field)+'.scrollIntoView({block:"center"})');
    await frame();
    assert.ok(await evaluate(`(()=>{
      const input=${q(field)}, rect=input.getBoundingClientRect();
      return document.documentElement.scrollWidth<=${width}&&rect.left>=0&&rect.right<=${width}&&rect.top>=0&&rect.bottom<844;
    })()`));
    if(!standalone)await screenshot(fileURLToPath(new URL('../docs/screenshots/kerf-'+width+'.png',import.meta.url)));
  }
  await resize(1440,960);
  await selectTemplate('tray');
  await see(q(field)+'?.value === "0"');
  await type(field,'0,15');
  const tray=generateProject('tray'), trayCut=cuttingModel(tray,kerf), trayLayout=layoutParts(tray,{kerf});
  checkSheet(trayCut,trayLayout,trayLayout.sheets[0],
    await readFile(await download('svg','sheet-0'),'utf8'),await readFile(await download('dxf','sheet-0'),'utf8'));

  await click('.sidebar '+action('new'));
  await click(action('new-free'));
  const thickness='[data-field="panelThickness"]';
  await see(q(thickness)+'?.value === "4"');
  await type(thickness,'26');
  await see(q(thickness)+'?.getAttribute("aria-invalid") === "true"');
  await type(thickness,'6,5');
  await see(q(thickness)+'?.getAttribute("aria-invalid") === "false"');
  await see(q(field)+'?.value === "0"');
  await type(field,'0,15');
  await see(q('#saved')+'?.textContent.includes("Сохранено локально")');
  await cdp('Page.reload');
  await see(q(field)+'?.value === "0,15"');
  const emptyJson=await download('json');
  const emptyBackup=JSON.parse(await readFile(emptyJson,'utf8'));
  assert.equal(emptyBackup.kerf,kerf);
  assert.equal(emptyBackup.panelThickness,6.5);
  assert.deepEqual(emptyBackup.model.parts,[]);
  await click('.main-nav '+action('projects'));
  await click(action('import'));
  const {root:emptyRoot}=await cdp('DOM.getDocument');
  const {nodeId:emptyInput}=await cdp('DOM.querySelector',{nodeId:emptyRoot.nodeId,selector:'#import-file'});
  await cdp('DOM.setFileInputFiles',{nodeId:emptyInput,files:[emptyJson]});
  await see('!'+q('#modal')+'.open','импорт пустого проекта');
  assert.equal(await evaluate(q(field)+'.value'),'0,15');
  assert.notEqual(await evaluate('localStorage.getItem("hws.last")'),emptyBackup.id);

  await see('!'+q('#toast')+'.textContent','закрытие уведомления');
  await resize(320,844,true);
  await evaluate(q(field)+'.scrollIntoView({block:"center"})');
  if(!standalone)await screenshot(fileURLToPath(new URL('../docs/screenshots/kerf-empty-320.png',import.meta.url)));
  await resize(1440,960);
  await click(action('add-panel'));
  await see(q('#panel-thickness')+'?.value === "6.5"');
  await click('#panel-form [type="submit"]');
  await see('!'+q('#modal')+'.open','сохранение первой панели');
  assert.equal(await evaluate(q(field)+'.value'),'0,15');
  const firstPanel=JSON.parse(await readFile(await download('json'),'utf8')).model;
  assert.equal(firstPanel.parts.length,1);
  assert.equal(firstPanel.parts[0].thickness,6.5);
  const panelCut=cuttingModel(firstPanel,kerf), panelLayout=layoutParts(firstPanel,{kerf});
  checkSheet(panelCut,panelLayout,panelLayout.sheets[0],
    await readFile(await download('svg','sheet-0'),'utf8'),await readFile(await download('dxf','sheet-0'),'utf8'));
  assert.deepEqual(errors,[]);
  console.log('Ширина реза проверена в коробе, подносе и пустом проекте, включая JSON и SVG/DXF первой панели.');
});
