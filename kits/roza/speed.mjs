import {withBrowser} from '../../tests/browser-helper.mjs';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
const data=readFileSync(process.argv[2]||'output/roza/Модель.html');
await withBrowser(createServer((_,res)=>res.end(data)),async({see,evaluate})=>{
 await see('!!window.draw');
 console.log(await evaluate(`(async()=>{
 let times=[];
 for(let i=0;i<32;i++){
 await new Promise(requestAnimationFrame);
 az=25+i*3;
 let t=performance.now();draw(true);if(i>=4)times.push(performance.now()-t);
 }
 times.sort((a,b)=>a-b);return {median:times[14],p95:times[26],w:cv.width,h:cv.height}
 })()`));
},'/');
