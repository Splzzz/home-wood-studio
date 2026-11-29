// Browser integration (optional developer dependency). See docs/COSTING.md.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {makeServer} from '../server.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const server=makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.BROWSER_EXECUTABLE||undefined});
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/cost-fixture',route=>route.fulfill({contentType:'text/html',body:`<!doctype html>
    <html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <link rel="stylesheet" href="/studio.css"><p id="private">Редактор мастерской</p>
    <dialog id="modal"><div class="dialog-head"><h2 id="dialog-title"></h2></div><div id="dialog-body"></div></dialog>
    <script type="module">
      import {showCost} from '/studio/cost-dialog.js';
      import {generateProject} from '/geometry/engine.js';
      const project={id:'fixture',name:'Короб из мастерской',material:'birch',model:generateProject('organizer')};
      window.openCalculation=()=>showCost({dialog:document.querySelector('dialog'),title:document.querySelector('h2'),body:document.querySelector('#dialog-body'),project});
      window.openCalculation();
    </script></html>`}));
  await page.goto('http://127.0.0.1:'+server.address().port+'/cost-fixture');
  const offer=page.getByRole('button',{name:'Коммерческое предложение'});
  await offer.waitFor();
  assert.equal(await offer.isDisabled(),true);
  await page.getByLabel('Цена одного листа, ₽').fill('870,55');
  await page.getByLabel('Работа на изделие, ₽').fill('120');
  await page.getByLabel('Тираж, шт.').fill('2');
  await page.getByLabel('Наценка к себестоимости, %').fill('30');
  assert.equal(await offer.isEnabled(),true);
  await page.getByText('Структура расчёта',{exact:true}).click();
  assert.ok(await page.getByText('Производственный тираж с резервом',{exact:true}).isVisible());
  const overflow=await page.locator('#dialog-body').evaluate(n=>n.scrollWidth>n.clientWidth+1);
  assert.equal(overflow,false);
  await page.getByRole('button',{name:'Сохранить ставки'}).click();
  await offer.click();
  const preview=page.locator('.hws-offer canvas');
  assert.ok(await preview.evaluate(n=>n.getContext('2d').getImageData(0,0,n.width,n.height).data.some(x=>x>0)));
  assert.match(await page.locator('.hws-offer').innerText(),/Короб из мастерской/);
  assert.ok(!(await page.locator('.hws-offer').innerText()).includes('Прибыль'));
  await page.evaluate(()=>{window.print=()=>{window.printCalled=true;};});
  await page.getByRole('button',{name:'Печать / PDF'}).click();
  assert.equal(await page.evaluate(()=>window.printCalled),true);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#hws-print-sheet').isVisible(),true);
  assert.equal(await page.locator('#private').isVisible(),false);
  assert.equal(await page.locator('dialog').isVisible(),false);
  const pdf=await page.pdf({format:'A4',printBackground:true});
  assert.equal(pdf.subarray(0,4).toString(),'%PDF');
  assert.ok(pdf.length>3500);
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>{window.dispatchEvent(new Event('afterprint'));document.querySelector('dialog').close();});
  await page.waitForFunction(()=>!document.querySelector('dialog').classList.contains('wide'));
  await page.evaluate(()=>window.openCalculation());
  assert.equal(await page.getByLabel('Цена одного листа, ₽').inputValue(),'870,55');
  assert.equal(await page.getByLabel('Тираж, шт.').inputValue(),'2');
  await page.getByLabel('Скидка покупателю, %').fill('100.1');
  assert.equal(await offer.isDisabled(),true);
  assert.equal(await page.getByLabel('Скидка покупателю, %').getAttribute('aria-invalid'),'true');
  assert.deepEqual(errors,[]);
  process.stdout.write('Commercial calculation, local rates, buyer preview and print-only PDF verified.\n');
} finally {
  await browser?.close();
  server.close();
}
