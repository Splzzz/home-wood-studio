import {layoutParts} from '../geometry/engine.js';
import {renderThumbnail} from './viewport.js';
import {COST_FIELDS,calculateCost,formatMoney} from './cost.js';
import {readCostRates,saveCostRates} from './cost-rates.js';

const materials={birch:'Берёзовая фанера',oak:'Дуб',walnut:'Орех',mdf:'МДФ',cardboard:'Картон',acrylic:'Акрил'};
const styles=`
  .cost-inputs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px}.cost-inputs .formlabel{margin:7px 0}
  .cost-inputs input{width:100%;font-variant-numeric:tabular-nums}.cost-inputs input[aria-invalid=true]{border-color:#a35336}
  .cost-summary{margin:16px 0;background:var(--shade);padding:13px 14px;border:1px solid var(--edge);border-radius:6px}
  .cost-summary .checkline:last-child{border-bottom:0}.cost-summary h3,.cost-breakdown summary{margin:0 0 6px;font-size:14px;font-weight:600}
  .cost-breakdown{margin:10px 0}.cost-breakdown summary{cursor:pointer}.cost-summary strong{font-variant-numeric:tabular-nums}
  .hws-offer{color:#27372d;background:#fffefa;padding:18px;border:1px solid #dadfd4;border-radius:4px;overflow-wrap:anywhere}
  .hws-offer h3{margin:5px 0;font:normal 24px/1.2 Georgia,serif}.hws-offer h4{margin:15px 0 4px;font-size:17px}
  .hws-offer small,.hws-offer p{color:#546157}.hws-offer p{margin:4px 0 12px}
  .hws-offer canvas{display:block;width:min(100%,330px);height:auto;margin:2px auto}
  .hws-offer .offer-line{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid #dadfd4}
  .hws-offer .offer-total{font-size:17px;font-weight:650}
  @media(max-width:460px){.cost-inputs{gap:0 9px}.cost-inputs .formlabel{font-size:12px}}
  @media print{body.hws-print-offer{background:white!important}body.hws-print-offer>:not(#hws-print-sheet){display:none!important}
  body.hws-print-offer dialog::backdrop{display:none!important}body.hws-print-offer>#hws-print-sheet{display:block!important;color:#17241b;background:white;padding:0;border:0;max-height:none;overflow:visible}
  .hws-offer canvas{width:105mm}.hws-offer .offer-line{break-inside:avoid}.hws-offer{print-color-adjust:exact}}
`;

function element(tag,cls,text) {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (text!==undefined) node.textContent=text;
  return node;
}
function row(parent,label,value,className='checkline') {
  const line=element('div',className);
  line.append(element('span','',label),element('strong','',value));
  parent.append(line);
}
function button(title,primary,handle) {
  const b=element('button','button'+(primary?' primary':''),title);
  b.type='button';b.addEventListener('click',handle);return b;
}
function quote(project,result) {
  const article=element('article','hws-offer');
  article.append(element('small','','Home Wood Studio'),element('h3','','Коммерческое предложение'),
    element('small','',new Date().toLocaleDateString('ru-RU',{year:'numeric',month:'long',day:'numeric'})),
    element('h4','',project.name));
  const {width,depth,height,thickness}=project.model.params;
  article.append(element('p','',`${materials[project.material]??'Листовой материал'} · ${thickness} мм · ${width} × ${depth} × ${height} мм`));
  const preview=element('canvas');
  preview.width=340;preview.height=172;preview.setAttribute('aria-label','Изометрический вид изделия');
  renderThumbnail(preview,project.model,project.material);
  article.append(preview);
  row(article,'Количество',result.quantity+' шт.','offer-line');
  if (result.savings) {
    row(article,'Цена до скидки за единицу',formatMoney(result.listUnit),'offer-line');
    row(article,'Скидка на заказ',formatMoney(result.savings),'offer-line');
  }
  row(article,'Цена за единицу',formatMoney(result.saleUnit),'offer-line');
  row(article,'Итого за заказ',formatMoney(result.revenue),'offer-line offer-total');
  return article;
}

