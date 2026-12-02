import {generateProject,openHingedBox,organizerCellSize,organizerOuterSize,validateParams,layoutParts,validateLayout,SHELF_SPACING_ENGINE_VERSION,shelfSpacingRange} from '../geometry/engine.js';
import {createViewport} from './viewport.js';
import {createDrawing} from './drawing.js';
import {createProject,openProjectStore,DEFAULT_SHEET} from './projects.js';
import {createSession} from './session.js';
import {icon,mountIcons} from './icons.js';
import {$,number,detailCount,inspector,treeMarkup,templateCards,CATALOG_TEMPLATES} from './panels.js';
import {installDialogs} from './dialogs.js';
import {buildPanelModel,jointPanels,openPanelLid,panelBox,panelPairKey} from '../geometry/panels.js';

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
    dark:getSetting('theme','light')==='dark',grid:getSetting('grid','yes')==='yes',dimensions:true,disassembly:0,disassemblyMode:'classic',lidOpen:true,panelLidOpen:false,
    hidden:new Set(),collapsed:false,modelZoom:100,drawingZoom:100,issues:[],layout:null,layoutError:'',sheetIndex:0,snap:null};
  let renderedModel,renderedSheet,renderedKerf,renderedTemplate,editGroup=false;
  let copiedPanel=null;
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
  const displayModel=model=>model.templateId==='free'?(s.panelLidOpen?openPanelLid(model):model):
    (s.lidOpen?openHingedBox(model):model);
  const viewport=createViewport($('#viewport'),{onSelect:selectPart,onZoom:p=>{s.modelZoom=p;updateTools();},
    onCameraChange:view=>{s.view=view;updateTools();},onSpread:showDisassembly,
    onPanelMove:model=>edit({model}),onPanelFeedback:showPanelFeedback});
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
    $('#panel-feedback').hidden=!three||!$('#panel-feedback-text').textContent;
    $('#viewport').hidden=!three;$('#drawing').hidden=three;$('#orientation').hidden=!three;
    $('[data-action="camera"]').hidden=!three;
    textAt('#zoom',(three?s.modelZoom:s.drawingZoom)+'%');
    for(const b of document.querySelectorAll('[data-mode]')){const active=b.dataset.mode===s.mode;b.classList.toggle('active',active);b.setAttribute('aria-selected',String(active));}
    for(const b of document.querySelectorAll('[data-tool]')){const active=b.dataset.tool===s.tool;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));b.disabled=b.dataset.tool==='orbit'&&!three;}
    $('[data-action="exploded"]').disabled=!three;
    $('[data-action="exploded-flat"]').disabled=!three;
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
  function showPanelFeedback(result){
    const pair=result?.highlight?.pair;
    s.snap=pair && result.phase==='end'?pair:null;
    const button=$('[data-action="snapped-joint"]');
    button.hidden=!s.snap;
    if(s.snap){
      const key=panelPairKey(pair.tab,pair.slot);
      const exists=project().model.source.joints.some(joint=>!Array.isArray(joint)&&panelPairKey(...jointPanels(joint))===key);
      button.textContent=exists?'Изменить стык':'Создать стык';
    }
    const name=id=>project().model.parts.find(part=>part.id===id)?.name;
    const message=result?.error || (result?.highlight?.resizeSnap?'Размер привязан к грани · '+name(result.highlight.resizeSnap):pair
      ? 'Контакт · '+name(pair.tab)+' / '+name(pair.slot)+(result.highlight.aligned?' · Кромки выровнены':'')
      : result?.phase==='drag'?(result.field?'Изменение размера':'Перенос панели')+' · Esc отменяет':'');
    textAt('#panel-feedback-text',message);
    $('#panel-feedback').classList.toggle('invalid',!!result?.error);
    $('#panel-feedback').hidden=s.mode!=='model'||!message;
  }
  function numeric(raw){
    if(typeof raw==='number')return raw;
    if(typeof raw!=='string'||!/^\d+(?:[.,]\d+)?$/.test(raw.trim()))return NaN;
    return Number(raw.trim().replace(',','.'));
  }
  function readDraft(p=project(),draft=p.draft){
    const rawKerf=draft?.kerf?.trim();
    const kerf=rawKerf===undefined?p.kerf??0:numeric(/^[.,]/.test(rawKerf)?'0'+rawKerf:rawKerf);
    const kerfIssues=Number.isFinite(kerf)&&kerf>=0?[]:[{field:'kerf',message:'Введите неотрицательную ширину реза, например 0,15.'}];
    if (p.model.templateId==='free') {
      const issues=p.model.parts.length?kerfIssues:[...kerfIssues,{field:'parts',message:'Добавьте первую панель.'}];
      const panelThickness=draft?.panelThickness===undefined?p.panelThickness??null:numeric(draft.panelThickness);
      if(panelThickness!==null && !(panelThickness>=1 && panelThickness<=25)){
        issues.push({field:'panelThickness',message:'Введите толщину листа от 1 до 25 мм.'});
      }
      return {issues,kerf,panelThickness};
    }
    const cellMode=p.sizingMode==='cell';
    const values={...p.model.params,...(cellMode?organizerCellSize(p.model):{})};
    for(const [k,value] of Object.entries(draft??{}))if(k!=='kerf')values[k]=numeric(value);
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
    return {values,issues:[...issues,...kerfIssues],kerf};
  }
  function render(preserveInput=false,keepSliders=false){
    const p=project();
    const needModel=renderedModel!==p.model;
    const sheet=p.sheet??DEFAULT_SHEET;
    ({values:s.values,issues:s.issues}=readDraft());
    const kerf=p.kerf??0;
    if(needModel||renderedSheet!==sheet||renderedKerf!==kerf){
      if (!p.model.parts.length) {s.layout=null;s.layoutError='Добавьте первую панель для раскладки.';}
      else try{
        s.layout=layoutParts(p.model,{...sheet,kerf});
        const problem=kerf>0?validateLayout(p.model,s.layout)[0]:null;
        if(problem)throw new Error(problem.message);
        s.layoutError='';
      }catch(err){s.layout=null;s.layoutError=err.message;}
      s.sheetIndex=Math.min(s.sheetIndex,Math.max(0,(s.layout?.sheets.length??1)-1));
      if(!p.model.parts.some(part=>part.id===s.selected))s.selected=null;
      s.hidden=new Set([...s.hidden].filter(id=>p.model.parts.some(part=>part.id===id)));
      viewport.setModel(displayModel(p.model));drawing.setModel(p.model);drawing.setLayout(s.layout);drawing.setSheet(s.sheetIndex);
      renderedModel=p.model;renderedSheet=sheet;renderedKerf=kerf;
    }
    viewport.setHidden(s.hidden);viewport.setSelected(s.selected);drawing.setSelected(s.selected);
    renderNames();renderTree();renderInspector(preserveInput,keepSliders);
    if(renderedTemplate!==p.model.templateId){templateCards($('#templates'),CATALOG_TEMPLATES,p.model.templateId);renderedTemplate=p.model.templateId;}
    textAt('#footer-count',detailCount(p.model.parts.length));renderStatus();
    updateTools();
  }
  function snapshot(){
    const {model,name,material,draft,sheet,kerf=0,sizingMode='outer'}=project();
    return {model,name,material,draft,kerf,...(model.templateId==='free'?{panelThickness:project().panelThickness??null}:{}),sheet:sheet??DEFAULT_SHEET,...(model.templateId==='organizer'?{sizingMode}:{})};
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
    const {values,issues,kerf,panelThickness}=readDraft(p,draft);
    if(issues.some(issue=>issue.field!=='parts')){
      // A valid prefix of an out-of-range edit must not replace the prior result.
      const model=key==='cellWidth'||key==='cellDepth'?past.at(-1).model:p.model;
      session.change({model,draft});
    }
    else if(p.model.templateId==='free'){
      session.change({draft:null,kerf,panelThickness});
    }
    else {
      const model=Object.keys(draft).every(key=>key==='kerf')?p.model:generateProject(p.model.templateId,values,p.model.engineVersion);
      session.change({model,draft:null,kerf});
    }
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
    const message=!project().model.parts.length?'Добавьте первую панель':s.issues.length?'Черновик · проверьте параметры':s.layoutError&&(s.mode==='layout'||project().kerf>0)?'Проверьте параметры раскроя':'Студия готова к работе';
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
  function setDisassembly(percent,animate=false,mode=s.disassemblyMode){
    s.disassembly=percent;
    s.disassemblyMode=mode;
    for(const button of document.querySelectorAll('[data-disassembly-mode]')){
      const active=percent>0 && button.dataset.disassemblyMode===mode;
      button.classList.toggle('active',active);
      button.setAttribute('aria-pressed',String(active));
    }
    viewport.setExploded(percent/100,{animate,mode});
  }
  $('#disassembly').addEventListener('input',e=>setDisassembly(e.target.valueAsNumber));
  async function openProject(next){
    if(!next)throw new Error('Проект больше не доступен в библиотеке.');
    await session.open(next);setSetting('last',next.id);
    past.length=0;future.length=0;editGroup=false;s.selected=null;s.hidden.clear();s.sheetIndex=0;s.lidOpen=true;s.panelLidOpen=false;
    setDisassembly(0,false,$('[data-action="exploded-flat"]').hidden?'classic':'flat');viewport.setView('iso');viewport.fit();drawing.fit();
    if(dialogs.open())dialogs.close();$('#sidebar').classList.remove('open');
    render();mode('model');
  }
  const viewer=()=>s.mode==='model'?viewport:drawing;
  async function handleAction(name){
    if(name==='rose'){
      const {openRose}=await import('./rose.js');
      if(dialogs.open())dialogs.close();
      return openRose();
    }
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
        if(model.templateId==='free')s.panelLidOpen=!s.panelLidOpen;
        else s.lidOpen=!s.lidOpen;
        viewport.setModel(displayModel(model));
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
      case 'upgrade-gift-bag': {
        const {model}=project();
        if(model.templateId==='gift-bag')edit({model:generateProject(model.templateId,model.params)});
        break;
      }
      case 'menu':$('#sidebar').classList.toggle('open');break;
      case 'studio':mode('model');break;
      case 'tree-toggle':s.collapsed=!s.collapsed;renderTree();break;
      case 'zoom-in':viewer().zoomBy(1.2);break;
      case 'zoom-out':viewer().zoomBy(1/1.2);break;
      case 'fit':viewer().fit();break;
      case 'dimensions':s.dimensions=!s.dimensions;viewport.setDimensions(s.dimensions);drawing.setDimensions(s.dimensions);updateTools();break;
      case 'exploded':
      case 'exploded-flat':{
        const mode=name==='exploded'?'classic':'flat';
        setDisassembly(s.disassembly>0 && s.disassemblyMode===mode?0:100,true,mode);break;
      }
      case 'expand':document.body.classList.toggle('expanded');$('[data-action="expand"]').setAttribute('aria-pressed',String(document.body.classList.contains('expanded')));break;
    }
  }
  document.addEventListener('click',async event=>{
    const b=event.target.closest('button');if(!b||b.disabled)return;
    try{
      if(b.dataset.action)await handleAction(b.dataset.action);
      else if(b.dataset.template)await openProject(createProject(b.dataset.template));
      else if(b.dataset.openProject)await openProject(await store.get(b.dataset.openProject));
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
  function pastePanel(model) {
    const {panels}=model.source;
    let sequence=panels.length+1;
    while (panels.some(panel=>panel.id==='panel-'+sequence)) sequence++;
    const id='panel-'+sequence;
    const copy={...copiedPanel,id,name:copiedPanel.name.slice(0,92)+' (копия)'};
    const box=panelBox(copy), occupied=panels.map(panelBox);
    let error;
    for (const [axis,key] of ['x','y','z'].entries()) {
      const end=Math.max(box.min[axis],...occupied.map(other=>other.max[axis]));
      const start=Math.min(box.max[axis],...occupied.map(other=>other.min[axis]));
      for (const position of [end+8,start-(box.max[axis]-box.min[axis])-8]) {
        if (position<-5000 || position>5000) continue;
        let updated;
        try {
          updated=buildPanelModel({...model.source,panels:[...panels,{...copy,[key]:position}]},model.engineVersion);
        } catch (failure) {
          error=failure;
          continue;
        }
        edit({model:updated});
        selectPart(id);
        return;
      }
    }
    throw error??new Error('Рядом со сборкой нет места для копии панели.');
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Tab'||e.key==='Enter')editGroup=false;
    if(dialogs.open()||e.isComposing)return;
    const cmd=e.ctrlKey||e.metaKey, typing=e.target.matches('input,textarea,select')||e.target.isContentEditable;
    const code=e.code;
    const {model}=project();
    if (cmd&&!typing&&!e.altKey&&!e.shiftKey&&model.templateId==='free'&&s.mode!=='layout') {
      if (code==='KeyC'&&window.getSelection()?.isCollapsed) {
        const panel=model.source.panels.find(panel=>panel.id===s.selected);
        if (panel) {
          e.preventDefault();
          copiedPanel={...panel};
          notify('Панель скопирована.');
          return;
        }
      }
      if (code==='KeyV'&&copiedPanel) {
        e.preventDefault();
        if (!e.repeat) {
          try {pastePanel(model);} catch (error) {notify(error.message);}
        }
        return;
      }
    }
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
