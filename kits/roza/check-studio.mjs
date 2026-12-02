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
 assert(await evaluate('w.zip.disabled'));
 await evaluate('w.kerf.value="0,15";w.kerf.oninput();w.zip.click()');
 assert(await evaluate('!w.zip.disabled'));
 await resize(local?390:1440,960);await screenshot('.tmp/roza/studio'+local+'.png');
 await evaluate('w.back.click()');
 }
 assert.deepEqual(errors,[]);
},'/studio#catalog');
