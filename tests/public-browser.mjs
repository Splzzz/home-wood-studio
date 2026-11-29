import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {makeServer} from '../server.mjs';
import {withBrowser} from './browser-helper.mjs';

const sample = {approved:true,label:'Тестовая кампания',title:'Пример карточки мастерской',
  image:'/public/tray.webp',alt:'Поднос из тестовой модели',url:'/#guide'};
let state='empty', pending, served=0;
const serve=makeServer({publicOrigin:''}).listeners('request')[0];
const server=createServer((req,res)=>{
  if(req.url==='/public/partner.json'){
    served++;
    if(state==='show')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(sample));
    if(state==='error')return res.writeHead(503).end();
    if(state==='pending'){pending=res;return;}
  }
  return serve(req,res);
});

await withBrowser(server,async({evaluate,cdp,click,type,see,until,resize,frame,screenshot,downloads,errors})=>{
  const origin='http://127.0.0.1:'+server.address().port;
  const go=async path=>{await cdp('Page.navigate',{url:origin+path});await see('location.href==='+JSON.stringify(origin+path));};
  for(const [path,status] of [['/',200],['/studio',200],['/studio/',308],['/index.html',200],['/robots.txt',200],['/sitemap.xml',404],['/missing',404],['/studio/missing.js',404]]){
    for(const method of ['GET','HEAD']){
      const response=await fetch(origin+path,{method,redirect:'manual'});
      assert.equal(response.status,status,path);
      if(method==='HEAD')assert.equal(await response.text(),'');
      else if(status===404)assert.match(await response.text(),/Страница не найдена/);
    }
  }
  const configured=makeServer({publicOrigin:'https://studio.example'});
  await new Promise(resolve=>configured.listen(0,'127.0.0.1',resolve));
  try{
    for(const [path,expected] of [['/','href="https://studio.example/"'],['/robots.txt','https://studio.example/sitemap.xml'],['/sitemap.xml','<loc>https://studio.example/</loc>']]){
      const response=await fetch('http://127.0.0.1:'+configured.address().port+path);
      assert.equal(response.status,200);assert.ok((await response.text()).includes(expected));
    }
  }finally{configured.close();}
  await cdp('Emulation.setScriptExecutionDisabled',{value:true});
  await go('/');
  await see("document.images.length===6 && [...document.images].every(i=>i.complete && i.naturalWidth)");
  assert.equal(await evaluate("document.querySelectorAll('h1').length"),1);
  assert.equal(await evaluate("performance.getEntriesByType('resource').some(r=>/\\/(studio|geometry)\\//.test(r.name))"),false);
  await cdp('Emulation.setScriptExecutionDisabled',{value:false});
  for(const width of [1440,390,320]){
    await resize(width,width===1440?960:844);await go('/');
    await see('document.readyState==="complete"');await frame();
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await screenshot('docs/screenshots/public-'+width+'.png',true);
    const links=await evaluate("[...document.querySelectorAll('a')].map(a=>a.href)");
    for(const href of links){
      for(const type of ['keyDown','keyUp'])await cdp('Input.dispatchKeyEvent',{type,key:'Tab',code:'Tab',windowsVirtualKeyCode:9});
      assert.equal(await evaluate('document.activeElement.href'),href);
      assert.ok(await evaluate("document.activeElement.matches(':focus-visible') && parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=3"));
    }
  }
  // Check all visible text colours against the nearest painted background.
  const contrast=await evaluate(`(()=>{
    const light=s=>{const c=s.match(/[\\d.]+/g).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
    const ratios=[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())).map(e=>{
      let bg=e;while(bg.parentElement&&getComputedStyle(bg).backgroundColor==='rgba(0, 0, 0, 0)')bg=bg.parentElement;
      const a=light(getComputedStyle(e).color),b=light(getComputedStyle(bg).backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });return Math.min(...ratios);
  })()`);
  assert.ok(contrast>=4.5,String(contrast));
  await resize(1440,960);
  let digest,positions;
  for(state of ['empty','show','error','pending']){
    const before=served;await go('/');await until(()=>served>before,'запрос карточки');
    if(state==='show')await see("!partner.hidden && partner.textContent.includes('Тестовая кампания') && partner.querySelector('img').naturalWidth");
    else if(state!=='pending'){
      await see("performance.getEntriesByType('resource').some(e=>e.name.endsWith('/public/partner.json'))");
      await frame();assert.equal(await evaluate('partner.hidden'),true);
    }
    if(state==='empty'){
      await click('.button');await click('.catalog-list [data-template="open-box"]');
      await type('[data-field="width"]','210');await click('[data-mode="drawing"]');await click('[data-mode="layout"]');
      await click('[data-mode="model"]');await click('[data-action="save"]');
      await see("document.querySelector('#saved').textContent.includes('Сохранено')");
    }else await click('a[href="/studio"]');
    await see("document.querySelector('[data-field=width]')?.value==='210'");
    await frame();
    if(state==='pending'){assert.ok(pending && !pending.writableEnded);pending.end();break;}
    const boxes=await evaluate("['.toolstrip','.project-actions','.modebar'].map(s=>document.querySelector(s).getBoundingClientRect().toJSON())");
    if(positions)assert.deepEqual(boxes,positions);else positions=boxes;
    const directory=await mkdtemp(join(downloads,'zip-'));
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:directory});
    await click('[data-action="export"]');await click('[data-action="download"]');
    const zip=await until(async()=>(await readdir(directory)).find(x=>x.endsWith('.zip')),'ZIP');
    const data=await readFile(join(directory,zip));
    assert.ok(data.includes(Buffer.from('parts.csv')) && data.includes(Buffer.from('assembly.svg')));
    const hash=createHash('sha256').update(data).digest('hex');
    if(digest)assert.equal(hash,digest);else digest=hash;
  }
  await go('/index.html');await see("document.querySelector('[data-field=width]')?.value==='210'");
  assert.deepEqual(errors.filter(e=>!e.includes('503')),[]);
  console.log('Публичный вход, адреса, клавиатура и три ширины проверены. Минимальный контраст '+contrast.toFixed(2)+':1. Три ZIP совпали, SHA-256 '+digest+'. Вход при незавершённом запросе карточки проверен.');
},'/');
