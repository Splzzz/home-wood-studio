import {ADJUSTABLE_HINGES_VERSION,buildPanelModel,BODY_LID_VERSION,CLEARANCE_HINGES_VERSION,CORNER_PANEL_VERSION,EDGE_PANEL_VERSION,INSERTED_RAIL_PANEL_VERSION,LID_MECHANISMS_VERSION,LID_PANEL_VERSION,MIRRORED_HINGES_VERSION,SLOTTED_BODY_LID_VERSION,cornerSide,edgeContact,jointContacts,jointPanels,keepContactMarks,panelPairKey,thicknessAxis} from '../geometry/panels.js';
import {$,escapeHTML as esc} from './panels.js';
import {createViewport} from './viewport.js';
import {contourPath} from './drawing.js';
import {connectPanelJoints} from '../geometry/panels.js';

const dimensions=[['width','Ширина панели',1,2400],['height','Вторая сторона',1,2400],['thickness','Толщина',1,25]];
const coordinates=['x','y','z'].map(key=>[key,key.toUpperCase(),-5000,5000]);
const planeNames={XY:'XY · горизонтальная',XZ:'XZ · фронтальная',YZ:'YZ · боковая'};
const bodyLidVersions=[BODY_LID_VERSION,SLOTTED_BODY_LID_VERSION,ADJUSTABLE_HINGES_VERSION,MIRRORED_HINGES_VERSION,CLEARANCE_HINGES_VERSION,INSERTED_RAIL_PANEL_VERSION];

export function showLidEditor({ctx,open,close,error}) {
  const {model}=ctx.project();
  const {panels,joints,lid}=model.source;
  const type=lid?.type??'hinged';
  open('lid',lid?'Изменить крышку':'Добавить крышку','<form id="lid-form">'+
    '<label class="formlabel">Тип крышки<select id="lid-type">'+
    '<option value="hinged">Откидная</option><option value="sliding"'+(type==='sliding'?' selected':'')+'>Сдвижная</option></select></label>'+
    '<label class="formlabel">Крепление<select id="lid-mount"></select></label>'+
    '<div class="joint-measures"><label class="formlabel">Толщина, мм<input id="lid-thickness" type="number" required min="1" max="25" step="any" value="'+
    (lid?.thickness??model.params.thickness??4)+'"></label>'+
    '<label class="formlabel" id="lid-count-field">Число створок<input id="lid-count" type="number" required min="1" max="8" step="1" value="'+
    (lid?.count??1)+'"></label></div>'+
    '<p class="section-subtle" id="lid-note"></p>'+
    '<section id="lid-position" hidden aria-label="Положение створок">'+
    '<p class="section-subtle">Смещение от автоматического положения. Плюс — вправо, минус — влево.</p>'+
    '<div class="joint-measures" id="lid-offsets"></div></section><div class="dialog-actions">'+
    (lid?'<button type="button" class="button" id="lid-remove">Убрать крышку</button>':'')+
    '<button type="submit" class="button primary">Применить</button></div></form>');
  const input=$('#lid-type'), mount=$('#lid-mount'), count=$('#lid-count');
  const position=$('#lid-position'), offsetFields=$('#lid-offsets');
  const offsets=(lid?.offsets??[]).map(String);
  function updatePositions() {
    for(const [i,field] of Array.from(offsetFields.querySelectorAll('input')).entries())offsets[i]=field.value;
    position.hidden=mount.value!=='body-pivots';
    const size=count.validity.valid&&!position.hidden?count.valueAsNumber:0;
    offsetFields.innerHTML=Array.from({length:size},(_,i)=>
      '<label class="formlabel">Створка '+(i+1)+', мм<input aria-label="Смещение створки '+(i+1)+'" type="number" min="-2400" max="2400" step="any" value="'+
      esc(offsets[i]??'0')+'"></label>').join('');
  }
  const mountByType={hinged:'body-pivots',sliding:'body-frame'};
  if(bodyLidVersions.includes(model.engineVersion) && lid && lid.mount!=='frame')mountByType[type]=lid.mount;
  function updateNote() {
    mountByType[input.value]=mount.value;
    $('#lid-note').textContent=({
      pivots:'Створки открываются вбок. Опоры с круглыми отверстиями крепятся снаружи к передней и задней стенкам.',
      'body-pivots':'Проушины с отверстиями вырезаются вместе с передней и задней стенками. Створки открываются вбок.',
      'body-frame':'Вставьте зубцы нижних направляющих в три сквозных паза каждой боковины изнутри. Крышка лежит на направляющих, рамка садится на верхние шипы стенок.',
    })[mount.value]??(input.value==='hinged'?'Створки открываются назад. Отверстия размечаются по выбранным накладным петлям.':
      'Крышка выдвигается вперёд по накладным направляющим с верхними планками.');
    updatePositions();
  }
  function updateType() {
    const hinged=input.value==='hinged';
    mount.innerHTML=hinged?'<option value="body-pivots">Проушины в стенках (без клея)</option>'+
      '<option value="pivots">Накладные опоры (под клей)</option><option value="external">Накладные петли</option>':
      '<option value="body-frame">Вставные направляющие и рамка</option>'+
      '<option value="external">Накладные планки (под клей)</option>';
    mount.value=mountByType[input.value];
    count.disabled=$('#lid-count-field').hidden=!hinged;
    updateNote();
  }
  input.onchange=updateType;
  mount.onchange=updateNote;
  count.oninput=updatePositions;
  updateType();
  function apply(next) {
    try {
      const source={panels,joints,...(next?{lid:next}:{})};
      ctx.edit({model:buildPanelModel(source,source.lid?.mount==='body-frame'?INSERTED_RAIL_PANEL_VERSION:CLEARANCE_HINGES_VERSION)});
      if (next) ctx.selectPart('case-lid');
      close();
      $('[data-action="edit-lid"]')?.focus();
    } catch (err) {error(err.message);}
  }
  $('#lid-form').onsubmit=event=>{
    event.preventDefault();
    const next={type:input.value,thickness:$('#lid-thickness').valueAsNumber,mount:mount.value,count:count.disabled?1:count.valueAsNumber};
    if(mount.value==='body-pivots')next.offsets=Array.from(offsetFields.querySelectorAll('input'),field=>field.valueAsNumber||0);
    apply(next);
  };
  if (lid) $('#lid-remove').onclick=()=>apply(null);
}

