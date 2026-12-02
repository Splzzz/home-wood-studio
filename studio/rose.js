import data from './rose-data.js';
import {init} from './rose-view.js';
import {exportSVG,exportDXF} from '../geometry/export.js';
import {zipFiles} from './archive.js';
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const unpack=s=>new Response(new Blob([bytes(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
export const kit=unpack(data);
export function sheets(d,n,sample=false){
  if(!Number.isInteger(n)||!d.offsets[n])throw Error('Проверь ширину реза.');
  const l=structuredClone(sample?d.sample:d.layout),parts=[];
  l.gap=2;l.margin=3;
  for(const s of l.sheets)for(const p of s.placements){
    const base=d.model.parts.concat(d.model.samples).find(a=>a.id===p.partId);
    const cut={...base,dx:0,dy:0,...d.offsets[n][base.id.slice(0,2)]};
    parts.push(cut);p.x+=cut.dx;p.y+=cut.dy;p.width=cut.width;p.height=cut.height;
  }
  return [{...d.model,parts},l];
}
export function files(d,n){
  const out=[{name:'Детали.txt',content:d.list},{name:'Поправка.txt',content:'Ширина реза '+n/100+' мм. Поправка уже учтена. Карты в PDF номинальные. Синие линии ENGRAVE — только рисунок. Перед раскроем специалист проверяет пробу и фронтон 23.'}];
  for(const sample of [true,false]){
    const [m,l]=sheets(d,n,sample);
    for(const {index:i} of l.sheets){
      const name=sample?'00-proba':'0'+(i+1),svg=exportSVG(m,l,i);
      out.push({name:name+'-CUT.svg',content:svg},{name:name+'-CUT.dxf',content:exportDXF(m,l,i)});
      if(sample)continue;
      const lines=d.layout.sheets[i].placements.flatMap(p=>m.parts.find(a=>a.id===p.partId).etch.map(r=>'<path d="M'+r.map(([x,y])=>(x+p.x).toFixed(6)+' '+(y+p.y).toFixed(6)).join(' L')+'"/>')).join('');
      out.push({name:name+'-CUT-ENGRAVE.svg',content:svg.replace('</svg>','<g id="ENGRAVE" stroke="#0055cc" fill="none" stroke-width="0.08">'+lines+'</g></svg>')});
    }
  }
  return out;
}
let docs;
export async function pdf(i){
  docs??=unpack((await import('./rose-docs.js')).default);
  const {chunks,docs:list}=await docs;
  return new Blob(list[i].map(k=>bytes(chunks[k])),{type:'application/pdf'});
}
export async function openRose(){
  const d=await kit;
  if(document.querySelector('#roseKit'))return;
  const dialog=document.createElement('dialog'),frame=document.createElement('iframe');
  dialog.id='roseKit';dialog.setAttribute('aria-label','Роза ветров');
  dialog.style.cssText='position:fixed;inset:0;width:100%;max-width:none;height:100%;max-height:none;border:0;padding:0;margin:0;background:#eeeae1';
  frame.title='Роза ветров · сборка и файлы';frame.style.cssText='border:0;width:100%;height:100%;display:block';
  frame.srcdoc=d.html.split('<script>')[0].replace('<main>',`<style>
body{padding:10px}aside{padding:20px;overflow:auto;max-height:calc(100dvh - 72px)}hr{margin:12px 0}p{font-size:14px}canvas{height:calc(100dvh - 72px);min-height:0}
header{display:flex;align-items:center;gap:12px;height:52px}button:hover{background:#f1cb89}#kerf{font:inherit;padding:7px;border-radius:7px;border:none}
#zip{background:#efba6d;width:98%;font-weight:600}button:disabled{opacity:.55}#msg{display:block;margin:6px 0;color:#ffe6ac}
@media(max-width:740px){aside{max-height:none}canvas{height:41svh}header{position:sticky;top:0;background:#eeeae1;z-index:1}}
</style><header><button id="back">← В студию</button>Конструктор</header><main>`).replace('</aside>',`<hr><b>ИНСТРУКЦИИ PDF</b><div><button id="assembly">Сборка</button><button id="full">С картами 1:1</button></div>
<hr><label for="kerf">Ширина лазерного реза, мм</label><input id="kerf" inputmode="decimal" value="0" aria-describedby="msg">
<small id="msg" role="status"></small><button id="zip">Скачать раскрой ZIP</button>
<small>SVG и DXF, проба и список деталей. Карты PDF без поправки. Вырезку поручите взрослому специалисту.</small></aside>`);
  frame.onload=()=>{
    const w=frame.contentWindow,$=id=>w.document.getElementById(id);
    $('back').onclick=()=>dialog.close();
    w.onkeydown=e=>{if(e.key==='Escape')dialog.close()};
    init(w);
    const k=$('kerf'),z=$('zip'),msg=$('msg');
    try{k.value=localStorage.getItem('rose-kerf')??'0'}catch{}
    function read(){
      const v=k.value.trim().replace(',','.'),n=Math.round(Number(v)*100);
      z.disabled=!/^(?:\d+|\d*\.\d{1,2})$/.test(v)||n>30;
      msg.textContent=z.disabled?'Введите от 0 до 0,30 с шагом 0,01 мм.':n?'Поправка включена. Не применяйте её повторно.'+(n>=3?' На фронтоне 23 два узких просвета переходят в замкнутые контуры. Проверьте его отдельно.':''):'Без поправки · диапазон 0–0,30 мм, шаг 0,01.';
      if(!z.disabled)try{localStorage.setItem('rose-kerf',k.value)}catch{}
      return n;
    }
    k.oninput=read;read();
    async function download(name,get){
      try{
        const a=document.createElement('a');a.href=URL.createObjectURL(await get());a.download='Роза ветров — '+name;a.click();
        setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      }catch(e){w.alert(e.message)}
    }
    z.onclick=()=>{const n=read();if(!z.disabled)download(n/100+' мм.zip',()=>zipFiles(files(d,n)))};
    $('assembly').onclick=()=>download('сборка.pdf',()=>pdf(0));
    $('full').onclick=()=>download('полная.pdf',()=>pdf(1));
  };
  dialog.onclose=()=>dialog.remove();
  dialog.append(frame);document.body.append(dialog);dialog.showModal();
}
