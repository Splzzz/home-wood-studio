import fs from 'node:fs';
import assert from 'node:assert/strict';
import {layoutParts,validateLayout,validateGeometry} from '../../geometry/engine.js';
import {exportSVG,exportDXF} from '../../geometry/export.js';
import {checkSheet} from '../../tests/export-checks.mjs';
const dir='output/roza/', model=JSON.parse(fs.readFileSync(dir+'geometry.json'));
const save=(name,s)=>fs.writeFileSync(dir+name,s);
const num=x=>+x.toFixed(6);
// Вместо полок перебираем свободные углы без отражений или поворота.
function pack(m){
  let l=layoutParts(m,{sheetWidth:269,sheetHeight:180,gap:3,margin:4});
  let all=l.sheets.flatMap(s=>s.placements).sort((a,b)=>b.height-a.height||b.width-a.width);
  l.sheets=[];
  outer: for (const p of all.filter(p=>!p.partId.startsWith('12.'))){
    for(let i=0;i<=l.sheets.length;i++){
      const sheet=l.sheets[i]??{index:i,placements:[]},ps=sheet.placements;
      const xs=[4,...ps.map(a=>a.x+a.width+3)],ys=[4,...ps.map(a=>a.y+a.height+3)];
      for(let y of ys.sort((a,b)=>a-b))for(let x of xs.sort((a,b)=>a-b)){
        if(x+p.width>265||y+p.height>176)continue;
        if(ps.some(a=>a.x<x+p.width+3&&x<a.x+a.width+3&&a.y<y+p.height+3&&y<a.y+a.height+3))continue;
        l.sheets[i]=sheet;ps.push({...p,x,y});continue outer;
      }
    }
    throw Error(p.partId);
  }
  const stacks=all.filter(p=>p.partId.startsWith('12.')).sort((a,b)=>a.partId.localeCompare(b.partId,'ru',{numeric:true}));
  stacks.forEach((p,n)=>l.sheets[2].placements.push({...p,x:212+(n%3)*14,y:14+Math.floor(n/3)*9}));
  l.utilization=100*l.area/(l.sheetWidth*l.sheetHeight*l.sheets.length);
  l.remainingArea=l.sheets.length*l.sheetWidth*l.sheetHeight-l.area;
  return l;
}
for(const [sample,m] of [[false,model],[true,{...model,parts:[...model.samples,...model.parts.filter(p=>['09.1','10.1','12.1','12.2','12.3'].includes(p.id))]}]]){
  assert.deepEqual(validateGeometry(m),[]);
  const l=sample?layoutParts(m,{sheetWidth:90,sheetHeight:55}):pack(m);
  assert.deepEqual(validateLayout(m,l),[]);
  save(sample?'sample.json':'layout.json',JSON.stringify(l));
  for(const sheet of l.sheets){
    const k=sheet.index, name=sample?'00-proba':'0'+(k+1);
    const svg=exportSVG(m,l,k),dxf=exportDXF(m,l,k);
    checkSheet(m,l,sheet,svg,dxf);
    save(name+'-CUT.svg',svg);save(name+'-CUT.dxf',dxf);
    if(!sample){
      const engrave=sheet.placements.map(({partId,x,y})=>{
        const p=m.parts.find(t=>t.id===partId);
        return '<g data-part="'+partId+'">'+p.etch.map(r=>'<path d="'+r.map(([u,v],j)=>(j?'L':'M')+num(u+x)+' '+num(v+y)).join(' ')+'"/>').join('')+'</g>';
      }).join('');
      save(name+'-CUT-ENGRAVE.svg',svg.replace('</svg>','<g id="ENGRAVE" fill="none" stroke="#0055cc" stroke-width="0.08">'+engrave+'</g></svg>'));
    }
    console.log(name,sheet.placements.length,svg.match(/<path/g).length);
  }
}
let rows=['Роза ветров   /   1.1.0   /   берёзовая фанера','Номер    Штук    Толщина     Название'];
for(const p of model.parts.concat(model.samples).filter(p=>p.id.endsWith('.1'))){
  const id=p.id.slice(0,2);
  const n=model.parts.concat(model.samples).filter(t=>t.id.startsWith(id)).length;
  if(id==='90') rows.push('','Проба отдельно от 75 деталей');
  rows.push(id+'        '+n+'        3 мм       '+p.name);
}
rows.push('Для проверки угла в пробе отдельно повторены 09 ×1, 10 ×1 и 12 ×3. Толщина 3 мм.');
save('Детали.txt',rows.join('\r\n'));
