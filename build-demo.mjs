import {output} from './build-standalone.mjs';
import {readFile,writeFile} from 'node:fs/promises';
const read=name=>readFile(name,'utf8');
let home=await read('public/home.html');
for(const [,src] of home.matchAll(/(?:href|src)="(\/(?:public\/[a-z-]+\.webp|favicon\.svg))"/g)){
  const data=await readFile(src.slice(1));
  home=home.replaceAll('"'+src+'"','"data:'+(src.endsWith('svg')?'image/svg+xml':'image/webp')+';base64,'+data.toString('base64')+'"');
}
const css=await read('public/atelier.css');
home=home.replace('<link rel="stylesheet" href="/public/atelier.css">',()=>'<style>'+css+'</style>')
.replace('<script type="module" src="/public/partner.js"></script>','')
.replaceAll('href="/"','href="#"').replaceAll('href="/studio"','href="#studio"').replaceAll('href="/studio#catalog"','href="#catalog"');
const editor=output.replace('class="brand" href=""','class="brand" href="#home" onclick="location.hash=\'home\';location.reload();return false"')
.replace("location.pathname==='/studio' && location.hash==='#catalog'","location.hash==='#catalog'");
const data=Buffer.from(editor).toString('base64');
const loader=`function isEditorRoute(){return ['#studio','#catalog'].includes(location.hash)}
if(isEditorRoute()){
  addEventListener('DOMContentLoaded',()=>setTimeout(()=>{
    document.open();
    document.write(new TextDecoder().decode(Uint8Array.from(atob('${data}'),c=>c.charCodeAt(0))));
    document.close();
  },0),{once:true});
}else{
  addEventListener('hashchange',()=>{if(isEditorRoute())location.reload()});
}`;
await writeFile('Home Wood Studio — демо.html',home.replace('</body>',()=>'<script>'+loader+'</script></body>'));
