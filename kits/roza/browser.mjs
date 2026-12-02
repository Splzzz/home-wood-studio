import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {withBrowser} from '../../tests/browser-helper.mjs';
const data=readFileSync('output/roza/Модель.html');
await withBrowser(createServer((req,res)=>res.end(data)),async({cdp,see,evaluate,click,frame,screenshot,errors,resize})=>{
  await see('document.querySelector("output")?.textContent.includes("75")');
  await cdp('Page.navigate',{url:new URL('../../output/roza/Модель.html',import.meta.url).href});
  await see('location.protocol==="file:" && document.querySelector("output")?.textContent.includes("75")');
  await screenshot('.tmp/roza/desktop.png');
  for(let n=1;n<=23;n++){
    await evaluate('step.value='+n+';step.oninput();pull.value=95;pull.oninput()');
    await frame();
    assert.ok(await evaluate('nameplate.textContent.startsWith("'+String(n).padStart(2,'0')+'")'));
  }
  await click('#all');await click('#front');await click('#side');await click('#all');
  for(const w of [390,320]){
    await resize(w,860,true);await frame();
    assert.ok(await evaluate('document.documentElement.scrollWidth<=innerWidth'));
    await screenshot('.tmp/roza/mobile'+w+'.png',true);
  }
  assert.deepEqual(errors,[]);
  console.log('23 шага, вынос, ракурсы, 1440 / 390 / 320');
},'/');