export function showPanelEditor({ctx,open,close,error},editSelected) {
  const {model}=ctx.project(), {panels,joints}=model.source;
  const current=editSelected?panels.find(p=>p.id===ctx.state().selected):null;
  if (editSelected && !current) throw new Error('Выберите панель в дереве, на чертеже или в 3D.');
  let sequence=panels.length+1;
  while (panels.some(p=>p.id==='panel-'+sequence)) sequence++;
  const endX=Math.max(0,...panels.map(p=>p.x+(p.plane==='YZ'?p.thickness:p.width)));
  const panel=current??{id:'panel-'+sequence,name:'Панель '+sequence,width:120,height:80,thickness:ctx.project().panelThickness??model.params.thickness??4,plane:'XY',x:Math.min(5000,endX),y:0,z:0};
  const others=panels.filter(p=>p!==current);
  function fields(schema) {
    return schema.map(([key,title,min,max])=>'<label class="formlabel">'+title+', мм<input id="panel-'+key+'" type="number" required min="'+min+'" max="'+max+'" step="any" value="'+panel[key]+'"></label>').join('');
  }
  open('panel',current?'Изменить панель':'Добавить панель','<form id="panel-form">'+
    '<label class="formlabel">Название<input id="panel-name" required maxlength="100" value="'+esc(panel.name)+'"></label>'+
    '<div class="panel-measures">'+fields(dimensions)+'</div>'+
    '<label class="formlabel">Плоскость панели<select id="panel-plane">'+Object.entries(planeNames).map(([id,label])=>'<option value="'+id+'" '+(panel.plane===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    '<p class="section-subtle">Координаты нижнего угла сборочного габарита панели</p><div class="panel-measures">'+fields(coordinates)+'</div>'+
    '<div class="dialog-actions">'+(current?'<button type="button" class="button" id="panel-remove">Удалить панель</button>':'')+'<button type="submit" class="button primary">Применить</button></div></form>');
  const form=$('#panel-form');
  function apply(panels,joints,selected) {
    try {
      const updated=buildPanelModel({...model.source,panels,joints:keepContactMarks(panels,joints)},model.engineVersion);
      ctx.edit({model:updated});
      ctx.selectPart(selected);
      close();
  } catch (err) {error(err.message);}
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const next={...panel,name:$('#panel-name').value.trim(),plane:$('#panel-plane').value};
    for (const [key] of [...dimensions,...coordinates]) next[key]=$('#panel-'+key).valueAsNumber;
    apply(current?panels.map(p=>p===current?next:p):[...panels,next],joints,panel.id);
  };
  if (current) $('#panel-remove').onclick=()=>apply(others,joints.filter(joint=>!jointPanels(joint).includes(panel.id)),null);
}

export function showJointEditor({ctx,open,close},action) {
  const project=ctx.project();
  const {panels,joints}=project.model.source;
  const {selected,snap}=ctx.state();
  const snapped=action==='snapped-joint';
  const snapKey=snapped&&snap?panelPairKey(snap.tab,snap.slot):null;
  const spec=new Map(joints.filter(joint=>!Array.isArray(joint)).map(joint=>[panelPairKey(...jointPanels(joint)),joint]));
  const editing=snapped?spec.has(snapKey):action==='edit-joint';
  const pairs=new Map(jointContacts(panels).map(pair=>[panelPairKey(pair.tab,pair.slot),pair])
    .filter(([key])=>spec.has(key)===editing));
  if (!pairs.size) throw new Error('Для стыка совместите торец одной панели с пластью другой.');
  const preferred=pairs.has(snapKey)?snapKey:[...pairs].find(([,pair])=>[pair.tab,pair.slot].includes(selected))?.[0];
  const byId=new Map(panels.map(panel=>[panel.id,panel]));
  const label=id=>esc(byId.get(id).name);
  open('joint',editing?'Изменить стык':'Создать стык','<form id="joint-form" novalidate>'+
    '<label class="formlabel"><span id="joint-type">Пара панелей</span><select id="joint-pair">'+[...pairs].map(([key,{tab,slot}])=>
      '<option value="'+key+'">'+label(tab)+' / '+label(slot)+'</option>').join('')+'</select></label>'+
    '<label class="formlabel">Деталь с шипами<select id="joint-tab"></select></label>'+
    '<div class="joint-measures"><label class="formlabel">Количество шипов<input id="joint-count" type="number" min="1" max="20" step="1" required></label>'+
    '<label class="formlabel">Ширина шипа, мм<input id="joint-width" type="number" min="0.1" max="2400" step="any" required></label></div>'+
    '<p id="joint-error" class="field-error" role="status" hidden></p>'+
    '<p id="joint-auto-status" class="dialog-description" role="status" hidden></p>'+
    '<section id="joint-preview" aria-label="Предпросмотр стыка"><h3>Сборка</h3><div id="joint-model" class="dotted"></div>'+
    '<div id="joint-drawings"></div></section>'+
    '<div class="dialog-actions">'+(editing?'<button type="button" class="button" id="joint-remove">Удалить стык</button>':'')+
    (editing?'':'<button type="button" id="joint-connect-all" class="button">Соединить все стыки</button>')+
    '<button type="submit" id="joint-apply" class="button primary">Применить</button></div></form>',true);
  const form=$('#joint-form'), pairInput=$('#joint-pair'), tabInput=$('#joint-tab');
  const dialog=form.closest('dialog');
  const countInput=$('#joint-count'), widthInput=$('#joint-width');
  const preview=$('#joint-preview'), drawings=$('#joint-drawings'), message=$('#joint-error'), apply=$('#joint-apply');
  const viewport=createViewport($('#joint-model'));
  viewport.zoomBy(1.35);
  let candidate=null;
  let active=true;
  let connecting=false;
  const autoStatus=$('#joint-auto-status');

  function getModel(joint) {
    const key=pairInput.value;
    const current=joints.find(entry=>panelPairKey(...jointPanels(entry))===key);
    const updated=joints.flatMap(entry=>entry===current?(joint?[joint]:[]):[entry]);
    if (!current && joint) updated.push(joint);
    const version=[LID_PANEL_VERSION,LID_MECHANISMS_VERSION,...bodyLidVersions].includes(project.model.engineVersion)?project.model.engineVersion:
      updated.some(entry=>entry.type==='edge-teeth')?EDGE_PANEL_VERSION:
      updated.some(entry=>entry.type==='corner-teeth')?CORNER_PANEL_VERSION:undefined;
    return buildPanelModel({...project.model.source,joints:updated},version);
  }

  function update() {
    autoStatus.hidden=true;
    const pair=pairs.get(pairInput.value);
    candidate=null;
    try {
      if (!pair.edge && tabInput.value!==pair.tab) {
        throw new Error('Деталь «'+byId.get(tabInput.value).name+'»: шипы должны выходить из торца, который прилегает к пласти второй детали.');
      }
      const tab=tabInput.value,slot=tab===pair.tab?pair.slot:pair.tab;
      const contact=pair.edge?edgeContact(byId.get(tab),byId.get(slot)):pair;
      const {axis,side}=contact;
      const edgeSide=pair.edge?contact.edgeSide:cornerSide(byId.get(tab),byId.get(slot));
      const type=pair.edge?'edge-teeth':edgeSide?'corner-teeth':'through-tabs';
      candidate=getModel({type,tab,slot,axis,side,count:countInput.valueAsNumber,width:widthInput.valueAsNumber,
        ...(edgeSide?{edgeSide}:{})});
      message.textContent='';message.hidden=true;
      viewport.setModel(candidate);viewport.setSelected(tab);
      drawings.innerHTML=[tab,slot].map(id=>{
        const part=candidate.parts.find(p=>p.id===id);
        const pad=Math.max(part.width,part.height)*.06;
        const title=label(id)+' · '+(pair.edge?'Зубцы по общей кромке':edgeSide?(id===tab?'Угловые зубцы':'Ответные вырезы'):(id===tab?'Шипы':'Сквозные пазы'));
        return '<figure><figcaption>'+title+'</figcaption><svg role="img" aria-label="'+title+
          '" viewBox="'+[-pad,-pad,part.width+2*pad,part.height+2*pad].join(' ')+
          '"><path fill-rule="evenodd" vector-effect="non-scaling-stroke" d="'+contourPath(part)+'"/></svg></figure>';
      }).join('');
    } catch (err) {
      message.hidden=false;message.textContent=err.message;
    }
    apply.disabled=!candidate;
    preview.hidden=!candidate;
  }

  function setPair() {
    const {tab,slot,axis,side,area}=pairs.get(pairInput.value);
    const existing=spec.get(pairInput.value);
    const edge=pairs.get(pairInput.value).edge;
    $('#joint-type').textContent=edge?'Пара панелей · зубцы по общей кромке':
      cornerSide(byId.get(tab),byId.get(slot))?'Пара панелей · угловые зубцы':'Пара панелей · шипы в сквозные пазы';
    const along=[0,1,2].find(i=>i!==axis && i!==thicknessAxis(byId.get(tab)));
    tabInput.innerHTML=[tab,slot].map(id=>'<option value="'+id+'">'+label(id)+'</option>').join('');
    if (existing) tabInput.value=existing.tab;
    countInput.value=existing?.count??2;
    widthInput.value=existing?.width??Math.max(.1,Math.min(12,Math.floor((area.max[along]-area.min[along])*25)/100));
    viewport.setRotation(axis===0?side*43:axis===1&&side===1?145:29,axis===2?side*38:26);
    update();
  }
  pairInput.onchange=setPair;
  tabInput.onchange=update;
  countInput.oninput=widthInput.oninput=update;
  form.onsubmit=event=>{
    event.preventDefault();
    if (!connecting && candidate) {ctx.edit({model:candidate});close();}
  };
  if (!editing) $('#joint-connect-all').onclick=async()=>{
    connecting=true;
    const controls=[...form.elements].filter(control=>!control.disabled);
    controls.forEach(control=>control.disabled=true);
    autoStatus.textContent='Подбираем стыки…';autoStatus.hidden=false;
    try {
      const model=await connectPanelJoints(project.model,()=>active && dialog.open);
      if (active && dialog.open && model) {ctx.edit({model});close();}
    } catch (err) {
      if (active) autoStatus.textContent=err.message;
    } finally {
      connecting=false;
      if (active) controls.forEach(control=>control.disabled=false);
    }
  };
  if (editing) $('#joint-remove').onclick=()=>{
    try {ctx.edit({model:getModel(null)});close();}
    catch (err) {message.hidden=false;message.textContent=err.message;}
  };
  if (preferred) pairInput.value=preferred;
  setPair();
  return ()=>{active=false;viewport.destroy();};
}
