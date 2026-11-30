// node tests/viewport-browser.mjs [model.png] [drawing.png] [layout.png]
// Set BROWSER_EXECUTABLE to a local Chromium, Chrome or Edge executable when needed.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFile,writeFile,mkdtemp,access,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,basename,dirname} from 'node:path';
import {createServer} from 'node:http';
import {setTimeout as wait} from 'node:timers/promises';

const appRoot=new URL('../',import.meta.url);
const allowed=new Set(['/geometry/engine.js','/geometry/panels.js','/studio/viewport.js','/studio/panel-drag.js','/studio/viewport-raster.js','/studio/viewport-mesh.js','/studio/drawing.js']);
const fixture=`<!DOCTYPE html><html lang="ru"><meta charset="utf-8"><title>Проверка 3D</title>
<style>*{box-sizing:border-box}body{padding:0;margin:0;background:#f4f3ef}#viewer{width:800px;height:560px}</style>
<div id="viewer"></div><script type="module">
import {createViewport,renderThumbnail} from '/studio/viewport.js';
import {generateProject,layoutParts} from '/geometry/engine.js';
import {createDrawing} from '/studio/drawing.js';
const host=document.querySelector('#viewer');
window.changes={selected:undefined,zoom:100,view:'iso'};
window.viewer=createViewport(host,{onSelect:id=>changes.selected=id,onZoom:v=>changes.zoom=v,onCameraChange:v=>changes.view=v});
window.model=generateProject('organizer');viewer.setModel(model);
window.thumbnail=()=>{const c=document.createElement('canvas');renderThumbnail(c,model);return [c.width,c.height,c.toDataURL().length];};
window.startDrawing=()=>{
  window.drawing=createDrawing(host,{onSelect:id=>changes.selected=id,onZoom:v=>changes.zoom=v});
  window.layout=layoutParts(model,{sheetWidth:350,sheetHeight:250,quantity:2});
  drawing.setModel(model);drawing.setLayout(layout);drawing.setDimensions(true);
};
window.ready=true;</script></html>`;
const server=createServer(async(req,res)=>{
  if (req.url==='/') {res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(fixture);return;}
  if (!allowed.has(req.url)) {res.writeHead(404);res.end();return;}
  try {
    const body=await readFile(new URL(req.url.slice(1),appRoot));
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'});res.end(body);
  } catch {res.writeHead(500);res.end();}
});
const candidates=[process.env.BROWSER_EXECUTABLE,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
let browser;
for (const candidate of candidates) {
  try {await access(candidate);browser=candidate;break;} catch { /* try next known installation */ }
}
if (!browser) throw new Error('Укажите установленный Chromium в BROWSER_EXECUTABLE.');
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/';
const profile=await mkdtemp(join(tmpdir(),'homewood-viewport-'));
const child=spawn(browser,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--remote-debugging-port=0','--window-size=800,560','--user-data-dir='+profile,url],
  {stdio:['ignore','ignore','pipe'],windowsHide:true});
let stderr='';child.stderr.on('data',chunk=>{stderr=(stderr+chunk).slice(-1000);});
let socket, msgID=0;const calls=new Map();
function send(method,params={}) {
  return new Promise((resolve,reject)=>{
    const id=++msgID;
    const timeout=setTimeout(()=>{calls.delete(id);reject(new Error('CDP timeout: '+method));},12000);
    calls.set(id,{resolve,reject,timeout});
    socket.send(JSON.stringify({id,method,params}));
  });
}
try {
  let port;
  for (let tries=0; tries<80; tries++) {
    if (child.exitCode!==null) throw new Error('Browser exited '+child.exitCode+' '+stderr);
    try {port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\r?\n/)[0];break;}
    catch {await wait(200);}
  }
  if (!port) throw new Error('Не удалось подключиться к браузеру. '+stderr);
  const pages=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const page=pages.find(p=>p.type==='page'&&p.url===url) || pages.find(p=>p.type==='page');
  socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
  socket.onmessage=e=>{
    const result=JSON.parse(e.data),call=calls.get(result.id);
    if (!call) return;
    clearTimeout(call.timeout);calls.delete(result.id);
    if (result.error) call.reject(new Error(result.error.message));else call.resolve(result.result);
  };
  const evaluate=async expression=>{
    const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  };
  await send('Emulation.setDeviceMetricsOverride',{width:800,height:560,deviceScaleFactor:1,mobile:false});
  for (let tries=0;tries<50 && !await evaluate('window.ready === true');tries++) await wait(100);
  assert.equal(await evaluate('window.ready'),true);
  const frame=()=>evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  const sample=()=>evaluate("(()=>{const c=document.querySelector('canvas');return Array.from(c.getContext('2d').getImageData(Math.floor(c.width*.5),Math.floor(c.height*320/560),1,1).data)})()");
  await frame();
  const rgba=await sample();assert.ok(rgba[0]>140 && rgba[0]>rgba[2] && rgba[3]===255);
  await evaluate('viewer.setMode("pan"); changes.selected="sentinel"');
  const middle=(type,x,y)=>send('Input.dispatchMouseEvent',{type,x,y,
    button:type==='mouseMoved'?'none':'middle',buttons:type==='mouseReleased'?0:4,clickCount:type==='mouseMoved'?0:1});
  await middle('mousePressed',400,320);await middle('mouseReleased',400,320);
  assert.equal(await evaluate('changes.selected'),'sentinel');
  await middle('mousePressed',400,320);await middle('mouseMoved',460,345);await middle('mouseReleased',460,345);
  assert.equal(await evaluate('changes.view'),'custom');
  assert.equal(await evaluate('changes.selected'),'sentinel');
  await evaluate('viewer.setView("iso");viewer.setMode("orbit")');await frame();
  async function screenshot(path) {
    if (!path) return;
    const snap=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
    await writeFile(path,Buffer.from(snap.data,'base64'));
  }
  await screenshot(process.argv[2]);
  await evaluate("viewer.setRenderStyle('wireframe')");await frame();
  assert.ok((await sample())[3]<rgba[3]);await evaluate("viewer.setRenderStyle('solid')");await frame();
  for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x:400,y:320,button:'left',clickCount:1});
  assert.equal(typeof await evaluate('changes.selected'),'string');
  await send('Input.dispatchMouseEvent',{type:'mouseWheel',x:420,y:300,deltaX:0,deltaY:-120});
  await wait(100);assert.ok(await evaluate('changes.zoom')>100);
  await evaluate("viewer.fit();viewer.setView('top');viewer.setDimensions(true);viewer.setExploded(true);viewer.setProjection('perspective');viewer.setRenderStyle('transparent')");
  await frame();await wait(300);await frame();assert.equal(await evaluate('changes.view'),'top');
  assert.ok(await evaluate("(async()=>{const b=await viewer.exportImage();return b.type==='image/png'&&b.size>1000})()"));
  const thumb=await evaluate('thumbnail()');
  assert.deepEqual(thumb.slice(0,2),[135,75]);assert.ok(thumb[2]>1000);
  await evaluate("viewer.setDimensions(false);viewer.setHidden(model.parts.map(p=>p.id))");await frame();
  assert.equal((await sample())[3],0);
  await evaluate('viewer.destroy()');assert.equal(await evaluate("document.querySelectorAll('canvas').length"),0);
  await evaluate('startDrawing()');await frame();
  assert.equal(await evaluate("document.querySelectorAll('[data-part]').length"),7);
  const point=await evaluate("(()=>{const r=document.querySelector('[data-part=front] path').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()");
  for (const type of ['mousePressed','mouseReleased']) await send('Input.dispatchMouseEvent',{type,x:point[0],y:point[1],button:'left',clickCount:1});
  assert.equal(await evaluate('changes.selected'),'front');
  assert.equal(await evaluate("document.querySelector('[data-part=front]').getAttribute('aria-pressed')"),'true');
  await screenshot(process.argv[3]);
  await evaluate("drawing.setMode('layout');drawing.setSheet(1)");await frame();
  assert.equal(await evaluate("document.querySelectorAll('[data-part]').length"),await evaluate('layout.sheets[1].placements.length'));
  assert.ok(await evaluate("document.querySelector('svg').textContent.includes('Лист 2')"));
  await screenshot(process.argv[4]);
  await evaluate("drawing.setTool('pan')");
  const transform=()=>evaluate("document.querySelector('svg > g').getAttribute('transform')");
  const beforePan=await transform();
  await send('Input.dispatchMouseEvent',{type:'mousePressed',x:400,y:300,button:'left',clickCount:1});
  await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:440,y:310,buttons:1});
  await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:440,y:310,button:'left',clickCount:1});
  assert.notEqual(await transform(),beforePan);
  await evaluate('drawing.zoomBy(1.2)');assert.equal(await evaluate('changes.zoom'),120);
  await evaluate('drawing.fit()');assert.equal(await evaluate('changes.zoom'),100);
  await evaluate('drawing.setLayout(null)');await frame();
  assert.ok(await evaluate("document.querySelector('svg').textContent.includes('Раскладка недоступна')"));
  await evaluate('drawing.destroy()');assert.equal(await evaluate("document.querySelectorAll('svg').length"),0);
  console.log('Browser smoke passed: 3D pixels, picking, wheel, camera, dimensions, explosion, transparency, PNG, thumbnail and hiding; 2D selection, dimensions, sheet navigation, pan, zoom, fit, missing layout and cleanup.');
} finally {
  try {if (socket?.readyState===1) await send('Browser.close');} catch { /* browser can close before its response */ }
  socket?.close();child.kill();server.closeAllConnections();server.close();
  const safeProfile=await realpath(profile),tempRoot=await realpath(tmpdir());
  if (dirname(safeProfile)===tempRoot && /^homewood-viewport-[A-Za-z0-9]+$/.test(basename(safeProfile))) {
    await rm(safeProfile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
}
