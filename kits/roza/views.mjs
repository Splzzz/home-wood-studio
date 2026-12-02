import fs from 'node:fs';
import vm from 'node:vm';
const tmp='.tmp/roza/',src=fs.readFileSync('kits/roza/paint.js','utf8');
const paint=vm.runInThisContext(src+';paint');
const json=fs.readFileSync(tmp+'render.json','utf8'),model=JSON.parse(json);
// Азимут, высота камеры, вынос детали, конец стрелки, низ и верх фрагмента.
const views=[null,
 [29,45,29,[0,-37,0]],
 [59,32,35,[12,-18,3]],
 [32,31,29,[0,-39,10]],
 [36,22,44,[12,-18,19]],
 [26,17,39,[17,-29,21]],
 [153,18,39,[17,29,21]],
 [81,28,55,[30,-15,21]],
 [40,26,39,[42,0,24],-8,46],
 [108,31,32,[36,28.3,24],-8,46],
 [54,31,29,[20,-34,24],-8,46],
 [140,28,39,[0,34,24],-8,46],
 [14,29,30,[41,-22,26],-2,40],
 [42,25,37,[0,-30,51],16,93],
 [21,21,27,[0,-40,53],25,101],
 [38,24,26,[13.5,-34.65,53],27,98],
 [46,16,42,[31,0,102],57,139],
 [48,26,58,[18,-20,113],45],
 [35,20,39,[44,-24,66],36,117],
 [44,21,46,[31,-8,97],58,141],
 [133,24,46,[31,8,97],58,141],
 [56,21,34,[33,0,109],59],
 [55,23,28,[0,-17,148],97],
 [49,13,57,[0,-31,108],41]];
let tips={};
function draw(key,w,h,opt){
  let {tips:t,img}=paint(model,w,h,opt);
  tips[key]=t.map(([x,y])=>[x/w,y/h]);
  let bytes=Buffer.alloc(w*h*3);
  for(let i=0;i<bytes.length;i++)bytes[i]=img[i+Math.floor(i/3)];
  fs.writeFileSync(tmp+key+'.ppm',Buffer.concat([Buffer.from('P6\n'+w+' '+h+'\n255\n'),bytes]));
}
if(!process.argv.includes('--html')){
draw('cover',1760,2024,{az:35,el:15});
draw('fence',1760,880,{az:47,el:20,step:12,max:42});
draw('front',1290,1700,{az:0,el:6});
draw('side',1290,1700,{az:90,el:6});
for(let step=1;step<=23;step++){
  let [az,el,gap,arrow,min,max]=views[step];
  let opts={step,az,el,min,max,highlight:step};
  draw('a'+step,1551,1298,{...opts,gap,arrow});
  draw('b'+step,1310,800,{...opts,az:({2:36,7:53,12:47,13:33,19:79,20:90,23:14})[step]??az});
}
fs.writeFileSync(tmp+'tips.json',JSON.stringify(tips));
}
if(fs.existsSync('kits/roza/view.html'))fs.writeFileSync('output/roza/Модель.html',fs.readFileSync('kits/roza/view.html','utf8').replace('/*DATA*/','const model='+json+',views='+JSON.stringify(views)+';\n'+fs.readFileSync('kits/roza/live.js','utf8')));
