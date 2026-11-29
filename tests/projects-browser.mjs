// node tests/projects-browser.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {access,mkdtemp,readFile,rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';

const candidates = [process.env.BROWSER_EXECUTABLE,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/chromium','/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].filter(Boolean);
let executable;
for (const candidate of candidates) {
  try { await access(candidate); executable = candidate; break; } catch { /* try the next installed browser */ }
}
if (!executable) throw new Error('Укажите путь к установленному Chromium в BROWSER_EXECUTABLE.');

const resultPath = '/result/' + randomUUID();
// This function runs in Chromium. The two stores live in independent same-origin documents.
async function run(url) {
  const check = (condition,message) => { if (!condition) throw new Error(message); };
  try {
    const api = await import('/studio/projects.js');
    const store = await api.openProjectStore();
    check(store.mode === 'indexeddb','Требуется реальный IndexedDB');
    const frame = document.createElement('iframe');
    frame.src = '/peer';
    const loaded = new Promise(resolve => { frame.onload = resolve; });
    document.body.append(frame);
    await loaded;
    const peer = await frame.contentWindow.openPeer();
    const original = await store.save(api.createProject('tray','Испытание хранения'));
    const peerCopy = await peer.get(original.id);
    check(peerCopy.model.parts.length === original.model.parts.length,'Второй документ не увидел проект');
    const writes = await Promise.allSettled([store.save({...original,name:'Вариант 1'}),
      peer.save({...peerCopy,name:'Вариант 2'})]);
    check(writes.filter(entry => entry.status === 'fulfilled').length === 1,'Обе записи прошли или обе прервались');
    check(writes.some(entry => entry.status === 'rejected' && entry.reason.code === 'CONFLICT'),'Нет предупреждения о конфликте');
    const latest = await store.get(original.id);
    check(latest.revision === 2,'Потеряна ревизия');
    const saved = await peer.save({...latest,draft:{width:'',height:'19,'}});
    store.close();
    peer.close();
    frame.remove();
    const reopened = await api.openProjectStore();
    const restored = await reopened.get(original.id);
    check(restored.revision === saved.revision && restored.draft.width === '' && restored.draft.height === '19,','Черновик не восстановлен');
    const imported = await reopened.save(api.parseProject(api.serializeProject(restored)));
    check(imported.id !== restored.id && (await reopened.list()).length === 2,'Импорт затёр оригинал');
    let conflict;
    try { await reopened.remove(restored.id,1); } catch (error) { conflict = error.code; }
    check(conflict === 'CONFLICT','Устаревшая вкладка удалила новую версию');

    // Simulate a project saved by a newer app. This reader must leave its record unchanged.
    const later = api.createProject();
    later.formatVersion += 1;
    const raw = await new Promise((resolve,reject) => {
      const request = indexedDB.open('home-wood-studio',1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve,reject) => {
      const tx = raw.transaction('projects','readwrite');
      tx.objectStore('projects').put(later);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    check((await reopened.list()).length === 2 && reopened.warning.length > 0,'Неподдерживаемая версия попала в список или скрыта без предупреждения');
    let version;
    try { await reopened.get(later.id); } catch (error) { version = error.code; }
    check(version === 'VERSION','Сохранённый документ другой версии потерян или изменён');
    raw.close();
    await reopened.remove(restored.id,restored.revision);
    check(await reopened.get(restored.id) === null,'Удаление не зафиксировано');
    reopened.close();
    await fetch(url,{method:'POST',body:'ok'});
  } catch (error) { await fetch(url,{method:'POST',body:String(error.stack || error)}); }
}

const modules = new Set(['/geometry/engine.js','/geometry/panels.js','/studio/projects.js']);
let finish;
const result = new Promise(resolve => { finish = resolve; });
const server = createServer(async (req,res) => {
  if (req.url === resultPath && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) {
      body += chunk.toString();
      if (body.length > 4096) break;
    }
    res.writeHead(204).end();
    finish(body);
  } else if (req.url === '/' || req.url === '/peer') {
    const js = req.url === '/' ? '(' + run.toString() + ')(' + JSON.stringify(resultPath) + ')'
      : "window.openPeer = async () => (await import('/studio/projects.js')).openProjectStore()";
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><body><script>' + js + '</script>');
  } else if (modules.has(req.url)) {
    const content = await readFile(new URL('..' + req.url, import.meta.url));
    res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(content);
  } else { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const temp = resolve(tmpdir());
const profile = await mkdtemp(join(temp,'homewood-projects-'));
const child = spawn(executable,['--headless','--disable-gpu','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/'],
  {stdio:'ignore',windowsHide:true});
const exited = new Promise(resolve => {
  child.once('error',error => { finish(error.message); resolve(); });
  child.once('exit',code => { finish('Браузер завершился с кодом ' + code); resolve(); });
});
const timer = setTimeout(() => finish('Браузер не ответил за 30 секунд.'),30000);
try {
  assert.equal(await result,'ok');
  console.log('IndexedDB: независимые редакторы, атомарный конфликт, повторное открытие, черновик, резервная копия, совместимость и удаление — успешно.');
} finally {
  clearTimeout(timer);
  child.kill();
  await exited;
  server.closeAllConnections();
  server.close();
  if (dirname(resolve(profile)) === temp && resolve(profile).startsWith(join(temp,'homewood-projects-'))) {
    await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:150});
  }
}
