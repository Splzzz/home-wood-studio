import {kit,files,pdf} from '../../studio/rose.js';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {makeServer} from '../../server.mjs';
import {withBrowser} from '../../tests/browser-helper.mjs';
for(let n=0;n<=30;n++)assert.equal(files(await kit,n).length,13);
for(let i of [0,1])assert.deepEqual(Buffer.from(await (await pdf(i)).arrayBuffer()),readFileSync('output/pdf/Роза ветров'+(i?'':' — сборка')+'.pdf'));
await withBrowser(makeServer(),async({cdp,see,evaluate,resize,screenshot,errors})=>{
 for(let local of [false,true]){
 if(local)await cdp('Page.navigate',{url:new URL('../../Home Wood Studio.html#catalog',import.meta.url).href});
 await see('!!document.querySelector(".catalog-list [data-action=rose]")');
 await evaluate('document.querySelector(".catalog-list [data-action=rose]").click()');
 await see('document.querySelector("#roseKit iframe")?.contentWindow?.nameplate?.textContent.includes("75")');
 await evaluate('window.w=document.querySelector("#roseKit iframe").contentWindow;w.kerf.value="";w.kerf.oninput()');
 const rangeProgress = id => evaluate(`w.document.getElementById("${id}").style.getPropertyValue("--range-progress")`);
 const key = async (name, code) => {
  for (const type of ['keyDown','keyUp']) await cdp('Input.dispatchKeyEvent',{type,key:name,code:name,windowsVirtualKeyCode:code});
 };
 assert(await evaluate('w.pull.disabled'));
 assert.equal(await rangeProgress('step'),'100%');
 await evaluate('w.step.focus()');
 await key('ArrowLeft',37);
 await see('w.step.value==="23" && !w.pull.disabled && w.nameplate.textContent.startsWith("23")');
 assert(Number.parseFloat(await rangeProgress('step')) < 100);
 await evaluate('w.pull.focus()');
 await key('End',35);
 assert.equal(await rangeProgress('pull'),'100%');
 await evaluate('w.size.focus()');
 await key('Home',36);
 assert.equal(await rangeProgress('size'),'0%');
 await resize(local?390:1440,960);
 await screenshot('.tmp/roza/sliders-'+(local?'file':'server')+'.png');
 if(local){
   await cdp('Emulation.setEmulatedMedia',{features:[{name:'forced-colors',value:'active'}]});
   assert(await evaluate('w.matchMedia("(forced-colors: active)").matches && w.getComputedStyle(w.step).forcedColorAdjust==="none"'));
   await screenshot('.tmp/roza/sliders-contrast.png');
   await cdp('Emulation.setEmulatedMedia',{features:[]});
 }
 await evaluate('w.all.click()');
 await see('w.pull.disabled && w.step.value==="24"');
 assert.equal(await rangeProgress('pull'),'0%');
 assert.equal(await rangeProgress('step'),'100%');
 assert.equal(Number.parseFloat(await rangeProgress('size')),45/145*100);
 assert(await evaluate('w.zip.disabled'));
 await evaluate('w.kerf.value="0,15";w.kerf.oninput();w.zip.click()');
 assert(await evaluate('!w.zip.disabled'));
 await resize(local?390:1440,960);await screenshot('.tmp/roza/studio'+local+'.png');
 await evaluate('w.back.click()');
 }
 assert.deepEqual(errors,[]);
},'/studio#catalog');