/** Opens the studio's shared dialog. The optional callback runs once after closure. */
export function showCost({dialog,title,body,project,layoutOptions={},onClose}) {
  if (document.getElementById('hws-cost-style')===null) {
    const style=element('style','',styles);style.id='hws-cost-style';document.head.append(style);
  }
  const options={sheetWidth:600,sheetHeight:400,...layoutOptions};
  const materialName=materials[project.material]??'Листовой материал';
  const {values}=readCostRates(project,options);
  const intro=element('p','dialog-description',`${materialName} · ${project.model.params.thickness} мм · лист ${options.sheetWidth} × ${options.sheetHeight} мм`);
  const form=element('div','cost-inputs');
  const fields=new Map();
  for (const [id,label] of COST_FIELDS) {
    const wrap=element('label','formlabel',label);
    const input=element('input');
    input.name=id;input.type='text';input.inputMode=id==='quantity'?'numeric':'decimal';
    input.maxLength=18;input.value=values[id];input.autocomplete='off';
    wrap.append(input);form.append(wrap);fields.set(id,input);
  }
  const summary=element('section','cost-summary'), breakdown=element('details','cost-breakdown');
  const error=element('p','field-error');error.setAttribute('aria-live','polite');
  const status=element('p','section-subtle');status.setAttribute('role','status');
  const actions=element('div','dialog-actions');
  let result=null, cached=null, printable=null;
  const cachedLayout=quantity=>{
    if (cached?.quantity!==quantity) cached=layoutParts(project.model,{...options,quantity});
    return cached;
  };
  const cleanupPrint=()=>{
    printable?.remove();printable=null;document.body.classList.remove('hws-print-offer');
    window.removeEventListener('afterprint',cleanupPrint);
  };
  function printOffer() {
    if (!result) return;
    cleanupPrint();
    printable=quote(project,result);printable.id='hws-print-sheet';printable.hidden=true;
    document.body.append(printable);document.body.classList.add('hws-print-offer');
    window.addEventListener('afterprint',cleanupPrint,{once:true});
    try {window.print();} catch {cleanupPrint();status.textContent='Браузер не смог открыть печать.';}
  }
  const showForm=()=>{
    title.textContent='Себестоимость партии';
    body.replaceChildren(intro,form,error,summary,breakdown,actions,status);
  };
  const showOffer=()=>{
    if (!result) return;
    title.textContent='Предложение покупателю';
    const controls=element('div','dialog-actions');
    controls.append(button('К расчёту',false,showForm),button('Печать / PDF',true,printOffer));
    body.replaceChildren(quote(project,result),controls,status);
  };
  const saveButton=button('Сохранить ставки',false,()=>{
    try {
      saveCostRates(project,options,values);
      status.textContent='Цена листа сохранена для этого материала и формата. Ставки сохранены в этом браузере.';
    } catch {status.textContent='Браузер не разрешил сохранить ставки. Расчёт доступен в этом окне.';}
  });
  const offerButton=button('Коммерческое предложение',true,showOffer);
  actions.append(saveButton,offerButton);
  function update(touched) {
    result=null;summary.replaceChildren();breakdown.replaceChildren();
    for (const [id,input] of fields) {values[id]=input.value;input.removeAttribute('aria-invalid');}
    status.textContent='';
    try {
      result=calculateCost(project.model,values,options,cachedLayout);
      error.textContent='';
      summary.append(element('h3','','Стоимость заказа'));
      row(summary,'Себестоимость партии',formatMoney(result.cost));
      row(summary,'Цена за единицу со скидкой',formatMoney(result.saleUnit));
      row(summary,'Итого за заказ',formatMoney(result.revenue));
      row(summary,'Прибыль после комиссии',formatMoney(result.profit));
      row(summary,'Маржинальность',result.margin===null?'Нет выручки':result.margin.toLocaleString('ru-RU')+' %');
      breakdown.append(element('summary','','Структура расчёта'));
      row(breakdown,'Производственный тираж с резервом',result.planned+' шт.');
      row(breakdown,`Материал · ${result.sheets} лист.`,formatMoney(result.materials));
      for (const [field,label] of [['work','Работа'],['components','Комплектующие'],['packaging','Упаковка'],['overhead','Накладные'],['fee','Комиссия с выручки'],['savings','Скидка покупателю']]) row(breakdown,label,formatMoney(result[field]));
    } catch (problem) {
      const emptyRequired=['sheetPrice','labor'].includes(problem.field) && !values[problem.field].trim();
      error.textContent=emptyRequired?'Введите цену листа и стоимость работы. Для бесплатной позиции укажите 0.':problem.message;
      if (touched || !emptyRequired) fields.get(problem.field)?.setAttribute('aria-invalid','true');
    }
    summary.hidden=breakdown.hidden=!result;
    saveButton.disabled=offerButton.disabled=!result;
  }
  form.addEventListener('input',()=>update(true));
  showForm();update(false);
  dialog.classList.add('wide');
  dialog.addEventListener('close',()=>{
    cleanupPrint();
    if(!dialog.open)dialog.classList.remove('wide');
    onClose?.();
  },{once:true});
  if (!dialog.open) dialog.showModal();
}
