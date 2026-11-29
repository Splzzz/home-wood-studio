import {spawn} from 'node:child_process';
import {access,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

export async function withBrowser(server,run,startPath='/studio') {
  const candidates=[process.env.BROWSER_EXECUTABLE,'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe','/usr/bin/chromium','/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
  let executable;
  for (const file of candidates) {try {await access(file);executable=file;break;}catch{/* next */}}
  if (!executable) throw new Error('Укажите путь к Chromium в BROWSER_EXECUTABLE.');
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+startPath;
  const profile=await mkdtemp(join(tmpdir(),'hws-browser-')),downloads=join(profile,'downloads');
  await mkdir(downloads);
  const child=spawn(executable,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check','--disable-background-networking',
    '--remote-debugging-port=0','--window-size=1440,960','--user-data-dir='+profile,'about:blank'],{stdio:['ignore','ignore','pipe'],windowsHide:true});
  let stderr='',socket,id=0;
  const pending=new Map(),errors=[];
  child.stderr.on('data',v=>{stderr=(stderr+v).slice(-2000);});
  async function until(fn,label,timeout=12000) {
    const end=Date.now()+timeout;
    while(Date.now()<end){const value=await fn();if(value)return value;await wait(70);}
    throw new Error('Истекло ожидание: '+label);
  }
  function cdp(method,params={}) {
    return new Promise((resolve,reject)=>{
      const call=++id;
      const timer=setTimeout(()=>{pending.delete(call);reject(new Error('CDP timeout '+method));},15000);
      pending.set(call,{resolve,reject,timer});socket.send(JSON.stringify({id:call,method,params}));
    });
  }
  try {
    const port=await until(async()=>{
      if(child.exitCode!==null)throw new Error('Browser exited '+child.exitCode+' '+stderr);
      try{return (await readFile(join(profile,'DevToolsActivePort'),'utf8')).split(/\s/)[0];}catch{return false;}
    },'порт DevTools');
    const pages=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
    socket=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
    socket.onmessage=e=>{
      const r=JSON.parse(e.data),call=pending.get(r.id);
      if(r.method==='Runtime.exceptionThrown')errors.push(r.params.exceptionDetails.exception?.description||r.params.exceptionDetails.text);
      if(r.method==='Log.entryAdded'&&r.params.entry.level==='error')errors.push(r.params.entry.text);
      if(!call)return;clearTimeout(call.timer);pending.delete(r.id);
      if(r.error)call.reject(new Error(r.error.message));else call.resolve(r.result);
    };
    await cdp('Runtime.enable');await cdp('Log.enable');
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
    const evaluate=async expression=>{
      const r=await cdp('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);
      return r.result?.value;
    };
    const q=selector=>'document.querySelector('+JSON.stringify(selector)+')';
    const see=(expression,label=expression)=>until(()=>evaluate(expression),label);
    const click=async selector=>{
      // Use a real mouse event at a point on the button after scrolling it into view.
      const point=await until(()=>evaluate(`(()=>{
        const element=${q(selector)};
        if(!element || element.disabled)return false;
        element.scrollIntoView({block:'nearest',inline:'nearest'});
        const rect=element.getBoundingClientRect();
        const x=rect.x+rect.width/2, y=rect.y+rect.height/2;
        return rect.width && rect.height && element.contains(document.elementFromPoint(x,y)) && [x,y];
      })()`),'элемент виден и доступен для нажатия '+selector);
      for(const type of ['mousePressed','mouseReleased'])await cdp('Input.dispatchMouseEvent',{type,x:point[0],y:point[1],button:'left',clickCount:1});
    };
    const choose=async(selector,value)=>evaluate('(()=>{const e='+q(selector)+';e.value='+JSON.stringify(value)+';e.dispatchEvent(new Event("change",{bubbles:true}));})()');
    const type=async(selector,text,afterCharacter)=>{
      await click(selector);
      await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65});
      await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'a',code:'KeyA',modifiers:2,windowsVirtualKeyCode:65});
      let entered='';
      for(const character of String(text)){
        await cdp('Input.insertText',{text:character});
        entered+=character;
        if(afterCharacter)await afterCharacter(entered);
      }
    };
    const resize=async(width,height,mobile=false)=>cdp('Emulation.setDeviceMetricsOverride',{width,height,mobile,deviceScaleFactor:1});
    const frame=()=>evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const screenshot=async(path,full=false)=>{
      await frame();
      let clip;
      if(full){const {cssContentSize}=await cdp('Page.getLayoutMetrics');clip={x:0,y:0,width:cssContentSize.width,height:cssContentSize.height,scale:1};}
      const r=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:full,...(clip?{clip}:{})});
      await writeFile(path,Buffer.from(r.data,'base64'));
    };
    await resize(1440,960);await cdp('Page.navigate',{url});
    await run({cdp,evaluate,click,choose,type,resize,see,until,q,frame,screenshot,errors,downloads});
  }finally{
    try{if(socket?.readyState===1)await cdp('Browser.close');}catch{/* connection can close with the browser */}
    socket?.close();child.kill();server.closeAllConnections();server.close();
    const dir=await realpath(profile),temp=await realpath(tmpdir());
    if(dirname(dir)===temp && /^hws-browser-[A-Za-z0-9]+$/.test(basename(dir)))await rm(dir,{recursive:true,force:true,maxRetries:8,retryDelay:200});
  }
}
