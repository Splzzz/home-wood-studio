import {cp, mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const temporary = join(root, '.tmp');
await mkdir(temporary, {recursive: true});
const output = await mkdtemp(join(temporary, 'pages-'));

for (const name of ['favicon.svg', 'studio.css', 'studio', 'geometry', 'public']) {
  await cp(join(root, name), join(output, name), {recursive: true});
}
const home = await readFile(join(root, 'public', 'home.html'), 'utf8');
const pagesHome = home
  .replaceAll('href="/studio', 'href="./studio.html')
  .replaceAll(/(href|src)="\//g, '$1="./');
await writeFile(join(output, 'index.html'), pagesHome);
await cp(join(root, 'index.html'), join(output, 'studio.html'));
await writeFile(join(output, '.nojekyll'), '');
console.log(output);
