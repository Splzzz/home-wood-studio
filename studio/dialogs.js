import {createProject,duplicateProject,importProjectFile,projectFilename,serializeProject,DEFAULT_SHEET} from './projects.js';
import {validateGeometry,validateLayout} from '../geometry/engine.js';
import {exportSVG,exportDXF,exportPartSVG,exportPartDXF,exportCSV,exportAssembly,hasAssemblyDiagram} from '../geometry/export.js';
import {icon} from './icons.js';
import {$,escapeHTML as esc,roseCard,CATALOG_TEMPLATES,number,kerfNumber,materials,option,templateCards,detailLine} from './panels.js';
import {zipFiles} from './archive.js';
import {readCostRates} from './cost-rates.js';
import {exportCostReport} from './cost.js';
import {showJointEditor,showLidEditor,showPanelEditor} from './panel-editor.js';

const formatLabels={zip:'Комплект проекта · ZIP',svg:'Чертёж · SVG',dxf:'Контуры · DXF',csv:'Спецификация · CSV',json:'Исходный проект · JSON',png:'Изображение сборки · PNG'};
const views={iso:'Изометрия',front:'Спереди',top:'Сверху',right:'Справа',left:'Слева',back:'Сзади',bottom:'Снизу'};
const btn=(action,label,primary=false)=>'<button data-action="'+action+'" class="button'+(primary?' primary':'')+'">'+label+'</button>';
const select=(id,labels,current)=>'<select id="'+id+'">'+Object.entries(labels).map(([key,value])=>'<option value="'+esc(key)+'" '+(key===current?'selected':'')+'>'+esc(value)+'</option>').join('')+'</select>';
function input(id,label,value,type='text',extra=''){return '<label class="formlabel">'+label+'<input id="'+id+'" type="'+type+'" value="'+esc(value)+'" '+extra+'></label>';}
function download(data,type,name){
  const blob=data instanceof Blob?data:new Blob([data],{type});
  const href=URL.createObjectURL(blob);const link=document.createElement('a');
  link.href=href;link.download=name;document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(href),30000);
}
function archiveCalculation(project,layout){
  if (project.model.params.thickness===null) return {note:'Для панелей разной толщины состав листов указан в material.txt. Калькуляция поддерживает одну толщину.'};
  const {values,saved}=readCostRates(project,layout);
  if(!saved)return {note:'Чтобы добавить калькуляцию, сохраните ставки проекта и цену выбранного листа в разделе «Калькуляция».'};
  try{
    const content=exportCostReport(project,materials[project.material][0],values,layout);
    return {content,note:'Включена калькуляция по сохранённым ставкам (costing.txt).'};
  }catch(error){
    if(!error.field)throw error;
    return {note:'Комплект будет без калькуляции. Проверьте ставки в разделе «Калькуляция». '+error.message};
  }
}
export function installDialogs(ctx){
  const dialog=$('#modal'), title=$('#dialog-title'), body=$('#dialog-body');
  const close=()=>dialog.close();
  let stage='', format='zip', dispose;
  function open(key,heading,html,wide=false){
    dispose?.();dispose=null;
    stage=key;title.textContent=heading;dialog.classList.toggle('wide',wide);body.innerHTML=html;
    if(!dialog.open) dialog.showModal();
  }
  const error=msg=>{let el=$('.dialog-error',body);if(!el){el=document.createElement('p');el.className='field-error dialog-error';el.setAttribute('role','alert');body.prepend(el);}el.textContent=msg;};
  function catalog(isNew=false){
    open('catalog',isNew?'Новый проект':'Каталог шаблонов','<p class="dialog-description">Выберите конструкцию для нового проекта. Текущий проект сохраняется в библиотеке.</p>'+option('data-action="new-free"','Пустой проект','Сборка из прямоугольных панелей с заданными размерами и стыками.','plus')+input('catalog-search','Поиск шаблона','','search','autocomplete="off"')+'<div class="catalog-list"></div>',true);
    const render=()=>{const query=$('#catalog-search').value.trim().toLocaleLowerCase('ru');const items=[roseCard,...CATALOG_TEMPLATES].filter(t=>(t.name+' '+t.description).toLocaleLowerCase('ru').includes(query));templateCards($('.catalog-list',body),items,null,true);if(!items.length)$('.catalog-list',body).textContent='Подходящих шаблонов нет. Измените запрос.';};
    render();$('#catalog-search').addEventListener('input',render);
  }
  async function projects(){
    await ctx.session.flush();
    const list=await ctx.store.list();
    const html='<div class="dialog-actions first-actions">'+btn('new','Создать проект',true)+btn('import','Импорт JSON')+btn('duplicate','Копия текущего')+'</div><input type="file" id="import-file" accept=".json,application/json" hidden>'+
      (ctx.store.warning?'<p class="note">'+esc(ctx.store.warning)+'</p>':'')+list.map(p=>option('data-open-project="'+esc(p.id)+'"',p.name,new Date(p.updatedAt).toLocaleString('ru-RU')+' · '+p.model.parts.length+' дет.','folder',p.id===ctx.project().id?icon('check'):'')).join('');
    open('projects','Мои проекты',html);
    $('#import-file').addEventListener('change',async e=>{try{if(e.target.files[0])await ctx.openProject(await importProjectFile(e.target.files[0]));}catch(err){error(err.message);}});
  }
  function rename(){
    open('rename','Название проекта','<form id="rename-form">'+input('rename-input','Название',ctx.project().name,'text','required maxlength="100"')+'<div class="dialog-actions"><button class="button primary" type="submit">Сохранить название</button></div></form>');
    $('#rename-input').select();
    $('#rename-form').onsubmit=e=>{e.preventDefault();const name=$('#rename-input').value.trim();if(!name || /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(name))return error('Введите название без управляющих символов.');ctx.edit({name});close();};
  }
  function sheetSettings(){
    const values={...DEFAULT_SHEET,...ctx.project().sheet};
    const schema=[['sheetWidth','Ширина листа, мм',1,20000],['sheetHeight','Высота листа, мм',1,20000],['margin','Отступ от края, мм',0,2000],['gap','Зазор между деталями, мм',0,2000],['quantity','Количество изделий',1,100]];
    open('sheet-settings','Настройка раскладки','<form id="sheet-form">'+schema.map(([key,label,min,max])=>input('sheet-'+key,label,values[key],'number','required min="'+min+'" max="'+max+'" step="'+(key==='quantity'?'1':'any')+'"')).join('')+'<div class="dialog-actions"><button type="submit" class="button primary">Применить</button></div></form>');
    $('#sheet-form').onsubmit=e=>{e.preventDefault();const sheet=Object.fromEntries(schema.map(([k])=>[k,$('#sheet-'+k).valueAsNumber]));ctx.edit({sheet});close();};
  }
  function validate(){
    const state=ctx.state(),project=ctx.project();
    if (!project.model.parts.length) {open('validate','Проверка проекта','<p>Добавьте первую панель для проверки сборки.</p>');return;}
    const geometry=validateGeometry(project.model);
    const problems=[...state.issues,...geometry];
    if(state.layoutError) problems.push({message:state.layoutError});
    if(state.layout)problems.push(...validateLayout(project.model,state.layout));
    open('validate','Проверка проекта',problems.length?problems.map(p=>'<p class="field-error">'+esc(p.message)+'</p>').join(''):
      '<p class="checkline">'+icon('checkCircle')+' Контуры и отверстия проверены</p>'+detailLine('Деталей',project.model.parts.length)+detailLine('Проверено размещений',state.layout.sheets.reduce((sum,s)=>sum+s.placements.length,0))+detailLine('Единицы модели','мм')+detailLine('Версия ядра',project.model.engineVersion)+'<p class="section-subtle">Посадки и фактическая толщина материала проверяются на пробном образце.</p>');
  }
  function camera(){
    open('camera','Вид модели','<label class="formlabel">Ракурс'+select('view-name',{...views,...(ctx.state().view==='custom'?{custom:'Произвольный'}:{})},ctx.state().view)+'</label><label class="formlabel">Проекция'+select('view-proj',{orthographic:'Ортографическая',perspective:'Перспективная'},ctx.state().projection)+'</label><label class="formlabel">Отображение'+select('view-style',{solid:'Материал',transparent:'Полупрозрачный',wireframe:'Каркас'},ctx.state().style)+'</label><div class="dialog-actions">'+btn('camera-apply','Применить',true)+'</div>');
  }
  function settings(){
    open('settings','Настройки студии','<label class="formlabel">Тема'+select('ui-theme',{light:'Светлая · Ателье',dark:'Тёмная'},ctx.state().dark?'dark':'light')+'</label><label class="checkline">Сетка холста<input id="show-grid" type="checkbox" '+(ctx.state().grid?'checked':'')+'></label><div class="dialog-actions">'+btn('settings-apply','Применить',true)+'</div>');
  }
  function help(){
    const keys=[['Выбрать деталь','V'],['Вращать 3D-модель','R'],['Вращать 3D-модель мышью','Зажать колёсико и вести'],['Переместить вид','H'],['Вписать модель','F'],['Копировать панель свободной сборки','Ctrl + C'],['Вставить панель свободной сборки','Ctrl + V'],['Сохранить проект','Ctrl + S'],['Отменить изменение','Ctrl + Z'],['Повторить изменение','Ctrl + Shift + Z']];
    open('help','Справка студии','<p class="dialog-description">Выберите шаблон и введите наружные размеры в миллиметрах. Откройте чертёж для проверки деталей, затем раскладку для выбора листа. В меню экспорта доступны файлы проекта.</p>'+keys.map(([name,key])=>'<div class="checkline">'+name+'<kbd>'+key+'</kbd></div>').join('')+'<p class="section-subtle">Проекты сохраняются в этом браузере. JSON позволяет перенести проект или восстановить его из резервной копии.</p>');
  }
  function exporting(){
    const state=ctx.state();
    const kerf=ctx.project().kerf??0;
    const invalid=state.issues.length>0;
    const formats=invalid?{json:formatLabels.json}:formatLabels;
    if(!Object.hasOwn(formats,format))format='json';
    const assemblyNote=hasAssemblyDiagram(ctx.project().model)?' Включена схема сборки с номерами деталей.':'';
    const costNote=format==='zip'&&state.layout?' '+esc(archiveCalculation(ctx.project(),state.layout).note):'';
    const contents={zip:'Все листы SVG и DXF, спецификация CSV, модель PNG, материал и исходный проект.'+assemblyNote+costNote,csv:'Ведомость деталей и количество для заданного тиража.',json:'Снимок контуров, параметры, материал и черновик полей.',png:'Изображение с текущим ракурсом и видимостью деталей.',svg:'Векторные замкнутые контуры в миллиметрах.',dxf:'Замкнутые полилинии DXF R2000 на слое CUT.'};
    const scopes={};
    for(const s of state.layout?.sheets??[])scopes['sheet-'+s.index]='Лист '+(s.index+1)+' из '+state.layout.sheets.length;
    for(const p of ctx.project().model.parts)scopes['part-'+p.id]=p.name;
    const defaultScope=state.selected?'part-'+state.selected:'sheet-'+state.sheetIndex;
    const technical=['svg','dxf'].includes(format);
    const production=technical||format==='zip';
    const kerfNote=production
      ? detailLine('Компенсация ширины реза',kerf>0?'Включена · '+kerfNumber(kerf)+' мм':'Выключена · 0 мм')+
        (kerf>0?'<p class="section-subtle">Повторная компенсация в программе станка изменит размер детали.</p>':'')
      : '';
    const invalidNote=ctx.project().model.parts.length?'Исправьте параметры для получения чертежей. Черновик можно сохранить в JSON.':'Пустой проект можно сохранить в JSON. Для чертежей добавьте первую панель.';
    open('export','Экспорт проекта',(invalid?'<p class="field-error">'+invalidNote+'</p>':'')+'<label class="formlabel">Формат'+select('export-format',formats,format)+'</label><p class="dialog-description">'+contents[format]+'</p>'+(technical?'<label class="formlabel">Что включить'+select('export-scope',scopes,defaultScope)+'</label>':'')+kerfNote+(production&&state.layoutError?'<p class="field-error">'+esc(state.layoutError)+'</p>':'')+'<div class="dialog-actions">'+btn('download','Скачать файл',true)+'</div>');
    if((format==='zip'||technical&&kerf>0)&&!state.layout)$('[data-action="download"]',body).disabled=true;
    $('#export-format').onchange=e=>{format=e.target.value;exporting();$('#export-format').focus();};
  }
  async function exportFile(){
    const p=ctx.project(),{model}=p,state=ctx.state(),layout=state.layout;
    const stem=projectFilename(p.name).replace(/\.hws\.json$/,'');
    const scope=$('#export-scope')?.value??'';
    let data,name=stem+'.'+format,type='application/octet-stream';
    if(format!=='json'&&state.issues.length)throw new Error('Исправьте параметры изделия.');
    const png=()=>ctx.modelImage();
    if(format==='json'){data=serializeProject(p);name=projectFilename(p.name);type='application/json';}
    if(format==='png')data=await png();
    if(format==='csv'){data=exportCSV(model,p.sheet?.quantity??1);type='text/csv;charset=utf-8';}
    if(format==='svg'||format==='dxf'){
      const kerf=p.kerf??0;
      const one=scope.startsWith('part-');
      const id=scope.slice(one?'part-'.length:'sheet-'.length);
      if((!one||kerf>0)&&!layout)throw new Error(state.layoutError);
      if(format==='svg'){data=one?exportPartSVG(model,id,kerf):exportSVG(model,layout,Number(id));type='image/svg+xml';}
      else data=one?exportPartDXF(model,id,kerf):exportDXF(model,layout,Number(id));
      name=stem+'-'+(one?id:'лист-'+(Number(id)+1))+'.'+format;
    }
    if(format==='zip'){
      if(!layout)throw new Error(state.layoutError);
      const calculation=archiveCalculation(p,layout);
      const stock=model.params.thickness===null?layout.sheets.map(s=>'Лист '+(s.index+1)+' · '+model.parts.find(part=>part.id===s.placements[0].partId).thickness+' мм').join('\n'):model.params.thickness+' мм';
      const files=[{name:projectFilename(p.name),content:serializeProject(p)},{name:'parts.csv',content:exportCSV(model,layout.quantity)},{name:'assembly.png',content:await png()},{name:'material.txt',content:materials[p.material][0]+' · '+stock+'\n'+layout.sheetWidth+' × '+layout.sheetHeight+' мм\nЛистов: '+layout.sheets.length}];
      if(calculation.content)files.push({name:'costing.txt',content:calculation.content});
      if(hasAssemblyDiagram(model))files.push({name:'assembly.svg',content:exportAssembly(model)});
      for(const sheet of layout.sheets){const base='sheets/'+(sheet.index+1);files.push({name:base+'.svg',content:exportSVG(model,layout,sheet.index)},{name:base+'.dxf',content:exportDXF(model,layout,sheet.index)});}
      data=await zipFiles(files);
    }
    download(data,type,name);close();ctx.notify('Файл подготовлен: '+name);
  }
  async function action(name){
    if(name==='new-free'){await ctx.openProject(createProject('free'));return true;}
    if(name==='add-panel'||name==='edit-panel'){showPanelEditor({ctx,open,close,error},name==='edit-panel');return true;}
    if(name==='edit-lid'){showLidEditor({ctx,open,close,error});return true;}
    if(['create-joint','edit-joint','snapped-joint'].includes(name)){dispose=showJointEditor({ctx,open,close},name);return true;}
    if(name==='cost' && ctx.project().model.params.thickness===null){
      open('cost','Калькуляция','<p>'+(!ctx.project().model.parts.length?'Добавьте первую панель.':'Расчёт доступен для сборки из листов одной толщины. Толщина каждой панели указана в спецификации CSV.')+'</p>');return true;
    }
    if(name==='catalog'||name==='new'){catalog(name==='new');return true;}
    const simple={projects,rename,'sheet-settings':sheetSettings,validate,camera,settings,help,export:exporting,close};
    if(Object.hasOwn(simple,name)){await simple[name]();return true;}
    if(name==='cost'){
      const {showCost}=await import('./cost-dialog.js');
      const project=ctx.project();
      showCost({dialog,title,body,project,layoutOptions:{...(project.sheet??DEFAULT_SHEET),kerf:project.kerf??0}});
      return true;
    }
    if(name==='import'){$('#import-file').click();return true;}
    if(name==='duplicate'){await ctx.openProject(duplicateProject(ctx.project()));return true;}
    if(name==='camera-apply'){ctx.applyCamera($('#view-name').value,$('#view-proj').value,$('#view-style').value);close();return true;}
    if(name==='settings-apply'){ctx.applySettings($('#ui-theme').value==='dark',$('#show-grid').checked);close();return true;}
    if(name==='download'){const button=$('[data-action="download"]',body);button.disabled=true;try{await exportFile();}catch(err){error(err.message);}finally{button.disabled=false;}return true;}
    return false;
  }
  dialog.addEventListener('close',()=>{if(!dialog.open){dispose?.();dispose=null;}});
  dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();}});
  return {action,error,open:()=>dialog.open,close,views};
}
