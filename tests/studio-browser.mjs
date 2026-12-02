// node tests/studio-browser.mjs [--screenshots | --hinged-screenshots | --organizer-screenshots | --disassembly-screenshots | --mobile-disassembly-screenshots | --disassembly-floor-screenshots] [--standalone]
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {mkdir,mkdtemp,readFile,readdir,writeFile} from 'node:fs/promises';
import {basename,dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {CATALOG_TEMPLATES} from '../studio/panels.js';
import {contourPath} from '../studio/drawing.js';
import {generateProject,layoutParts,ENGINE_VERSION,FRAMED_LID_ENGINE_VERSION,LEGACY_ENGINE_VERSION,LEGACY_HINGED_BOX_ENGINE_VERSION,STRAIGHT_SEAM_ENGINE_VERSION,LARGER_GRIP_ENGINE_VERSION} from '../geometry/engine.js';
import {createProject,serializeProject} from '../studio/projects.js';
import {LEGACY_GIFT_BAG_ENGINE_VERSION} from '../geometry/engine.js';
import {makeServer} from '../server.mjs';
import {withBrowser} from './browser-helper.mjs';
import {checkSheet} from './export-checks.mjs';

const screenshots=fileURLToPath(new URL('../docs/screenshots/',import.meta.url));
const capture=process.argv.includes('--screenshots');
const captureHinged=capture||process.argv.includes('--hinged-screenshots');
const captureDisassembly=process.argv.includes('--disassembly-screenshots');
const captureDisassemblyTravel=process.argv.includes('--disassembly-travel-screenshot');
const captureFloorDisassembly=process.argv.includes('--disassembly-floor-screenshots');
const captureLocalDisassembly=process.argv.includes('--local-disassembly-screenshots');
const captureMobileDisassembly=process.argv.includes('--mobile-disassembly-screenshots');
const widthField='[data-field="width"]';
const action=name=>'[data-action="'+name+'"]';
const mode=name=>'[data-mode="'+name+'"]';
const runFile=promisify(execFile);

async function checkAssembly(svg,model,evaluate) {
  const result=await evaluate(`(()=>{
    const doc=new DOMParser().parseFromString(${JSON.stringify(svg)},'image/svg+xml');
    const points=el=>Array.from(el.points,p=>[p.x,p.y]);
    const toModel=doc.querySelector('[data-part]').parentNode.transform.baseVal.consolidate().matrix.inverse();
    return {
      error:doc.querySelector('parsererror')?.textContent,
      title:doc.querySelector('title').textContent,
      captions:Array.from(doc.querySelectorAll('text'),t=>t.textContent),
      faces:Array.from(doc.querySelectorAll('[data-part]'),g=>[g.dataset.part,points(g)]),
      slots:Array.from(doc.querySelectorAll('[data-slot]'),points),
      locators:Array.from(doc.querySelectorAll('[data-locator]'),g=>[g.dataset.locator,points(g)]),
      guideHoles:Array.from(doc.querySelectorAll('[data-guide-hole]'),points),
      recessPath:doc.querySelector('[data-bottom-recesses]')?.getAttribute('d'),
      details:Array.from(doc.querySelectorAll('[data-detail]'),g=>({
        id:g.dataset.detail, caption:g.querySelector('text').textContent,
        rings:Array.from(g.querySelectorAll('polygon'),points)
      })),
      rows:Array.from(doc.querySelectorAll('[data-row]'),g=>Array.from(g.querySelectorAll('text'),t=>t.textContent)),
      callouts:Array.from(doc.querySelectorAll('[data-callout]'),g=>{
        const line=g.querySelector('line');
        const target=new DOMPoint(line.x2.baseVal.value,line.y2.baseVal.value).matrixTransform(toModel);
        return {id:g.dataset.callout,number:g.querySelector('text').textContent,x:target.x,y:target.y};
      })
    };
  })()`);
  assert.ok(!result.error,result.error);
  const decimal=n=>String(Number(n.toFixed(6))).replace('.',',');
  const {width,depth,height,thickness:t}=model.params;
  const lidded=model.templateId==='lidded-box';
  const hinged=model.templateId==='hinged-box';
  const pencil=model.templateId==='pencil-cup';
  const title={
    'organizer':'Схема сборки органайзера',
    'open-box':'Схема сборки открытого короба',
    'lidded-box':'Схема сборки шкатулки с крышкой',
    'hinged-box':'Схема сборки шкатулки с откидной крышкой',
    'pencil-cup':'Схема сборки карандашницы',
  }[model.templateId];
  const view=lidded?'Вид сверху со снятой крышкой':hinged?'Вид сверху с закрытой крышкой':'Вид сверху';
  assert.equal(result.title,title);
  assert.ok(result.captions.includes(title));
  assert.ok(result.captions.includes(view+' · одно изделие · '+[width,depth,height].map(decimal).join(' × ')+' мм'));
  assert.deepEqual(result.rows,model.parts.map((p,i)=>[String(i+1),p.id,p.name,[p.width,p.height,p.thickness].map(decimal).join(' × ')]));
  const planParts=model.parts.map((p,i)=>[p.id,String(i+1)]).filter(([id])=>id!=='lid');
  assert.deepEqual(result.callouts.map(c=>[c.id,c.number]),planParts);
  const expectedFaces={
    bottom:[0,0,width,depth],front:[0,0,width,t],back:[0,depth-t,width,depth],
    left:[0,t,t,depth-t],right:[width-t,t,width,depth-t]
  };
  for(const p of model.parts.filter(p=>p.id.startsWith('divider-'))){
    const [x,y]=p.frame.origin;
    expectedFaces[p.id]=[x,y,x+t,y+p.width];
  }
  if(pencil)expectedFaces['pencil-guide']=[0,t,width,depth-t];
  for(const part of model.parts.filter(p=>p.id.startsWith('leaf-'))){
    const points=result.faces.find(([id])=>id===part.id)[1];
    points.forEach(([x,y],i)=>{
      const [u,v]=part.outline[i], [ox,oy]=part.frame.origin;
      assert.ok(Math.abs(x-ox-u*part.frame.u[0])<0.00002);
      assert.ok(Math.abs(y-oy-v*part.frame.v[1])<0.00002);
    });
    assert.equal(points.length,part.outline.length);
  }
  const compare=(actual,expected)=>assert.ok(Math.abs(actual-expected)<0.00002,`${actual} ≠ ${expected}`);
  const compareRing=(actual,expected)=>{
    assert.equal(actual.length,expected.length);
    actual.forEach(([x,y],i)=>{compare(x,expected[i][0]);compare(y,expected[i][1]);});
  };
  const pointInFrame=(part,[a,b],c)=>part.frame.origin.map((o,i)=>o+a*part.frame.u[i]+b*part.frame.v[i]+c*part.frame.n[i]);
  const verticesOf=part=>part.outline.flatMap(point=>[0,part.thickness].map(c=>pointInFrame(part,point,c)));
  assert.deepEqual(result.faces.map(([id])=>id).sort(),planParts.map(([id])=>id).sort());
  for(const [id,points] of result.faces){
    if(id.startsWith('leaf-'))continue;
    const [x0,y0,x1,y1]=expectedFaces[id];
    compare(Math.min(...points.map(([x])=>x)),x0);
    compare(Math.min(...points.map(([,y])=>y)),y0);
    compare(Math.max(...points.map(([x])=>x)),x1);
    compare(Math.max(...points.map(([,y])=>y)),y1);
    // Project the highest vertices of the saved solid independently of the diagram exporter.
    const part=model.parts.find(p=>p.id===id);
    const vertices=verticesOf(part);
    const top=lidded && ['left','right'].includes(id)?height-t
      : hinged && ['front','back'].includes(id)?model.parts.find(p=>p.id==='left').height
      : Math.max(...vertices.map(p=>p[2]));
    const atTop=vertices.filter(p=>Math.abs(p[2]-top)<1e-6);
    const rim=part.frame.n[2]===1?atTop:atTop.filter(([x,y])=>(x===x0 || x===x1) && (y===y0 || y===y1));
    assert.equal(points.length,part.frame.n[2]===1?rim.length:4);
    for(const [x,y] of rim)assert.ok(points.some(([px,py])=>Math.abs(x-px)<0.00002 && Math.abs(y-py)<0.00002),id);
    const label=result.callouts.find(c=>c.id===id);
    assert.ok(label.x>=x0 && label.x<=x1 && label.y>=y0 && label.y<=y1,id);
  }
  const baseFace=result.faces.find(([id])=>id==='bottom')[1];
  const recesses=baseFace.flatMap(([x,y],i)=>{
    const [nx,ny]=baseFace[(i+1)%baseFace.length];
    const onBoundary=(x===nx && (x===0 || Math.abs(x-width)<0.00002))
      || (y===ny && (y===0 || Math.abs(y-depth)<0.00002));
    return onBoundary?[]:[[x,y,nx,ny]];
  });
  const recessSegments=Array.from((result.recessPath??'').matchAll(/M([^ ,]+),([^ ]+) L([^ ,]+),([^ ]+)/g),
    match=>match.slice(1).map(Number));
  assert.ok(recesses.length>=12,'Вырезы показаны по всем четырём краям');
  assert.equal(recessSegments.length,recesses.length);
  recessSegments.forEach((segment,i)=>segment.forEach((value,j)=>compare(value,recesses[i][j])));
  assert.ok(result.captions.some(line=>line.includes(hinged?'Установите выступы':lidded || pencil?'Вклейте нижние шипы':'Вклейте её нижние шипы')));
  const holes=model.parts.find(p=>p.id==='bottom').holes;
  assert.equal(result.slots.length,holes.length);
  result.slots.forEach((ring,i)=>{
    compareRing(ring,holes[i]);
  });
  const detailIds=lidded?['front','left','lid']:pencil?['left','pencil-guide']
    : hinged?['front',...model.parts.filter(p=>p.id.startsWith('leaf-')).map(p=>p.id)]:[];
  assert.deepEqual(result.details.map(({id})=>id),detailIds);
  for(const {id,caption,rings} of result.details){
    const index=model.parts.findIndex(p=>p.id===id),part=model.parts[index];
    assert.ok(caption.startsWith((index+1)+'. '));
    assert.equal(rings.length,part.holes.length+1);
    [part.outline,...part.holes].forEach((ring,i)=>compareRing(rings[i],ring));
  }
  assert.deepEqual(result.locators.map(([id])=>id),lidded?['left','right']:[]);
  for(const [id,points] of result.locators){
    const rim=verticesOf(model.parts.find(p=>p.id===id)).filter(p=>Math.abs(p[2]-height)<1e-6);
    assert.equal(points.length,rim.length);
    for(const [x,y] of rim)assert.ok(points.some(([px,py])=>Math.abs(x-px)<0.00002 && Math.abs(y-py)<0.00002),id);
  }
  if(lidded){
    assert.ok(result.captions.some(line=>line.includes('поднимите её вертикально')));
  }
  assert.equal(result.guideHoles.length,pencil?9:0);
  if(pencil){
    const guide=model.parts.find(p=>p.id==='pencil-guide');
    guide.holes.forEach((ring,i)=>compareRing(result.guideHoles[i],ring.map(point=>pointInFrame(guide,point,guide.thickness))));
    const steps=result.captions.filter(line=>line.startsWith('Вставьте боковые') || line.startsWith('Соедините боковины'));
    assert.ok(steps[0].startsWith('Вставьте боковые') && steps[1].startsWith('Соедините боковины'));
  }
}

async function checkCutGroups(svg,model,sheet,evaluate) {
  const groups=await evaluate(`(()=>{
    const doc=new DOMParser().parseFromString(${JSON.stringify(svg)},'image/svg+xml');
    return Array.from(doc.querySelectorAll('svg > #CUT > g'),g=>
      [g.dataset.part,Number(g.dataset.copy),Array.from(g.children,p=>p.dataset.contour)]);
  })()`);
  assert.deepEqual(groups,sheet.placements.map(({partId,copy})=>{
    const p=model.parts.find(p=>p.id===partId);
    return [p.id,copy,['outer',...p.holes.map(()=>'hole')]];
  }));
  return groups.map(([id,copy])=>[id,copy]);
}

async function checkArchive(zip,reference,files,layout,selectedSheet,evaluate,totals) {
  // Read the locally generated archive with the system ZIP reader.
  const directory=join(dirname(zip),'unpacked');
  await mkdir(directory);
  if(process.platform==='win32')await runFile('tar.exe',['-xf',zip,'-C',directory]);
  else await runFile('unzip',['-q',zip,'-d',directory]);
  const entries=await readdir(directory);
  const jsonName=entries.find(name=>name.endsWith('.hws.json'));
  assert.ok(jsonName);
  const hasDiagram=['organizer','open-box','lidded-box','pencil-cup','hinged-box'].includes(reference.model.templateId);
  const expected=[jsonName,'assembly.png','material.txt','parts.csv','sheets'];
  if(hasDiagram)expected.push('assembly.svg');
  if(totals)expected.push('costing.txt');
  assert.deepEqual(entries.sort(),expected.sort());
  if(totals){
    const report=await readFile(join(directory,'costing.txt'),'utf8');
    const lines=report.trim().split(/\r?\n/);
    for(const line of ['Тираж раскроя в ZIP — 2 шт.','Производственный тираж с резервом — 2 шт.',
      'Листов в калькуляции — 6','Цена одного листа, ₽ — 100','Работа на изделие, ₽ — 20',
      'Себестоимость партии — '+totals.cost,'Итого за заказ — '+totals.revenue])assert.ok(lines.includes(line),line);
    assert.match(report,/Материал — 600,00\s₽/);
    assert.match(report,/Работа — 40,00\s₽/);
  }
  const project=JSON.parse(await readFile(join(directory,jsonName),'utf8'));
  assert.deepEqual(project,reference);
  const csv=await readFile(join(directory,'parts.csv'),'utf8');
  const rows=csv.trim().split(/\r?\n/).slice(1);
  assert.equal(rows.length,project.model.parts.length);
  for(const [i,p] of project.model.parts.entries()){
    const dimensions=[p.width,p.height,p.thickness].map(value=>Math.round(value*1e6)/1e6);
    assert.deepEqual(rows[i].split(';').slice(0,6),[p.id,p.name,layout.quantity,...dimensions].map(x=>'"'+x+'"'));
  }
  if(hasDiagram)await checkAssembly(await readFile(join(directory,'assembly.svg'),'utf8'),project.model,evaluate);
  const material=await readFile(join(directory,'material.txt'),'utf8');
  const materialName={birch:'Берёзовая фанера',oak:'Дуб'}[project.material];
  assert.ok(material.includes(materialName+' · '+project.model.params.thickness+' мм'));
  assert.ok(material.includes(layout.sheetWidth+' × '+layout.sheetHeight+' мм'));
  assert.ok(material.includes('Листов: '+layout.sheets.length));
  const png=await readFile(join(directory,'assembly.png'));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(16)>100 && png.readUInt32BE(20)>100);
  assert.deepEqual(png,await readFile(files.png));
  const expectedFiles=layout.sheets.flatMap(s=>[s.index+1+'.svg',s.index+1+'.dxf']);
  assert.deepEqual((await readdir(join(directory,'sheets'))).sort(),expectedFiles.sort());
  let contours=0;
  const placements=[];
  for(const sheet of layout.sheets){
    const stem=join(directory,'sheets',String(sheet.index+1));
    const svg=await readFile(stem+'.svg','utf8');
    const dxf=await readFile(stem+'.dxf','utf8');
    placements.push(...await checkCutGroups(svg,project.model,sheet,evaluate));
    if(sheet.index===selectedSheet){
      assert.equal(await readFile(files.svg,'utf8'),svg);
      assert.equal(await readFile(files.dxf,'utf8'),dxf);
    }
    contours+=checkSheet(project.model,layout,sheet,svg,dxf);
  }
  assert.equal(contours,layout.quantity*project.model.parts.reduce((sum,p)=>sum+p.holes.length+1,0));
  const expectedCopies=project.model.parts.flatMap(p=>Array.from({length:layout.quantity},(_,i)=>[p.id,i+1]));
  assert.deepEqual(placements.sort(),expectedCopies.sort());
  console.log(`${project.name}: проверен ZIP, листов — ${layout.sheets.length}, размещений — ${placements.length}, контуров в каждом формате — ${contours}.`);
}

