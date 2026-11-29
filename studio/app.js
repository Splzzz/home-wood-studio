import {generateProject,openHingedBox,organizerCellSize,organizerOuterSize,validateParams,layoutParts,SHELF_SPACING_ENGINE_VERSION,shelfSpacingRange} from '../geometry/engine.js';
import {createViewport} from './viewport.js';
import {createDrawing} from './drawing.js';
import {createProject,openProjectStore,DEFAULT_SHEET} from './projects.js';
import {createSession} from './session.js';
import {icon,mountIcons} from './icons.js';
import {$,number,detailCount,inspector,treeMarkup,templateCards,CATALOG_TEMPLATES} from './panels.js';
import {installDialogs} from './dialogs.js';

mountIcons();
const getSetting=(name,defaultValue)=>{try{return localStorage.getItem('hws.'+name)??defaultValue;}catch{return defaultValue;}};
const setSetting=(name,value)=>{try{localStorage.setItem('hws.'+name,value);}catch{/* Storage may be disabled in private sessions. */}};
let toastTimer;
function notify(message){$('#toast').textContent=message;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('#toast').textContent='';},4700);}
function textAt(selector,text){const el=$(selector);if(el.textContent!==text)el.textContent=text;}

async function start(){
  const store=await openProjectStore();
  let remembered;
  try{remembered=await store.get(getSetting('last',''));}catch(err){notify(err.message);}
  const initial=remembered??createProject();
  const s={mode:'model',tool:'orbit',selected:null,view:'iso',style:'solid',projection:'perspective',
    dark:getSetting('theme','light')==='dark',grid:getSetting('grid','yes')==='yes',dimensions:true,disassembly:0,lidOpen:true,
    hidden:new Set(),collapsed:false,modelZoom:100,drawingZoom:100,issues:[],layout:null,layoutError:'',sheetIndex:0};
  let renderedModel,renderedSheet,renderedTemplate,editGroup=false;
  const past=[],future=[];
  const session=createSession(store,initial,status=>{
    if(status.conflict){notify('Изменения из другой вкладки сохранены. Ваша версия открыта отдельной копией.');renderNames();setSetting('last',status.project.id);return;}
    setSaveStatus(status);
  });
  function setSaveStatus(status){
    const txt=status.error?'Ошибка сохранения':store.mode==='memory'?'В памяти вкладки':status.dirty?'Сохранение…':'Сохранено локально';
    $('#saved').innerHTML=icon(status.error?'help':status.dirty?'disk':'checkCircle')+txt;
    $('#saved').title=status.error?.message||store.warning||txt;
    if(status.error)notify(status.error.message);
  }
  const project=()=>session.project;
  const viewport=createViewport($('#viewport'),{onSelect:selectPart,onZoom:p=>{s.modelZoom=p;updateTools();},onCameraChange:view=>{s.view=view;updateTools();},onSpread:showDisassembly});
  const drawing=createDrawing($('#drawing'),{onSelect:selectPart,onZoom:p=>{s.drawingZoom=p;updateTools();}});
  const dialogs=installDialogs({project,store,session,state:()=>s,edit,selectPart,openProject,notify,applyCamera,applySettings,modelImage});
  function renderNames(){textAt('#project-name',project().name);textAt('#crumb-name',project().name);document.title=project().name+' — Home Wood Studio';}
  function renderTree(){$('#tree').innerHTML=treeMarkup(project(),s.selected,s.hidden,s.collapsed);}
  function renderInspector(preserveInput=false,keepSliders=false){
    if(keepSliders==='shelf'){
      const slider=$('#shelf-spacing');
      const display=number(project().model.params.shelfSpacing)+' мм';
      slider.setAttribute('aria-valuetext',display);
      $('output[for="shelf-spacing"]').value=display;
      return;
    }
    const fields=$('#fields');
    const markup=inspector({project:project(),...s,sheet:project().sheet??DEFAULT_SHEET});
    if(keepSliders){
      // Keep the native range controls in place so the browser can finish the drag.
      const next=document.createElement('template');
      next.innerHTML=markup;
      const dimensions=fields.firstElementChild;
      const nextDimensions=next.content.firstElementChild;
      for(const row of nextDimensions.querySelectorAll('.dimension-row')){
        const range=row.querySelector('[data-dimension]');
        const current=$('[data-dimension="'+range.dataset.dimension+'"]',dimensions);
        if(current.value!==range.value)current.value=range.value;
        current.nextElementSibling.replaceWith(row.lastElementChild);
        const oldError=current.parentElement.nextElementSibling;
        const newError=row.nextElementSibling;
        const oldMessage=oldError?.matches('.field-error')?oldError:null;
        const newMessage=newError?.matches('.field-error')?newError:null;
        if(oldMessage?.textContent!==newMessage?.textContent){
          oldMessage?.remove();
          if(newMessage)current.parentElement.after(newMessage);
        }
      }
      nextDimensions.remove();
      while(dimensions.nextElementSibling)dimensions.nextElementSibling.remove();
      fields.append(next.content);
      return;
    }
    const active=document.activeElement,key=active?.dataset.field;
    const dimension=active?.dataset.dimension;
    const organizerSizing=active?.id==='organizer-sizing';
    const shelfSlider=active?.id==='shelf-spacing';
    const cursor=key?[active.selectionStart,active.selectionEnd]:null;
    const raw=active?.value;
    fields.innerHTML=markup;
    if(key){
      const field=$('[data-field="'+key+'"]');
      if(field){if(preserveInput)field.value=raw;field.focus({preventScroll:true});field.setSelectionRange(cursor[0],cursor[1]);}
    }
    if(dimension)$('[data-dimension="'+dimension+'"]')?.focus({preventScroll:true});
    if(organizerSizing)$('#organizer-sizing')?.focus({preventScroll:true});
    if(shelfSlider)$('#shelf-spacing')?.focus({preventScroll:true});
  }
  function updateTools(){
    const three=s.mode==='model';
    $('#viewport').hidden=!three;$('#drawing').hidden=three;$('#orientation').hidden=!three;
    $('[data-action="camera"]').hidden=!three;
    textAt('#zoom',(three?s.modelZoom:s.drawingZoom)+'%');
    for(const b of document.querySelectorAll('[data-mode]')){const active=b.dataset.mode===s.mode;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));}
    for(const b of document.querySelectorAll('[data-tool]')){const active=b.dataset.tool===s.tool;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));b.disabled=b.dataset.tool==='orbit'&&!three;}
    $('[data-action="exploded"]').disabled=!three;
    $('#disassembly-controls').hidden=!three;
    const dim=$('[data-action="dimensions"]');dim.classList.toggle('active',s.dimensions);dim.setAttribute('aria-pressed',String(s.dimensions));
    $('#sheet-step').hidden=s.mode!=='layout'||!s.layout;
    if(!$('#sheet-step').hidden){
      const count=s.layout.sheets.length;
      $('#sheet-step').innerHTML='<button data-page="-1" aria-label="Предыдущий лист" '+(s.sheetIndex===0?'disabled':'')+'>‹</button> Лист '+(s.sheetIndex+1)+' / '+count+' <button data-page="1" aria-label="Следующий лист" '+(s.sheetIndex+1>=count?'disabled':'')+'>›</button>';
    }
    const summary=s.mode==='layout'&&s.layout?'Загрузка листов '+s.layout.utilization.toLocaleString('ru-RU',{maximumFractionDigits:1})+' %':detailCount(project().model.parts.length)+' в сборке';
    textAt('#scene-count',summary);
    $('[data-action="undo"]').disabled=!past.length;$('[data-action="redo"]').disabled=!future.length;
  }
  function numeric(raw){
    if(typeof raw==='number')return raw;
    if(typeof raw!=='string'||!/^\d+(?:[.,]\d+)?$/.test(raw.trim()))return NaN;
    return Number(raw.trim().replace(',','.'));
  }
  function readDraft(p=project(),draft=p.draft){
    if (p.model.templateId==='free') return {issues:p.model.parts.length?[]:[{field:'parts',message:'Добавьте первую панель.'}]};
    const cellMode=p.sizingMode==='cell';
    const values={...p.model.params,...(cellMode?organizerCellSize(p.model):{})};
    for(const [k,value] of Object.entries(draft??{}))values[k]=numeric(value);
    if(cellMode && draft){
      const {thickness,dividers}=p.model.params;
      const nextThickness=Number.isFinite(values.thickness)?values.thickness:thickness;
      const nextDividers=Number.isFinite(values.dividers)?values.dividers:dividers;
      const size=organizerOuterSize({...values,thickness:nextThickness,dividers:nextDividers});
      if(Object.hasOwn(draft,'cellWidth') || nextThickness!==thickness || nextDividers!==dividers)values.width=size.width;
      if(Object.hasOwn(draft,'cellDepth') || nextThickness!==thickness)values.depth=size.depth;
    }
    fitShelfSpacing(values);
    let issues=validateParams(p.model.templateId,values,p.model.engineVersion);
    if(p.model.templateId==='organizer' && draft){
      issues=issues.map(issue=>{
        const changed=key=>Object.hasOwn(draft,key);
        const validCount=Number.isInteger(values.dividers) && values.dividers>=0 && values.dividers<=12;
        const axis=issue.field==='dividers' && validCount?'width':issue.field;
        if(!['width','depth'].includes(axis))return issue;
        const thicknessEdited=changed('thickness');
        const dividersEdited=axis==='width' && changed('dividers');
        if(!cellMode){
          const field=changed(axis)?axis:dividersEdited?'dividers':thicknessEdited?'thickness':issue.field;
          return {...issue,field};
        }
        const field=axis==='width'?'cellWidth':'cellDepth';
        const target=changed(field)?field:dividersEdited?'dividers':thicknessEdited?'thickness':field;
        return {...issue,field:target,
          message:'Размер ячейки несовместим с габаритами изделия. '+issue.message};
      });
    }
    return {values,issues};
  }
  function render(preserveInput=false,keepSliders=false){
    const p=project();
    const needModel=renderedModel!==p.model;
    const sheet=p.sheet??DEFAULT_SHEET;
    ({values:s.values,issues:s.issues}=readDraft());
    if(needModel||renderedSheet!==sheet){
      if (!p.model.parts.length) {s.layout=null;s.layoutError='Добавьте первую панель для раскладки.';}
      else try{s.layout=layoutParts(p.model,sheet);s.layoutError='';}catch(err){s.layout=null;s.layoutError=err.message;}
      s.sheetIndex=Math.min(s.sheetIndex,Math.max(0,(s.layout?.sheets.length??1)-1));
      if(!p.model.parts.some(part=>part.id===s.selected))s.selected=null;
      s.hidden=new Set([...s.hidden].filter(id=>p.model.parts.some(part=>part.id===id)));
      viewport.setModel(s.lidOpen?openHingedBox(p.model):p.model);drawing.setModel(p.model);drawing.setLayout(s.layout);drawing.setSheet(s.sheetIndex);
      renderedModel=p.model;renderedSheet=sheet;
    }
    viewport.setHidden(s.hidden);viewport.setSelected(s.selected);drawing.setSelected(s.selected);viewport.setMaterial(p.material);
    renderNames();renderTree();renderInspector(preserveInput,keepSliders);
    if(renderedTemplate!==p.model.templateId){templateCards($('#templates'),CATALOG_TEMPLATES,p.model.templateId);renderedTemplate=p.model.templateId;}
    textAt('#footer-count',detailCount(p.model.parts.length));renderStatus();
    updateTools();
  }
  function snapshot(){
    const {model,name,material,draft,sheet,sizingMode='outer'}=project();
    return {model,name,material,draft,sheet:sheet??DEFAULT_SHEET,...(model.templateId==='organizer'?{sizingMode}:{})};
  }
  function remember(){
    past.push(snapshot());if(past.length>50)past.shift();future.length=0;
  }
  function edit(patch){remember();editGroup=false;session.change(patch);render();}
  function restore(from,to){
    if(!from.length)return;editGroup=false;to.push(snapshot());session.change(from.pop());render();
  }
  function fitShelfSpacing(values){
    if(!values.shelfSpacing)return;
    const {min,max}=shelfSpacingRange(values,values.shelves);
    if(min<=max)values.shelfSpacing=Math.min(max,Math.max(min,values.shelfSpacing));
  }
  function inputParam(key,raw,keepSliders=false){
    if(!editGroup){remember();editGroup=true;}
    const p=project();const draft={...p.draft,[key]:raw};
    const {values,issues}=readDraft(p,draft);
    if(issues.length){
      // A valid prefix of an out-of-range edit must not replace the prior result.
      const model=key==='cellWidth'||key==='cellDepth'?past.at(-1).model:p.model;
      session.change({model,draft});
    }
    else session.change({model:generateProject(p.model.templateId,values,p.model.engineVersion),draft:null});
    render(true,keepSliders);
  }
  function selectPart(id){
    if(s.selected===id)return;s.selected=id;viewport.setSelected(id);drawing.setSelected(id);renderTree();renderInspector();
  }
  function setTool(tool){
    if(tool==='orbit'&&s.mode!=='model')return;
    s.tool=tool;viewport.setMode(tool);drawing.setTool(tool==='pan'?'pan':'select');updateTools();
  }
  function mode(value){
    s.mode=value;
    if(value!=='model')drawing.setMode(value);
    setTool(value==='model'?'orbit':'select');renderInspector();updateTools();
    renderStatus();
  }
  function renderStatus(){
    const message=!project().model.parts.length?'Добавьте первую панель':s.issues.length?'Черновик · проверьте параметры':s.mode==='layout'&&s.layoutError?'Уточните формат листа':'Студия готова к работе';
    textAt('#status',message);
  }
  function applyCamera(view,proj,style){
    if(view!=='custom')viewport.setView(view);
    viewport.setProjection(proj);viewport.setRenderStyle(style);s.projection=proj;s.style=style;updateTools();
  }
  function applySettings(dark,grid){
    s.dark=dark;s.grid=grid;document.body.classList.toggle('dark',dark);$('#canvas').classList.toggle('dotted',grid);
    setSetting('theme',dark?'dark':'light');setSetting('grid',grid?'yes':'no');
  }
  async function modelImage(){
    const host=$('#viewport');
    const hidden=host.hidden;
    if(hidden){host.hidden=false;host.style.visibility='hidden';}
    try{return await viewport.exportImage({assembled:true});}finally{if(hidden){host.hidden=true;host.style.visibility='';}}
  }
  function showDisassembly(spread){
    const percent=spread===0||spread===1?spread*100:Math.max(1,Math.min(99,Math.round(spread*100)));
    const slider=$('#disassembly'),value=percent+' %';
    slider.value=percent;
    slider.setAttribute('aria-valuetext',value);
    textAt('#disassembly-value',value);
  }
  function setDisassembly(percent,animate=false){
    s.disassembly=percent;
    const toggle=$('[data-action="exploded"]');
    toggle.classList.toggle('active',percent>0);
    toggle.setAttribute('aria-pressed',String(percent>0));
    viewport.setExploded(percent/100,{animate});
  }
  $('#disassembly').addEventListener('input',e=>setDisassembly(e.target.valueAsNumber));
  async function openProject(next){
    if(!next)throw new Error('Проект больше не доступен в библиотеке.');
    await session.open(next);setSetting('last',next.id);
    past.length=0;future.length=0;editGroup=false;s.selected=null;s.hidden.clear();s.sheetIndex=0;s.lidOpen=true;
    setDisassembly(0);viewport.setView('iso');viewport.fit();drawing.fit();
    if(dialogs.open())dialogs.close();$('#sidebar').classList.remove('open');
    render();mode('model');
  }
  const viewer=()=>s.mode==='model'?viewport:drawing;
  async function handleAction(name){
    if(name!=='menu')$('#sidebar').classList.remove('open');
    if(await dialogs.action(name))return;
    switch(name){
      case 'save': await session.flush();notify(store.mode==='memory'?store.warning:'Проект сохранён в этом браузере'); break;
      case 'undo':restore(past,future);break;
      case 'redo':restore(future,past);break;
      case 'update-hinged-lid': {
        const {model}=project();
        if(model.templateId==='hinged-box'){
          edit({model:generateProject(model.templateId,model.params)});
          $('#leaf-count').focus();
        }
        break;
      }
      case 'toggle-lid': {
        const {model}=project();
        s.lidOpen=!s.lidOpen;
        viewport.setModel(s.lidOpen?openHingedBox(model):model);
        renderInspector();
        $('[data-action="toggle-lid"]').focus();
        break;
      }
      case 'upgrade-lid-frame': {
        const {model}=project();
        if(model.templateId==='sliding-lid-box'){
          selectPart(null);
          edit({model:generateProject(model.templateId,model.params)});
        }
        break;
      }
      case 'upgrade-phone-joints': {
        const {model}=project();
        if(model.templateId==='phone-stand')edit({model:generateProject(model.templateId,model.params)});
        break;
      }
      case 'menu':$('#sidebar').classList.toggle('open');break;
      case 'studio':mode('model');break;
      case 'tree-toggle':s.collapsed=!s.collapsed;renderTree();break;
      case 'zoom-in':viewer().zoomBy(1.2);break;
      case 'zoom-out':viewer().zoomBy(1/1.2);break;
      case 'fit':viewer().fit();break;
      case 'dimensions':s.dimensions=!s.dimensions;viewport.setDimensions(s.dimensions);drawing.setDimensions(s.dimensions);updateTools();break;
      case 'exploded':setDisassembly(s.disassembly===0?100:0,true);break;
      case 'expand':document.body.classList.toggle('expanded');$('[data-action="expand"]').setAttribute('aria-pressed',String(document.body.classList.contains('expanded')));break;
    }
  }
  document.addEventListener('click',async event=>{
    const b=event.target.closest('button');if(!b||b.disabled)return;
    try{
      if(b.dataset.action)await handleAction(b.dataset.action);
      else if(b.dataset.template)await openProject(createProject(b.dataset.template));
      else if(b.dataset.openProject)await openProject(await store.get(b.dataset.openProject));
      else if(b.dataset.material){edit({material:b.dataset.material});dialogs.close();}
      else if(b.dataset.mode)mode(b.dataset.mode);
      else if(b.dataset.tool)setTool(b.dataset.tool);
      else if(b.dataset.part)selectPart(s.selected===b.dataset.part?null:b.dataset.part);
      else if(b.dataset.hide){const id=b.dataset.hide;if(s.hidden.has(id))s.hidden.delete(id);else s.hidden.add(id);viewport.setHidden(s.hidden);renderTree();}
      else if(b.dataset.page){s.sheetIndex=Math.max(0,Math.min(s.layout.sheets.length-1,s.sheetIndex+Number(b.dataset.page)));drawing.setSheet(s.sheetIndex);updateTools();}
      else if(b.dataset.step){
        const {model,draft}=project();
        const pendingCount=numeric(draft?.dividers);
        const count=Number.isInteger(pendingCount)?pendingCount:model.params.dividers;
        editGroup=false;inputParam('dividers',String(count+Number(b.dataset.step)));editGroup=false;
        const step=$('[data-step="'+b.dataset.step+'"]');
        (step?.disabled?$('[data-step="'+(-Number(b.dataset.step))+'"]'):step)?.focus({preventScroll:true});
      }
    }catch(err){if(dialogs.open())dialogs.error(err.message);else notify(err.message);}
  });
  $('#fields').addEventListener('change',e=>{
    if(e.target.id==='organizer-sizing'){
      edit({sizingMode:e.target.value,draft:null});
      $('#organizer-sizing').focus({preventScroll:true});
      return;
    }
    if(e.target.id==='leaf-count'){
      const {model}=project();
      edit({model:generateProject(model.templateId,{...model.params,leaves:Number(e.target.value)})});
      $('#leaf-count').focus();
      return;
    }
    if(e.target.id!=='shelf-count')return;
    const {model}=project();
    const {values}=readDraft();
    values.shelves=Number(e.target.value);
    fitShelfSpacing(values);
    const issues=validateParams(model.templateId,values,SHELF_SPACING_ENGINE_VERSION);
    if(issues.length){
      renderInspector();
      $('#shelf-count').focus();
      notify(issues[0].message);
    }else{
      edit({model:generateProject(model.templateId,values,SHELF_SPACING_ENGINE_VERSION),draft:null});
      $('#shelf-count').focus();
    }
  });
  $('#fields').addEventListener('input',e=>{
    if(e.target.id==='shelf-spacing'){
      const p=project();
      const shelves=p.model.parts.filter(part=>part.id.startsWith('shelf-')).length;
      const model=generateProject('display-shelf',{...p.model.params,shelves,shelfSpacing:Number(e.target.value)});
      if(!editGroup){remember();editGroup=true;}
      session.change({model});
      render(false,'shelf');
      return;
    }
    const {field,dimension}=e.target.dataset;
    if(field)inputParam(field,e.target.value);
    if(dimension)inputParam(dimension,e.target.value,true);
  });
  $('#fields').addEventListener('change',e=>{
    const {dimension}=e.target.dataset;
    if(dimension||e.target.id==='shelf-spacing')editGroup=false;
  });
  document.addEventListener('pointerdown',e=>{if(e.target.dataset.dimension||e.target.id==='shelf-spacing'||e.target!==document.activeElement)editGroup=false;});
  document.addEventListener('keydown',e=>{
    if(e.key==='Tab'||e.key==='Enter')editGroup=false;
    if(dialogs.open()||e.isComposing)return;
    const cmd=e.ctrlKey||e.metaKey, typing=e.target.matches('input,textarea,select');
    const code=e.code;
    let action;
    if(cmd&&code==='KeyS')action='save';
    else if(cmd&&code==='KeyZ')action=e.shiftKey?'redo':'undo';
    else if(cmd&&code==='KeyY')action='redo';
    else if(!cmd&&!typing&&!e.altKey){
      if(code==='KeyF')action='fit';
      const tool={KeyV:'select',KeyR:'orbit',KeyH:'pan'}[code];if(tool){e.preventDefault();setTool(tool);}
      if(e.key==='Escape'){$('#sidebar').classList.remove('open');document.body.classList.remove('expanded');selectPart(null);}
    }
    if(action){e.preventDefault();handleAction(action).catch(err=>notify(err.message));}
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)session.flush().catch(()=>{});});
  window.addEventListener('beforeunload',e=>{if(session.dirty){session.flush().catch(()=>{});e.preventDefault();e.returnValue='';}});
  applySettings(s.dark,s.grid);setDisassembly(0);viewport.setDimensions(s.dimensions);drawing.setDimensions(s.dimensions);
  setSaveStatus({dirty:session.dirty});render();setSetting('last',initial.id);
  if(store.warning)notify(store.warning);
  if(location.hash==='#catalog') await handleAction('catalog');
}
start().catch(error=>{textAt('#status','Ошибка запуска');textAt('#project-name','Не удалось открыть студию');notify(error.message);console.error(error);});
