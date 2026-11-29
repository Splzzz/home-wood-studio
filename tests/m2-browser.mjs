import assert from 'node:assert/strict';
import {readdir,readFile,writeFile,mkdtemp,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {makeServer} from '../server.mjs';
import {withBrowser} from './browser-helper.mjs';

await withBrowser(makeServer(),async({cdp,click,type,see,evaluate,until,downloads,frame,errors})=>{
  await see('document.querySelector(\'[data-field="width"]\')');
  await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:`
    IDBFactory.prototype.open=function(){throw new DOMException('Тестовый отказ','SecurityError')};
  `});
  const action=name=>'[data-action="'+name+'"]';
  const width='[data-field="width"]';
  const studio=await evaluate('location.href');
  for(const [label,value,count,sheetWidth,sheetHeight] of [
    ['Обычный органайзер','250,5',2,'600','400'],
    ['Предельные габариты и тираж','2400',100,'2500','2500']
  ]){
    const url=studio+'?test='+count;
    await cdp('Page.navigate',{url});
    await see(`location.href===${JSON.stringify(url)} && document.querySelector('#saved')?.textContent.includes('В памяти вкладки')`);
    const opened=await evaluate("performance.now()");
    await type(width,'0');
    await see("document.querySelector('[data-field=width][aria-invalid=true]')");
    const {nodes}=await cdp('Accessibility.getPartialAXTree',{
      backendNodeId:(await cdp('DOM.describeNode',{
        nodeId:(await cdp('DOM.querySelector',{nodeId:(await cdp('DOM.getDocument')).root.nodeId,selector:width})).nodeId
      })).node.backendNodeId
    });
    assert.ok(nodes[0].description?.value);
    await type(width,value);
    if(count===100){
      await type('[data-field="depth"]','2400');
      await type('[data-field="height"]','1200');
    }
    await frame();
    const updated=await evaluate("performance.now()");
    await click('[data-mode="layout"]');
    await click(action('sheet-settings'));
    await type('#sheet-sheetWidth',sheetWidth);
    await type('#sheet-sheetHeight',sheetHeight);
    await type('#sheet-quantity',String(count));
    const beforeLayout=await evaluate('performance.now()');
    await click('#sheet-form [type="submit"]');
    await see("document.querySelector('#sheet-step').textContent.includes('/')");
    await frame();
    const laidOut=await evaluate('performance.now()');
    const directory=await mkdtemp(join(downloads,'zip-'));
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
    await click(action('export'));
    const beforeZip=await evaluate('performance.now()');
    await click(action('download'));
    const file=await until(async()=>(await readdir(directory)).find(n=>n.endsWith('.zip')),'скачивание ZIP');
    const exported=await evaluate('performance.now()');
    const data=await readFile(join(directory,file));
    assert.ok(data.includes(Buffer.from('parts.csv')));
    assert.ok(data.includes(Buffer.from('sheets/')));
    console.log(JSON.stringify({label,opened:Math.round(opened),inputSequence:Math.round(updated-opened),
      layout:Math.round(laidOut-beforeLayout),zip:Math.round(exported-beforeZip),bytes:data.length}));
  }
  await click(action('export'));
  await evaluate(`const format=document.querySelector('#export-format'); format.value='json'; format.dispatchEvent(new Event('change',{bubbles:true}));`);
  await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await click(action('download'));
  const json=await until(async()=>(await readdir(downloads)).find(n=>n.endsWith('.json')),'резервный JSON');
  const source=JSON.parse(await readFile(join(downloads,json),'utf8'));
  assert.deepEqual(['width','depth','height'].map(key=>source.model.params[key]),[2400,2400,1200]);
  assert.equal(source.sheet.quantity,100);
  const relocated=join(await mkdtemp(join(downloads,'moved-')),'Студия.html');
  await copyFile(new URL('../Home Wood Studio.html',import.meta.url),relocated);
  await cdp('Page.navigate',{url:pathToFileURL(relocated).href});
  await see(`location.protocol==='file:' && document.querySelector('[data-field=width]')?.value==='240'`);
  await click('.main-nav '+action('projects'));
  await cdp('Page.setInterceptFileChooserDialog',{enabled:true});
  await click(action('import'));
  const {root}=await cdp('DOM.getDocument');
  const {nodeId}=await cdp('DOM.querySelector',{nodeId:root.nodeId,selector:'#import-file'});
  await cdp('DOM.setFileInputFiles',{nodeId,files:[join(downloads,json)]});
  await see("document.querySelector('[data-field=width]')?.value==='2400'");
  await click('.main-nav '+action('projects'));
  const {nodeId:input}=await cdp('DOM.querySelector',{nodeId:(await cdp('DOM.getDocument')).root.nodeId,selector:'#import-file'});
  for(const [name,content] of [['broken.json','{'],['future.json',JSON.stringify({...source,formatVersion:999})]]){
    const filePath=join(downloads,name);
    await writeFile(filePath,content);
    await cdp('DOM.setFileInputFiles',{nodeId:input,files:[filePath]});
    await see("document.querySelector('.dialog-error[role=alert]')?.textContent");
    assert.equal(await evaluate("document.querySelector('[data-field=width]').value"),'2400');
    await evaluate("document.querySelector('.dialog-error').remove()");
  }
  console.log('Резервный JSON открыт в перемещённом HTML. Повреждённый и неподдерживаемый JSON отклонены, открытый проект сохранился.');
  assert.deepEqual(errors,[]);
});