await withBrowser(makeServer(),async({cdp,evaluate,click,choose,type,resize,see,until,q,frame,screenshot,errors,downloads})=>{
  if(process.argv.includes('--standalone')){
    const url=new URL('../Home Wood Studio.html',import.meta.url).href;
    await cdp('Page.navigate',{url});
    await see('location.href === '+JSON.stringify(url));
  }
  const value=selector=>evaluate(q(selector)+'.value');
  const checkText=(selector,expected)=>see(q(selector)+'?.textContent.includes('+JSON.stringify(expected)+')',expected);
  const tabToNextField=async()=>{
    for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
  };
  const download=async(format,scope,description)=>{
    const directory=await mkdtemp(join(downloads,'file-'));
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
    await click(action('export'));
    await choose('#export-format',format);
    if(scope)await choose('#export-scope',scope);
    if(description)await checkText('#dialog-body .dialog-description',description);
    await click(action('download'));
    return until(async()=>{
      const error=await evaluate(q('#modal[open] .dialog-error')+'?.textContent');
      assert.ok(!error,error);
      const file=(await readdir(directory)).find(n=>n.endsWith('.'+format));
      return file && join(directory,file);
    },'скачивание '+format);
  };
  const pixels=async()=>{
    await frame();
    return evaluate(`(async()=>{
      const c=document.querySelector('#viewport canvas');
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
    })()`);
  };
  const saved=()=>checkText('#saved','Сохранено локально');
  const slider='#disassembly';
  const disassemble=percent=>evaluate(`(()=>{
    const input=${q(slider)};
    input.value=${percent};
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);
  const checkDisassembly=async percent=>{
    assert.equal(await value(slider),String(percent));
    assert.equal(await evaluate(q(slider)+'.getAttribute("aria-valuetext")'),percent+' %');
    assert.equal(await evaluate(q('#disassembly-value')+'.textContent'),percent+' %');
    assert.equal(await evaluate(q(action('exploded-flat'))+'.getAttribute("aria-pressed")'),String(percent>0));
  };
  const sliderPoint=ratio=>evaluate(`(()=>{
    const {x,y,width,height}=${q(slider)}.getBoundingClientRect();
    return {x:x+8+(width-16)*${ratio},y:y+height/2};
  })()`);
  const toggleDisassemblyTo=async percent=>{
    await click(action('exploded-flat'));
    await see(q(slider)+'.value === '+JSON.stringify(String(percent)));
    await checkDisassembly(percent);
  };
  const checkDisassemblyEndpoints=async label=>{
    await checkDisassembly(0);
    const assembled=await pixels();
    await toggleDisassemblyTo(100);
    assert.notDeepEqual(await pixels(),assembled,label);
    await toggleDisassemblyTo(0);
    assert.deepEqual(await pixels(),assembled,label);
  };
  const importFile=async path=>{
    await click('.main-nav '+action('projects'));
    await cdp('Page.setInterceptFileChooserDialog',{enabled:true});
    await click(action('import'));
    const {root}=await cdp('DOM.getDocument');
    const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#import-file'});
    await cdp('DOM.setFileInputFiles',{nodeId,files:[path]});
    await until(async()=>{
      if(!await evaluate(q('#modal')+'.open'))return true;
      const problem=await evaluate(q('#modal .dialog-error')+'?.textContent');
      assert.ok(!problem,basename(path)+': '+problem);
      return false;
    },'импорт '+basename(path));
    await saved();
  };
  const checkPageWidth=async width=>{
    await frame();
    const actual=await evaluate('document.documentElement.scrollWidth');
    if(actual===width)return;
    const overflow=await evaluate(`Array.from(document.querySelectorAll('body *'))
      .filter(e=>e.getBoundingClientRect().right>${width} && !e.closest('#templates'))
      .map(e=>[e.tagName,e.className,e.getBoundingClientRect().right]).slice(0,15)`);
    assert.fail('Ширина страницы '+actual+' при экране '+width+' px. '+JSON.stringify(overflow));
  };
  const reload=async()=>{
    await saved();
    const betaVisible=await evaluate('!'+q(action('exploded-flat'))+'.hidden');
    await evaluate('window.beforeStudioReload=true');
    await cdp('Page.reload');
    await see('!window.beforeStudioReload && '+q('#fields input'),'открытие сохранённого проекта');
    if(betaVisible) await evaluate(q(action('exploded-flat'))+'.hidden=false');
  };
  await see(q('#templates .template-card.active'));
  assert.equal(await evaluate(q('.template-shelf')+'.open'),false);
  await click('#templates-toggle');
  if(process.argv.includes('--organizer-screenshots')){
    const sizing='#organizer-sizing', cellWidth='[data-field="cellWidth"]', cellDepth='[data-field="cellDepth"]';
    const thickness='[data-field="thickness"]', minus='[data-step="-1"]', plus='[data-step="1"]';
    const readProject=async()=>JSON.parse(await readFile(await download('json'),'utf8'));
    const key=async(key,code,windowsVirtualKeyCode,modifiers=0)=>{
      for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode,modifiers});
    };
    const setCell=async(selector,input)=>{
      await type(selector,input,async prefix=>assert.equal(await value(selector),prefix));
      await tabToNextField();
    };
    const legacy=createProject('organizer');
    legacy.model=generateProject('organizer',{width:192,depth:106,thickness:3},LEGACY_ENGINE_VERSION);
    const path=join(downloads,'organizer-legacy.hws.json');
    await writeFile(path,serializeProject(legacy));
    await importFile(path);
    assert.deepEqual((await readProject()).model,legacy.model);
    await click('#templates [data-template="organizer"]');
    await saved();
    await type(thickness,'3');
    await tabToNextField();
    const outer=await readProject();
    assert.equal(outer.model.params.width,240);
    assert.equal(outer.model.params.depth,160);
    const outerPixels=await pixels();
    await evaluate(q(sizing)+'.focus()');
    await key('ArrowDown','ArrowDown',40);
    await see(q(cellWidth));
    assert.equal(await evaluate(q(sizing)+'===document.activeElement'),true);
    assert.deepEqual((await readProject()).model,outer.model);
    assert.deepEqual(await pixels(),outerPixels);
    await setCell(cellWidth,'60');
    await setCell(cellDepth,'100');
    await see('!'+q('#toast')+'.textContent','уведомление закрыто');
    await screenshot(join(screenshots,'organizer-cells-desktop.png'));
    const example=await readProject();
    assert.equal(example.sizingMode,'cell');
    assert.deepEqual(example.model.params,{width:192,depth:106,height:90,thickness:3,dividers:2});
    assert.notDeepEqual(await pixels(),outerPixels);
    const faces=example.model.parts.filter(p=>p.frame.n[0]===1)
      .map(p=>[p.frame.origin[0],p.frame.origin[0]+p.thickness]).sort((a,b)=>a[0]-b[0]);
    assert.deepEqual(faces,[[0,3],[63,66],[126,129],[189,192]]);
    await click(mode('drawing'));
    await see(q('#drawing [data-part="bottom"]'));
    const drawingPaths=await evaluate(`Object.fromEntries(Array.from(document.querySelectorAll('#drawing [data-part]'),
      node=>[node.dataset.part,node.querySelector('path').getAttribute('d')]))`);
    assert.deepEqual(drawingPaths,Object.fromEntries(example.model.parts.map(part=>[part.id,contourPath(part)])));
    await click('#tree [data-part="bottom"]');
    await checkText('#fields .item-title + .detail-line','192 × 106');
    await click(mode('layout'));
    const files={svg:await download('svg','sheet-0'),dxf:await download('dxf','sheet-0'),png:await download('png')};
    const archive=await download('zip');
    await checkArchive(archive,await readProject(),files,layoutParts(example.model,example.sheet),0,evaluate);
    await click(mode('model'));
    await type(thickness,'4');
    await tabToNextField();
    assert.equal((await readProject()).model.params.width,196);
    assert.equal(await value(cellDepth),'100');
    await click(minus);
    assert.equal(await evaluate(q(minus)+'===document.activeElement'),true);
    await key(' ','Space',32);
    assert.equal(await evaluate(q(minus)+'.disabled'),true);
    const single=await readProject();
    assert.deepEqual(single.model.params,{width:68,depth:108,height:90,thickness:4,dividers:0});
    assert.equal(single.model.parts.length,5);
    assert.equal(await value(cellWidth),'60');
    await choose(sizing,'outer');
    await click(plus);
    assert.equal((await readProject()).model.params.width,68);
    await key('z','KeyZ',90,2);
    await key('z','KeyZ',90,2);
    assert.equal(await value(sizing),'cell');
    await setCell(cellWidth,'60,25');
    await setCell(cellDepth,'100,5');
    const fractional=await readProject();
    assert.deepEqual(fractional.model.params,{...single.model.params,width:68.25,depth:108.5});
    await setCell(cellWidth,'2500');
    assert.equal(await evaluate(q(cellWidth)+'.getAttribute("aria-invalid")'),'true');
    assert.deepEqual((await readProject()).model,fractional.model);
    await reload();
    assert.equal(await value(sizing),'cell');
    assert.equal(await value(cellWidth),'2500');
    assert.equal(await evaluate(q(cellWidth)+'.getAttribute("aria-invalid")'),'true');
    await setCell(cellWidth,'60,25');
    await key('z','KeyZ',90,2);
    assert.equal(await value(cellWidth),'2500');
    await key('z','KeyZ',90,10);
    assert.equal(await value(cellWidth),'60.25');
    await reload();
    assert.equal(await value(sizing),'cell');
    assert.equal(await value(cellDepth),'100.5');
    await click(plus);
    await click(plus);
    assert.equal((await readProject()).model.params.width,196.75);
    await resize(390,844,true);
    await checkPageWidth(390);
    await see('!'+q('#toast')+'.textContent','уведомление закрыто');
    await screenshot(join(screenshots,'organizer-cells-narrow.png'),true);
    assert.deepEqual(errors,[]);
    return;
  }
  await frame();
  assert.ok(await evaluate(q('.brand span')+'.getBoundingClientRect().right <= '+q('.crumb')+'.getBoundingClientRect().left'));
  const catalogIds=await evaluate("Array.from(document.querySelectorAll('#templates [data-template]'), card => card.dataset.template)");
  assert.deepEqual(catalogIds,CATALOG_TEMPLATES.map(template=>template.id));
  assert.ok(!catalogIds.includes('drawer-cabinet'));
  if(process.argv.includes('--gift-bag')){
    const readProject=async()=>JSON.parse(await readFile(await download('json'),'utf8'));
    await click('.main-nav '+action('catalog'));
    await type('#catalog-search','Подарочная сумка');
    assert.equal(await evaluate("document.querySelectorAll('#modal [data-template]').length"),1);
    await click('#modal [data-template="gift-bag"]');
    await checkText('#project-name','Подарочная сумка');
    await screenshot(join(screenshots,'gift-bag-clips.png'));
    const closed=await pixels();
    await click('#tree [data-hide="front"]');
    await frame();
    assert.notDeepEqual(await pixels(),closed);
    await screenshot(join(screenshots,'gift-bag-clips-interior.png'));
    await click('#tree [data-hide="front"]');
    await click(action('camera'));
    await choose('#view-name','right');
    await choose('#view-proj','orthographic');
    await click(action('camera-apply'));
    await screenshot(join(screenshots,'gift-bag-clips-side.png'));
    await click(action('camera'));
    await choose('#view-name','iso');
    await click(action('camera-apply'));
    await evaluate(q(action('exploded-flat'))+'.hidden=false');
    await checkDisassemblyEndpoints('gift-bag');
    await evaluate(q(action('exploded-flat'))+'.hidden=true');
    assert.deepEqual((await readProject()).model,generateProject('gift-bag'));
    await type(widthField,'260');
    await tabToNextField();
    await reload();
    const project=await readProject();
    assert.deepEqual(project.model,generateProject('gift-bag',{width:260}));
    const files={png:await download('png')};
    await checkArchive(await download('zip'),project,files,layoutParts(project.model,project.sheet),null,evaluate);
    await resize(390,844,true);
    await checkPageWidth(390);
    await see('!'+q('#toast')+'.textContent','закрытие уведомления');
    await screenshot(join(screenshots,'gift-bag-clips-mobile.png'),true);
    await cdp('Emulation.clearDeviceMetricsOverride');
    const oldModel=generateProject('gift-bag',{},LEGACY_GIFT_BAG_ENGINE_VERSION);
    const oldFile=join(downloads,'gift-bag-legacy.hws.json');
    await writeFile(oldFile,serializeProject({...createProject('gift-bag'),model:oldModel}));
    await importFile(oldFile);
    assert.deepEqual((await readProject()).model,oldModel);
    await click(action('upgrade-gift-bag'));
    await reload();
    assert.deepEqual((await readProject()).model,generateProject('gift-bag'));
    assert.deepEqual(errors,[]);
    return;
  }
  if(process.argv.includes('--disassembly-modes')){
    const classic=action('exploded'),flat=action('exploded-flat');
    const output=join('.tmp','disassembly-modes');
    await mkdir(output,{recursive:true});
    const assembled=await pixels();
    assert.equal(await evaluate(q(flat)+'.hidden && '+q(flat)+'.getClientRects().length===0'),true);
    await disassemble(50);
    assert.equal(await evaluate(q(classic)+'.getAttribute("aria-pressed")'),'true');
    await click(classic);
    await see(q(slider)+'.value === "0"');
    await click(classic);
    await see(q(slider)+'.value === "100"');
    assert.equal(await evaluate(q(classic)+'.getAttribute("aria-pressed")'), 'true');
    assert.equal(await evaluate(q(flat)+'.getAttribute("aria-pressed")'), 'false');
    const spread=await pixels();
    assert.notDeepEqual(spread,assembled);
    await screenshot(join(output,'classic.png'));
    await disassemble(50);
    assert.notDeepEqual(await pixels(),spread);
    await evaluate(q(flat)+'.hidden=false');
    await click(flat);
    await see(q(slider)+'.value === "100"');
    const laidOut=await pixels();
    assert.notDeepEqual(laidOut,spread);
    assert.notDeepEqual(laidOut,assembled);
    await screenshot(join(output,'flat.png'));
    await toggleDisassemblyTo(0);
    assert.deepEqual(await pixels(),assembled);
    await evaluate(q(flat)+'.hidden=true');
    await resize(320,844,true);
    await checkPageWidth(320);
    assert.equal(await evaluate(q(flat)+'.getClientRects().length'),0);
    await click(classic);
    await see(q(slider)+'.value === "100"');
    await frame();
    await screenshot(join(output,'classic-320.png'),true);
    await click(classic);
    await see(q(slider)+'.value === "0"');
    await click(mode('drawing'));
    assert.ok(await evaluate(q(classic)+'.disabled && '+q(flat)+'.disabled'));
    await resize(1440,960,false);
    if(!await evaluate(q('.template-shelf')+'.open')) await click('#templates-toggle');
    await click('#templates [data-template="sliding-lid-box"]');
    await disassemble(85);
    await screenshot(join(screenshots,'sliding-box-inserted-rails.png'));
    await disassemble(0);
    await click(action('camera'));
    await choose('#view-name','front');
    await choose('#view-proj','orthographic');
    await click(action('camera-apply'));
    const closedBox=await pixels();
    await click(classic);
    await see(q(slider)+'.value === "100"');
    assert.notDeepEqual(await pixels(),closedBox);
    await screenshot(join(output,'sliding-box-classic-front.png'));
    await click(classic);
    await see(q(slider)+'.value === "0"');
    assert.deepEqual(await pixels(),closedBox);
    assert.deepEqual(errors,[]);
    console.log('Проверены скрытие беты, классический ползунок, тестовое включение беты и экран 320 px.');
    return;
  }
  await evaluate(q(action('exploded-flat'))+'.hidden=false');
  if(captureFloorDisassembly){
    if(!await evaluate(q('.template-shelf')+'.open')) await click('#templates-toggle');
    await click('#templates [data-template="organizer"]');
    await see('!'+q('#toast')+'.textContent');
    await checkDisassemblyEndpoints('Раскрытие органайзера на уровне основания');
    for(const percent of [0,20,40,60,80,100]){
      await disassemble(percent);
      await checkDisassembly(percent);
      await screenshot(join(screenshots,'disassembly-floor-'+percent+'.png'));
    }
    await toggleDisassemblyTo(0);
    for(const width of [390,320]){
      await resize(width,844,true);
      await checkPageWidth(width);
      await checkDisassemblyEndpoints('Раскрытие органайзера при '+width+' px');
    }
    assert.deepEqual(errors,[]);
    console.log('Раскрытие и обратная сборка проверены на настольном экране и на 390 и 320 px.');
    return;
  }
  if(captureLocalDisassembly){
    const output=join('.tmp','local-disassembly');
    await mkdir(output,{recursive:true});
    for(const {id} of CATALOG_TEMPLATES){
      if(!await evaluate(q('.template-shelf')+'.open')) await click('#templates-toggle');
      await click('#templates [data-template="'+id+'"]');
      const view=await evaluate(q('#camera-name')+'.textContent');
      await checkDisassemblyEndpoints(id);
      for(const percent of [60,100]){
        await disassemble(percent);
        await checkDisassembly(percent);
        assert.equal(await evaluate(q('#camera-name')+'.textContent'),view);
        await frame();
        await screenshot(join(output,id+'-'+percent+'.png'));
      }
      await toggleDisassemblyTo(0);
    }
    await resize(390,844,true);
    await checkPageWidth(390);
    await disassemble(100);
    await frame();
    await screenshot(join(output,'mobile-390.png'),true);
    assert.deepEqual(errors,[]);
    console.log('Локальная разборка и обратная сборка: '+CATALOG_TEMPLATES.length+' шаблонов.');
    return;
  }
  for(const t of [...CATALOG_TEMPLATES.slice(1),CATALOG_TEMPLATES[0]]){
    if(!await evaluate(q('.template-shelf')+'.open')) await click('#templates-toggle');
    await click('#templates [data-template="'+t.id+'"]');
    await checkText('#project-name',t.name);
    assert.equal(await value(widthField),String(t.defaults.width));
    assert.equal(await evaluate("document.querySelectorAll('#tree [data-part]').length"),generateProject(t.id).parts.length);
    await checkDisassemblyEndpoints(t.id);
    if(t.id==='lidded-box'){
      assert.equal(await evaluate(`getComputedStyle(${q(slider)}).appearance === 'none'
        && getComputedStyle(${q(slider)}).accentColor === getComputedStyle(${q('[data-dimension="width"]')}).accentColor`),true);
      await click('#tree [data-part="lid"]');
      await click(action('dimensions'));
      await saved();
      const original=await pixels();
      for(const endpoint of [100,0]){
        await evaluate(`(()=>{
          window.spreadSamples=[];
          const label=${q('#disassembly-value')};
          window.spreadObserver=new MutationObserver(()=>spreadSamples.push(parseInt(label.textContent,10)));
          spreadObserver.observe(label,{childList:true});
        })()`);
        await toggleDisassemblyTo(endpoint);
        const samples=await evaluate('spreadObserver.disconnect(); spreadSamples');
        assert.equal(samples.at(-1),endpoint);
        assert.ok(samples.some(percent=>percent>0 && percent<100));
        assert.ok(samples.every((percent,i)=>!i || (endpoint===100?percent>=samples[i-1]:percent<=samples[i-1])));
      }
      await evaluate(`(()=>{
        const label=${q('#disassembly-value')},slider=${q(slider)};
        const observer=new MutationObserver(()=>{
          if(slider.valueAsNumber<=0 || slider.valueAsNumber>=100)return;
          observer.disconnect();
          slider.value=37;
          slider.dispatchEvent(new Event('input',{bubbles:true}));
        });
        observer.observe(label,{childList:true});
      })()`);
      await click(action('exploded-flat'));
      await see(q(slider)+'.value === "37"');
      await evaluate('new Promise(resolve=>setTimeout(resolve,350))');
      await checkDisassembly(37);
      await disassemble(0);
      if(captureDisassembly){
        await see('!'+q('#toast')+'.textContent');
        await screenshot(join(screenshots,'disassembly-assembled.png'));
      }
      const formats=['png','svg','dxf','csv','json'];
      const getFiles=async()=>{
        const files=[];
        for(const format of formats)files.push(await readFile(await download(format)));
        return files;
      };
      const files=await getFiles();
      const getDrawing=async view=>{
        await click(mode(view));
        assert.equal(await evaluate(q('#disassembly-controls')+'.hidden'),true);
        await see(q('#drawing svg [data-part]')+' && Boolean('+q('#drawing svg > g > rect')+') === '+(view==='layout'));
        return evaluate(`(async()=>{
          const markup=new TextEncoder().encode(${q('#drawing svg')}.outerHTML);
          return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',markup)));
        })()`);
      };
      const drawing=await getDrawing('drawing');
      const layout=await getDrawing('layout');
      await click(mode('model'));
      for(let cycle=0;cycle<2;cycle++){
        await disassemble(50);
        await checkDisassembly(50);
        assert.notDeepEqual(await pixels(),original);
        await see(q('#tree [data-part="lid"][aria-pressed="true"]'));
        await disassemble(100);
        assert.notDeepEqual(await pixels(),original);
        if(captureDisassembly && cycle===0){
          await screenshot(join(screenshots,'disassembly-flat-desktop.png'));
        }
        await toggleDisassemblyTo(0);
        assert.deepEqual(await pixels(),original);
      }
      await disassemble(30);
      if(captureDisassembly){
        await see('!'+q('#toast')+'.textContent');
        await screenshot(join(screenshots,'disassembly-partial.png'));
      }
      assert.deepEqual(await getFiles(),files);
      assert.deepEqual(await getDrawing('drawing'),drawing);
      assert.deepEqual(await getDrawing('layout'),layout);
      await click(mode('model'));
      await checkDisassembly(30);
      assert.equal(await evaluate(q(action('undo'))+'.disabled && '+q(action('redo'))+'.disabled'),true);
      await toggleDisassemblyTo(0);
      await click(action('dimensions'));
    }
    if(t.id==='organizer'){
      if(captureDisassemblyTravel){
        await disassemble(45);
        await screenshot(join(screenshots,'disassembly-travel-organizer.png'));
        await disassemble(0);
      }
      const divider='#tree [data-part="divider-1"]';
      const readCanvas=`(()=>{
        const c=${q('#viewport canvas')};
        return new Uint32Array(c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer);
      })()`;
      const sampleDivider=async name=>{
        await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
        await frame();
        await evaluate('window.unselected='+readCanvas+';void 0');
        await click(divider);
        await frame();
        await evaluate(`window.${name}=${readCanvas}.map((pixel,i)=>pixel!==window.unselected[i]);void 0`);
      };
      await click(action('zoom-in'));
      const zoom=await evaluate(q('#zoom')+'.textContent');
      await sampleDivider('assembledDivider');
      await disassemble(50);
      await sampleDivider('shiftedDivider');
      await click('#tree [data-part="front"]');
      await frame();
      const target=await evaluate(`(()=>{
        const c=${q('#viewport canvas')}, b=c.getBoundingClientRect();
        for(let i=0;i<shiftedDivider.length;i++){
          if(!shiftedDivider[i] || assembledDivider[i] || !shiftedDivider[i+c.width*2] || !shiftedDivider[i+c.width*4])continue;
          const x=b.x+(i%c.width+.5)*b.width/c.width;
          const y=b.y+(Math.floor(i/c.width)+2.5)*b.height/c.height;
          if(document.elementFromPoint(x,y)===c)return {x,y};
        }
      })()`);
      assert.ok(target,'Видимая часть смещённой перегородки');
      for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,...target,button:'left',clickCount:1});
      await see(q(divider+'[aria-pressed="true"]'));
      assert.equal(await evaluate(q('#zoom')+'.textContent'),zoom);
      await toggleDisassemblyTo(0);
      await click(action('fit'));

      await evaluate(q(action('camera'))+'.focus()');
      await tabToNextField();
      assert.equal(await evaluate('document.activeElement === '+q(slider)+' && document.activeElement.matches(":focus-visible") && getComputedStyle(document.activeElement).outlineWidth === "2px"'),true);
      for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
      await checkDisassembly(1);
      const {root}=await cdp('DOM.getDocument');
      const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:slider});
      const {nodes}=await cdp('Accessibility.queryAXTree',{nodeId,accessibleName:'Разборка',role:'slider'});
      const accessible=nodes.find(node=>!node.ignored);
      assert.equal(accessible?.value?.value,1);
      assert.equal(accessible.description?.value,'Значение в процентах');

      const thumb=await sliderPoint(.01);
      await cdp('Input.dispatchMouseEvent',{type:'mousePressed',...thumb,button:'left',buttons:1,clickCount:1});
      await checkDisassembly(1);
      const move=point=>cdp('Input.dispatchMouseEvent',{type:'mouseMoved',...point,button:'left',buttons:1});
      await move({x:thumb.x,y:thumb.y-48});
      await checkDisassembly(1);
      const right={x:thumb.x+350,y:thumb.y+50};
      await move(right);
      await checkDisassembly(100);
      await move({...await sliderPoint(.9),y:right.y});
      await checkDisassembly(90);
      await move({...await sliderPoint(-.2),y:right.y});
      await checkDisassembly(0);
      const outside={...await sliderPoint(.6),y:right.y-69};
      await move(outside);
      await checkDisassembly(60);
      const duringDrag=await pixels();
      await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',...outside,button:'left',clickCount:1});
      await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:thumb.x,y:outside.y,buttons:0});
      await checkDisassembly(60);
      assert.deepEqual(await pixels(),duringDrag);
      await toggleDisassemblyTo(0);
    }
    const interior={
      'open-box':['192 × 142 × 116 мм','3,16 л'],
      'lidded-box':['172 × 112 × 77 мм','1,48 л'],
      'hinged-box':['172 × 112 × 47,2 мм','0,91 л'],
      'sliding-lid-box':['172 × 112 × 52,6 мм','1,01 л'],
      'organizer':['74,67 мм','152 мм','74,67 × 152 × 86 мм','2,93 л'],
      'tray':['292 × 192 × 61 мм','3,42 л'],
      'pencil-cup':['77 × 77 × 93 мм','0,55 л'],
      'phone-stand':['—','—'],
      'display-shelf':['—','—'],
      'gift-bag':['234 × 193,14 мм','86,12 / 37,24 мм','2,79 л'],
    }[t.id];
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#fields > section'))
      .filter(section=>['Внутри корпуса','Ячейки'].includes(section.querySelector('.section-title > span')?.textContent))
      .flatMap(section=>Array.from(section.querySelectorAll('.detail-line strong'),el=>el.textContent))`),interior ?? []);
    if(t.id==='hinged-box'){
      const count='#leaf-count';
      const toggle=action('toggle-lid');
      assert.equal(await value(count),'1');
      await choose(count,'2');
      assert.equal(await value(count),'2');
      if(captureHinged){
        await saved();
        await see(q('#toast')+'.textContent===""');
        await screenshot(join(screenshots,'hinged-box-double.png'));
      }
      const open=await pixels();
      await click(toggle);
      await checkText(toggle,'Открыть крышку');
      assert.notDeepEqual(await pixels(),open);
      await click(toggle);
      assert.deepEqual(await pixels(),open);
      for(const version of [LEGACY_HINGED_BOX_ENGINE_VERSION,STRAIGHT_SEAM_ENGINE_VERSION]){
        const previous=createProject(t.id);
        previous.model=generateProject(t.id,{},version);
        const legacyFile=join(downloads,'hinged-box-'+version+'.hws.json');
        await writeFile(legacyFile,serializeProject(previous));
        await importFile(legacyFile);
        const upgrade=action('update-hinged-lid');
        await click(upgrade);
        await see(q(upgrade)+'===null');
        await click(action('undo'));
        await see(q(upgrade));
        await click(action('redo'));
        await see(q(upgrade)+'===null');
      }
      if(captureHinged){
        await click(toggle);
        await click(action('camera'));
        await choose('#view-name','top');
        await choose('#view-proj','orthographic');
        await click(action('camera-apply'));
        await see(q('#toast')+'.textContent===""');
        await screenshot(join(screenshots,'hinged-box-ears.png'));
        await click(action('camera'));
        await choose('#view-name','iso');
        await choose('#view-proj','perspective');
        await click(action('camera-apply'));
        await click(toggle);
      }
      for (const leaves of [2,1]){
        if(leaves===1){
          await choose(count,'1');
          await see(q('#tree [data-part="leaf-2"]')+'===null');
          await click(action('undo'));
          assert.equal(await value(count),'2');
          await click(action('redo'));
          await reload();
          assert.equal(await value(count),'1');
          if(captureHinged)await screenshot(join(screenshots,'hinged-box-single.png'));
          const previous=createProject(t.id);
          previous.model=generateProject(t.id,{leaves},LARGER_GRIP_ENGINE_VERSION);
          const legacyFile=join(downloads,'hinged-box-single-1.13.0.hws.json');
          await writeFile(legacyFile,serializeProject(previous));
          await importFile(legacyFile);
          const upgrade=action('update-hinged-lid');
          await checkText(upgrade,'Обновить одностворчатую крышку');
          await click(upgrade);
          await see(q(upgrade)+'===null');
          await checkText('#fields','184 мм');
          if(captureHinged){
            await click(toggle);
            await click(action('camera'));
            await choose('#view-name','top');
            await choose('#view-proj','orthographic');
            await click(action('camera-apply'));
            await screenshot(join(screenshots,'hinged-box-single-closed.png'));
            await click(action('camera'));
            await choose('#view-name','iso');
            await choose('#view-proj','perspective');
            await click(action('camera-apply'));
            await click(toggle);
          }
        }
        await saved();
        const project=JSON.parse(await readFile(await download('json'),'utf8'));
        assert.deepEqual(project.model,generateProject(t.id,{leaves}));
        const files={png:await download('png')};
        await checkArchive(await download('zip',null,'Включена схема сборки'),project,files,layoutParts(project.model,project.sheet),null,evaluate);
      }
      await resize(390,844,true);
      await checkPageWidth(390);
      await evaluate(q(count)+'.scrollIntoView({block:"nearest"})');
      await click(toggle);
      await checkText(toggle,'Открыть крышку');
      if(captureHinged){
        await see(q('#toast')+'.textContent===""');
        await screenshot(join(screenshots,'hinged-box-narrow.png'),true);
      }
      await cdp('Emulation.clearDeviceMetricsOverride');
    }
    const added=['sliding-lid-box','phone-stand','display-shelf','gift-bag'].includes(t.id);
    if(t.id==='lidded-box' || t.id==='pencil-cup' || added){
      await saved();
      const project=JSON.parse(await readFile(await download('json'),'utf8'));
      assert.deepEqual(project.model,generateProject(t.id));
      const layout=layoutParts(project.model,project.sheet);
      const files={png:await download('png')};
      await checkArchive(await download('zip',null,added?null:'Включена схема сборки'),project,files,layout,null,evaluate);
      if(added && capture){
        await mkdir(screenshots,{recursive:true});
        await screenshot(join(screenshots,t.id+'.png'));
        if(t.id==='sliding-lid-box' || t.id==='phone-stand'){
          await toggleDisassemblyTo(100);
          await screenshot(join(screenshots,t.id+'-exploded.png'));
          await toggleDisassemblyTo(0);
        }
      }
    }
    if(t.id==='open-box'){
      await click(mode('layout'));
      await click(action('sheet-settings'));
      await type('#sheet-quantity','2');
      await click('#sheet-form [type="submit"]');
      await reload();
      const project=JSON.parse(await readFile(await download('json'),'utf8'));
      const {model,sheet}=project;
      assert.equal(model.templateId,'open-box');
      assert.equal(model.units,'mm');
      assert.deepEqual(model.params,{width:200,depth:150,height:120,thickness:4,dividers:0});
      assert.deepEqual(model.parts.map(p=>p.id),['bottom','front','back','left','right']);
      assert.deepEqual(sheet,{sheetWidth:600,sheetHeight:400,margin:5,gap:4,quantity:2});
      const layout=layoutParts(model,sheet);
      assert.equal(layout.sheets.length,2);
      const files={png:await download('png')};
      await checkArchive(await download('zip',null,'Включена схема сборки'),project,files,layout,null,evaluate);
      await click(mode('model'));
    }
  }
  await saved();
  if(capture){
    await mkdir(screenshots,{recursive:true});
    await screenshot(join(screenshots,'studio-desktop.png'));
  }
  await click('#tree [data-part="bottom"]');
  const checkWidth=expected=>checkText('#fields .item-title + .detail-line',expected+' ×');
  const widthSlider='[data-dimension="width"]';
  await evaluate(q(widthSlider)+'.focus()');
  for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
  assert.equal(await value(widthField),'241');
  assert.equal(await evaluate(q(widthSlider)+'===document.activeElement'),true);
  await checkWidth('241');
  await click(action('undo'));
  assert.equal(await value(widthSlider),'240');
  const drag=await evaluate(`(()=>{
    const slider=${q(widthSlider)};
    slider.scrollIntoView({block:'nearest'});
    const {left,top,width,height}=slider.getBoundingClientRect();
    window.draggedSlider=slider;
    return {start:left+width*.25,end:left+width*.4,y:top+height/2};
  })()`);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:drag.start,y:drag.y,button:'left',buttons:1,clickCount:1});
  const firstWidth=await value(widthField);
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:drag.end,y:drag.y-65,button:'left',buttons:1});
  const liveWidth=await value(widthField);
  assert.equal(liveWidth,await value(widthSlider));
  assert.notEqual(liveWidth,firstWidth);
  await checkWidth(liveWidth);
  assert.equal(await evaluate(q(widthSlider)+'===window.draggedSlider'),true);
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:drag.end,y:drag.y-65,button:'left',buttons:0,clickCount:1});
  await click(action('undo'));
  assert.equal(await value(widthField),'240');
  assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("[data-dimension]"),el=>[el.min,el.max])'),
    [['25','500'],['25','500'],['15','350']]);
  await type(widthField,'720,5');
  assert.equal(await value(widthField),'720,5');
  assert.equal(await value(widthSlider),'500');
  await checkWidth('720,5');
  await click(action('undo'));
  assert.equal(await value(widthField),'240');
  for(const input of ['240,05','240,5']){
    await type(widthField,input,async prefix=>{
      assert.equal(await value(widthField),prefix);
      assert.equal(await evaluate('document.activeElement.selectionStart'),prefix.length);
    });
    await checkWidth(input);
    await tabToNextField();
  }
  await type(widthField,'12');
  assert.equal(await evaluate(q(widthField)+'.getAttribute("aria-invalid")'),'true');
  await checkWidth('240,5');
  await click(action('export'));
  assert.deepEqual(await evaluate("Array.from(document.querySelector('#export-format').options,o=>o.value)"),['json']);
  await click(action('close'));
  await type(widthField,'240,05');
  await checkWidth('240,05');
  await click(action('undo'));
  assert.equal(await value(widthField),'12');
  await click(action('redo'));
  await checkWidth('240,05');
  await reload();
  assert.equal(Number((await value(widthField)).replace(',','.')),240.05);
  console.log(`Проверено шаблонов: ${CATALOG_TEMPLATES.length}. Дробный ввод, ошибки, история и автосохранение пройдены.`);

  await click('[data-tool="select"]');
  await click('#viewport canvas');
  const picked=await evaluate(q('#tree [aria-pressed="true"]')+'?.dataset.part');
  assert.ok(picked,'Выбор детали на модели');
  await click(mode('drawing'));
  await see(q('#drawing [data-part="'+picked+'"][aria-pressed="true"]'));
  await click(mode('model'));
  if(picked!=='front')await click('#tree [data-part="front"]');
  const visible=await pixels();
  await click('#tree [data-hide="front"]');
  assert.notDeepEqual(await pixels(),visible);
  await click('#tree [data-hide="front"]');
  assert.deepEqual(await pixels(),visible);
  await click(mode('drawing'));
  await see(q('#drawing [data-part="front"][aria-pressed="true"]'));
  await click('#drawing [data-part="bottom"] path');
  await see(q('#tree [data-part="bottom"][aria-pressed="true"]'));
  await checkWidth('240,05');
  await see(q('#drawing [data-dimensions="bottom"]'));
  await click(action('dimensions'));
  await see('!'+q('#drawing [data-dimensions]'));
  await click(action('dimensions'));
  await click(mode('model'));
  await click(action('camera'));
  assert.equal(await value('#view-proj'),'perspective');
  await choose('#view-name','front');
  await click(action('camera-apply'));
  await checkText('#camera-name','Проекция');
  assert.equal(await evaluate("document.querySelectorAll('[data-action=materials], [data-material]').length"),0);
  await click('#tree [data-part="bottom"]');
  await click(mode('layout'));
  await checkText('#drawing','600 × 400 мм');
  await click(action('sheet-settings'));
  await type('#sheet-sheetWidth','350');
  await type('#sheet-sheetHeight','250');
  await type('#sheet-quantity','2');
  await click('#sheet-form [type="submit"]');
  await checkText('#drawing','350 × 250 мм');
  const model=generateProject('organizer',{width:240.05});
  const sheet={sheetWidth:350,sheetHeight:250,margin:5,gap:4,quantity:2};
  const layout=layoutParts(model,sheet);
  assert.ok(layout.sheets.length>1);
  await click('#sheet-step [data-page="1"]');
  await checkText('#sheet-step','Лист 2 / '+layout.sheets.length);
  await checkText('#drawing','Лист 2 ·');
  await saved();
  const svgPath=await download('svg');
  assert.ok(basename(svgPath).includes('лист-2'));
  const svgText=await readFile(svgPath,'utf8');
  await checkCutGroups(svgText,model,layout.sheets[1],evaluate);
  const dxfPath=await download('dxf');
  assert.ok(basename(dxfPath).includes('лист-2'));
  const jsonPath=await download('json');
  const project=JSON.parse(await readFile(jsonPath,'utf8'));
  assert.deepEqual(project.model,model);
  assert.deepEqual(project.sheet,sheet);
  assert.equal(project.material,'birch');
  const png=await download('png');
  const files={svg:svgPath,dxf:dxfPath,png};
  await checkArchive(await download('zip',null,'сохраните ставки'),project,files,layout,1,evaluate);
  await click('.main-nav '+action('cost'));
  await type('input[name="sheetPrice"]','100');
  await type('input[name="labor"]','20');
  const summary=await evaluate("Object.fromEntries(Array.from(document.querySelectorAll('.cost-summary .checkline'),line=>[line.firstChild.textContent,line.lastChild.textContent]))");
  const totals={cost:summary['Себестоимость партии'],revenue:summary['Итого за заказ']};
  assert.match(totals.cost,/^640,00\s₽$/);
  assert.equal(totals.revenue,totals.cost);
  await click('#dialog-body .dialog-actions .button:not(.primary)');
  await checkText('#dialog-body [role="status"]','Ставки сохранены');
  await type('input[name="labor"]','21');
  await click(action('close'));
  await checkArchive(await download('zip',null,'costing.txt'),project,files,layout,1,evaluate,totals);
  console.log('ZIP без ставок и ZIP с сохранённым расчётом 600 ₽ + 40 ₽ = 640 ₽ проверены.');

  const legacyJsonPath=join(downloads,'legacy-material.hws.json');
  await writeFile(legacyJsonPath,JSON.stringify({...project,material:'oak'}));
  await importFile(legacyJsonPath);
  await click('.main-nav '+action('projects'));
  await see(q('#modal[open] [data-open-project]'),'библиотека после импорта');
  const ids=await evaluate("Array.from(document.querySelectorAll('#modal[open] [data-open-project]'),b=>b.dataset.openProject)");
  assert.ok(ids.includes(project.id));
  await click(action('close'));
  await checkText('#project-name',project.name);
  await click(action('rename'));
  await type('#rename-input','Копия для проверки');
  await click('#rename-form [type="submit"]');
  await checkText('#project-name','Копия для проверки');
  await saved();
  const copy=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.notEqual(copy.id,project.id);
  assert.ok(ids.includes(copy.id));
  assert.deepEqual(copy.model,project.model);
  assert.deepEqual(copy.sheet,sheet);
  assert.equal(copy.material,'oak');
  await click(action('export'));
  await choose('#export-format','zip');
  await checkText('#dialog-body .dialog-description','сохраните ставки');
  await click(action('close'));
  await type(widthField,'250');
  await click('.main-nav '+action('projects'));
  await click('[data-open-project="'+project.id+'"]');
  await see(q(widthField)+'.value === "240.05"');
  console.log('Виды, материал, листы и независимость импортированной копии проверены.');

  const fixture=(name,model)=>({...createProject(model.templateId,name),model});
  const previousBox=generateProject('sliding-lid-box',{},FRAMED_LID_ENGINE_VERSION);
  const previousPath=join(downloads,'previous-frame.hws.json');
  await writeFile(previousPath,serializeProject(fixture('Короб с внутренней опорой',previousBox)));
  await importFile(previousPath);
  await see(q('[data-part="frame-support"]'));
  await click(action('upgrade-lid-frame'));
  await see('!'+q('[data-part="frame-support"]'));
  await click(action('undo'));
  await see(q('[data-part="frame-support"]'));
  await click(action('redo'));
  await reload();
  const upgraded=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(upgraded.model,generateProject('sliding-lid-box',previousBox.params));

  const previousStand=generateProject('phone-stand',{},ENGINE_VERSION);
  const standPath=join(downloads,'previous-stand.hws.json');
  await writeFile(standPath,serializeProject(fixture('Подставка прежней версии',previousStand)));
  await importFile(standPath);
  await click(action('upgrade-phone-joints'));
  await checkText('#fields','Шипы в сквозных пазах');
  await click(action('undo'));
  await see(q(action('upgrade-phone-joints')));
  await click(action('redo'));
  await reload();
  const upgradedStand=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(upgradedStand.model,generateProject('phone-stand',previousStand.params));

  const previousShelf=generateProject('display-shelf',{},ENGINE_VERSION);
  const shelfPath=join(downloads,'previous-shelf.hws.json');
  await writeFile(shelfPath,serializeProject(fixture('Трёхполочная витрина',previousShelf)));
  await importFile(shelfPath);
  assert.equal(await value('#shelf-count'),'3');
  assert.deepEqual(await evaluate('Array.from('+q('#shelf-count')+'.options, option => option.value)'),['2','3','4','5','6']);
  const chooseShelves=count=>evaluate(`{
    const select=${q('#shelf-count')};
    select.value=${JSON.stringify(String(count))};
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }`);
  await chooseShelves(2);
  await see('!'+q('[data-part="shelf-3"]'));
  await chooseShelves(6);
  await see(q('[data-part="shelf-6"]'));
  await click(action('undo'));
  assert.equal(await value('#shelf-count'),'2');
  await click(action('redo'));
  await reload();
  const upgradedShelf=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(upgradedShelf.model,generateProject('display-shelf',{...previousShelf.params,shelves:6}));
  const spacingSlider='#shelf-spacing';
  const spacingDrag=await evaluate(`(()=>{
    const slider=${q(spacingSlider)};
    slider.scrollIntoView({block:'nearest'});
    const {left,top,width,height}=slider.getBoundingClientRect();
    return {start:left+width*.25,end:left+width*.65,y:top+height/2};
  })()`);
  const originalSpacing=await value(spacingSlider);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:spacingDrag.start,y:spacingDrag.y,button:'left',buttons:1,clickCount:1});
  const firstSpacing=await value(spacingSlider);
  await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:spacingDrag.end,y:spacingDrag.y-50,button:'left',buttons:1});
  const liveSpacing=await value(spacingSlider);
  assert.ok(Number(liveSpacing)>Number(firstSpacing));
  assert.equal(await evaluate(q(spacingSlider)+'.validity.stepMismatch'),false);
  await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:spacingDrag.end,y:spacingDrag.y-50,button:'left',clickCount:1});
  await click(action('undo'));
  assert.equal(await value(spacingSlider),originalSpacing);
  await evaluate(q(spacingSlider)+'.focus()');
  for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Home',code:'Home',windowsVirtualKeyCode:36});
  assert.equal(await value(spacingSlider),'10');
  await checkText('output[for="shelf-spacing"]','10 мм');
  await click(action('undo'));
  assert.notEqual(await value(spacingSlider),'10');
  await click(action('redo'));
  await reload();
  const spacedShelf=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(spacedShelf.model,generateProject('display-shelf',{...previousShelf.params,shelves:6,shelfSpacing:10}));
  const shelfLayout=layoutParts(spacedShelf.model,spacedShelf.sheet);
  const shelfPng=await download('png');
  await checkArchive(await download('zip'),spacedShelf,{png:shelfPng},shelfLayout,null,evaluate);
  if(capture)await screenshot(join(screenshots,'display-shelf-spacing.png'));

  const cabinetModel=generateProject('drawer-cabinet');
  const cabinetPath=join(downloads,'previous-cabinet.hws.json');
  await writeFile(cabinetPath,serializeProject(fixture('Сохранённый мини-комод',cabinetModel)));
  await importFile(cabinetPath);
  await checkText('#project-name','Сохранённый мини-комод');
  await reload();
  const cabinet=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(cabinet.model,cabinetModel);
  await checkDisassemblyEndpoints('Сохранённый мини-комод');

  const legacyName='Короб прежней версии';
  const legacyModel=generateProject('open-box',{},LEGACY_ENGINE_VERSION);
  const legacyPath=join(downloads,'legacy.hws.json');
  await writeFile(legacyPath,serializeProject(fixture(legacyName,legacyModel)));
  await importFile(legacyPath);
  await checkText('#project-name',legacyName);
  await type(widthField,'216,5');
  await reload();
  const editedLegacy=JSON.parse(await readFile(await download('json'),'utf8'));
  assert.deepEqual(editedLegacy.model,generateProject('open-box',{width:216.5},LEGACY_ENGINE_VERSION));
  assert.equal(editedLegacy.model.parts.find(p=>p.id==='bottom').outline.length,4);
  await click('.main-nav '+action('projects'));
  await click('[data-open-project="'+project.id+'"]');
  await see(q(widthField)+'.value === "240.05"');
  console.log('Импорт, редактирование и восстановление короба версии 1.0.0 проверены.');

  await resize(390,844,true);
  await checkPageWidth(390);
  await click(action('menu'));
  await click(action('cost'));
  await checkText('#dialog-title','Себестоимость партии');
  await checkText('#dialog-body .dialog-description','Берёзовая фанера');
  assert.equal(await value('input[name="quantity"]'),'2');
  assert.equal(await value('input[name="sheetPrice"]'),'100');
  assert.equal(await value('input[name="labor"]'),'20');
  const offer='#dialog-body .dialog-actions .primary';
  await checkText(offer,'Коммерческое предложение');
  await click(offer);
  await checkText('.hws-offer',project.name);
  const total=(layout.sheets.length*100+2*20).toLocaleString('ru-RU',{style:'currency',currency:'RUB'});
  assert.equal(await evaluate(q('.offer-total strong')+'.textContent'),total);
  assert.equal(await evaluate(q('#dialog-body')+'.scrollWidth <= '+q('#dialog-body')+'.clientWidth+1'),true);
  await evaluate('window.print=()=>{window.printRequested=true;}');
  await click(offer);
  await see('window.printRequested');
  await cdp('Emulation.setEmulatedMedia',{media:'print'});
  await see(q('#hws-print-sheet')+'.getBoundingClientRect().height > 0 && '+q('main')+'.getBoundingClientRect().height === 0');
  const pdf=await cdp('Page.printToPDF',{printBackground:true,paperWidth:8.27,paperHeight:11.69});
  assert.ok(Buffer.from(pdf.data,'base64').subarray(0,5).equals(Buffer.from('%PDF-')));
  await cdp('Emulation.setEmulatedMedia',{media:'screen'});
  await click(action('close'));
  await click(action('menu'));
  await click('.main-nav '+action('catalog'));
  const modalIds=await evaluate("Array.from(document.querySelectorAll('#modal [data-template]'), card => card.dataset.template)");
  assert.deepEqual(modalIds,catalogIds);
  await type('#catalog-search','Мини-комод');
  await checkText('.catalog-list','Подходящих шаблонов нет');
  await type('#catalog-search','Органайзер');
  await click('#modal [data-template="organizer"]');
  await saved();
  if(capture){
    await see('!'+q('#toast')+'.textContent','закрытие уведомления');
    await screenshot(join(screenshots,'studio-narrow.png'),true);
  }
  await click(mode('drawing'));
  await see(q('#drawing [data-part="bottom"]'));
  await type(widthField,'250,5');
  assert.equal(await value(widthField),'250,5');
  assert.equal(await value(widthSlider),'251');
  await click(action('undo'));
  assert.equal(await value(widthField),'240');
  await click(action('redo'));
  assert.equal(Number((await value(widthField)).replace(',','.')),250.5);
  await click(action('save'));
  await saved();
  await click(action('export'));
  await see(q('#export-format'));
  await click(action('close'));
  await resize(320,640,true);
  await checkPageWidth(320);
  await click(mode('model'));
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  await evaluate(q(slider)+'.scrollIntoView({block:"center"})');
  const beforeTouch=await pixels();
  await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[await sliderPoint(.15)]});
  await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[await sliderPoint(.55)]});
  const touched=Number(await value(slider));
  assert.ok(touched>40 && touched<70,touched);
  assert.notDeepEqual(await pixels(),beforeTouch);
  await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await checkDisassembly(touched);
  await click(action('exploded-flat'));
  await checkDisassembly(0);
  assert.deepEqual(await pixels(),beforeTouch);
  await click(action('menu'));
  await click('.main-nav '+action('catalog'));
  await click('#modal [data-template="display-shelf"]');
  for(const width of [320,390]){
    await resize(width,width===320?640:844,true);
    await checkPageWidth(width);
    for(const percent of [0,100]){
      await disassemble(percent);
      await checkDisassembly(percent);
      const layout=await evaluate(`(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        const panel=rect('#disassembly-controls');
        const range=document.createRange();
        range.selectNodeContents(document.querySelector('#disassembly-value'));
        return {
          lines:range.getClientRects().length,
          width:panel.width,
          gap:rect('.toolstrip').top-panel.bottom,
          axisGap:rect('#orientation').left-panel.right
        };
      })()`);
      assert.equal(layout.lines,1);
      assert.ok(layout.width<=120 && layout.gap>=6 && layout.axisGap>=6,JSON.stringify(layout));
      if(captureMobileDisassembly && percent===100){
        await see('!'+q('#toast')+'.textContent','закрытие уведомления');
        await evaluate('window.scrollTo(0,0)');
        await screenshot(join(screenshots,'disassembly-flat-mobile-'+width+'.png'));
      }
    }
  }
  assert.deepEqual(errors,[]);
  console.log('Экраны 390 и 320 px, калькуляция и печать PDF из студии проверены.');
});
