import {pathToFileURL} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {posix} from 'node:path';

const read = path => readFile(new URL(path,import.meta.url),'utf8');
const declarations = [];
const modules = new Map();
const references = /(^import .*? from |\bimport\()(['"])(\.[^'"]+)\2/gm;

async function bundle(path) {
  if (modules.has(path)) return modules.get(path);
  const source = await read(path);
  const chunks = [];
  let offset = 0;
  for (const match of source.matchAll(references)) {
    const dependency = await bundle(posix.join(posix.dirname(path),match[3]));
    chunks.push(JSON.stringify(source.slice(offset,match.index)+match[1]+'"'),dependency);
    offset = match.index+match[0].length;
    chunks.push(JSON.stringify('"'));
  }
  chunks.push(JSON.stringify(source.slice(offset)));
  const name = 'module'+modules.size;
  declarations.push('const '+name+' = URL.createObjectURL(new Blob(['+chunks.join(',')+'], {type:"text/javascript"}));');
  modules.set(path,name);
  return name;
}

const entry = await bundle('studio/app.js');
const script = [...declarations,'await import('+entry+');'].join('\n').replace(/<\/script/gi,'<\\/script');
const [html,css,icon] = await Promise.all([read('index.html'),read('studio.css'),read('favicon.svg')]);
const favicon = 'data:image/svg+xml;base64,'+Buffer.from(icon).toString('base64');
const output = html.replaceAll('./favicon.svg',favicon)
  .replace('class="brand" href="./"','class="brand" href=""')
  .replace('<link rel="stylesheet" href="./studio.css">',()=>'<style>'+css+'</style>')
  .replace('<script type="module" src="./studio/app.js"></script>',()=>'<script type="module">\n'+script+'\n</script>');
export {output};
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await writeFile(new URL('Home Wood Studio.html',import.meta.url),output);
