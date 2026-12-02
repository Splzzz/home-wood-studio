import {DIMENSION_LIMITS, FOUR_SHELF_ENGINE_VERSION, FRAMED_LID_ENGINE_VERSION, INSERTED_RAIL_ENGINE_VERSION, JOINED_PHONE_ENGINE_VERSION, HINGED_BOX_ENGINE_VERSION, LEGACY_HINGED_BOX_ENGINE_VERSION, STRAIGHT_SEAM_ENGINE_VERSION, SLOTTED_LID_ENGINE_VERSION, SHELF_COUNT, organizerCellSize, shelfSpacingRange, TEMPLATES, generateProject} from '../geometry/engine.js';
import {icon} from './icons.js';
import {LEGACY_GIFT_BAG_ENGINE_VERSION} from '../geometry/engine.js';
import {renderThumbnail} from './viewport.js';
import {jointContacts,jointPanels,panelInterior,panelPairKey} from '../geometry/panels.js';

export const $ = (selector, root=document) => root.querySelector(selector);
export const escapeHTML = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const number = value => Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2});
export const kerfNumber = value => value.toLocaleString('ru-RU',{useGrouping:false,maximumFractionDigits:32});
export const materials = {
  birch:['Берёзовая фанера','Слоистая древесина'], oak:['Дуб','Массив древесины'],
  walnut:['Орех','Массив древесины'], mdf:['МДФ','Древесная плита'],
  cardboard:['Картон','Листовой картон'], acrylic:['Акрил','Листовой пластик'],
};
const shortNames = {'organizer':'Органайзер','open-box':'Открытый короб','lidded-box':'Шкатулка','hinged-box':'Откидная шкатулка','tray':'Поднос','pencil-cup':'Карандашница',
  'sliding-lid-box':'Сдвижная крышка','phone-stand':'Подставка','display-shelf':'Витрина','gift-bag':'Подарочная сумка','drawer-cabinet':'Мини-комод'};
export function detailCount(n) {
  const last=n%10, teen=n%100;
  const unit=teen>=11 && teen<=14 ? 'деталей' : last===1 ? 'деталь' : last>=2 && last<=4 ? 'детали' : 'деталей';
  return n+' '+unit;
}
const previews = new Map();
import roseThumb from './rose-thumb.js';
export const roseCard={id:'rose',name:'Роза ветров',description:'Домик-конструктор · 75 деталей · фанера 3 мм'};
export function templateCards(host, templates, active, descriptions=false) {
  host.replaceChildren();
  for(const item of descriptions?templates:[...templates,roseCard]){
    const button=document.createElement('button');
    if(item.id==='rose'){
      button.className='template-card';button.dataset.action='rose';
      button.innerHTML='<img style="width:100%;height:82px;object-fit:contain" alt="" src="'+roseThumb+'"><span class="card-label">Роза ветров</span>'+(descriptions?'<small>'+item.description+'</small>':'');
      host.append(button);continue;
    }
    button.className='template-card'+(item.id===active?' active':'');
    button.dataset.template=item.id;
    button.title='Создать проект — '+item.name;
    button.innerHTML='<canvas width="160" height="82" aria-hidden="true"></canvas><span class="card-label">'+escapeHTML(descriptions?item.name:shortNames[item.id])+'</span>'+
      (descriptions?'<small>'+escapeHTML(item.description)+'</small>':'')+
      (item.id===active?'<span class="mini-check">'+icon('check')+'</span>':'');
    host.append(button);
    if(!previews.has(item.id)){
      const original=document.createElement('canvas'); original.width=160;original.height=82;
      renderThumbnail(original,generateProject(item.id));
      previews.set(item.id,original);
    }
    $('canvas',button).getContext('2d').drawImage(previews.get(item.id),0,0);
  }
}
export function treeMarkup(project,selected,hidden,collapsed) {
  const name=shortNames[project.model.templateId] || project.name;
  const root='<button class="sideroot" data-action="tree-toggle" aria-expanded="'+!collapsed+'">'+icon(collapsed?'chevron':'chevronDown')+icon('cube')+'<span>'+escapeHTML(name)+'</span></button>';
  if(collapsed) return root;
  return root+'<div class="treechildren">'+project.model.parts.map(p=>{
    const isHidden=hidden.has(p.id);
    return '<div class="treeentry'+(selected===p.id?' active':'')+(isHidden?' invisible':'')+'"><button class="treerow" aria-pressed="'+(selected===p.id)+'" data-part="'+p.id+'">'+icon('part')+escapeHTML(p.name)+'</button><button class="visibility" data-hide="'+p.id+'" title="'+(isHidden?'Показать':'Скрыть')+' в 3D: '+escapeHTML(p.name)+'">'+icon(isHidden?'eyeoff':'eye')+'</button></div>';
  }).join('')+'</div>';
}
function group(title, body, end=''){
  return '<section class="param-group"><div class="section-title"><span>'+title+'</span><small>'+end+'</small></div>'+body+'</section>';
}
const DIMENSION_SLIDER_MAX = {width:500, depth:500, height:350};

export function field(label,key,value,unit='мм',axis='',issue='',dimensionValue,hint=''){
  const hasSlider=dimensionValue!==undefined;
  const title='<span>'+(axis?'<span class="axis-tag">'+axis+'</span>':'')+label+'</span>';
  const errorId='field-error-'+key;
  const descriptions=[...(issue?[errorId]:[]),...(hint?['field-hint-'+key]:[])];
  const description=descriptions.length?' aria-describedby="'+descriptions.join(' ')+'"':'';
  const input='<span class="numberbox'+(issue?' invalid':'')+'"><input inputmode="decimal" autocomplete="off" maxlength="32" data-field="'+key+'" aria-label="'+label+'" aria-invalid="'+!!issue+'"'+description+' value="'+escapeHTML(value??'')+'"><small>'+unit+'</small></span>';
  const slider=hasSlider
    ? '<input type="range" data-dimension="'+key+'" aria-label="'+label+', мм — ползунок" title="Размер свыше '+DIMENSION_SLIDER_MAX[key]+' мм можно ввести в поле" min="'+DIMENSION_LIMITS[key][0]+'" max="'+DIMENSION_SLIDER_MAX[key]+'" step="1" value="'+escapeHTML(dimensionValue)+'">'
    : '';
  return (hasSlider
    ? '<div class="field-row dimension-row">'+title+slider+'<label>'+input+'</label></div>'
    : '<label class="field-row">'+title+input+'</label>')+
    (issue?'<p id="'+errorId+'" class="field-error" role="status">'+escapeHTML(issue)+'</p>':'')+
    (hint?'<p id="field-hint-'+key+'" class="section-subtle">'+escapeHTML(hint)+'</p>':'');
}
export function detailLine(left,right){return '<div class="detail-line"><span>'+escapeHTML(left)+'</span><strong>'+escapeHTML(right)+'</strong></div>';}
function organizerCells(project,error){
  const cellMode=project.sizingMode==='cell';
  const {cellWidth,cellDepth}=organizerCellSize(project.model);
  const {draft}=project;
  const pendingCount=Number(draft?.dividers);
  const count=Number.isInteger(pendingCount) && pendingCount>=0 && pendingCount<=12
    ? pendingCount : project.model.params.dividers;
  const controls='<label class="field-row"><span>Режим размеров</span><select id="organizer-sizing">'+
    '<option value="outer">По габаритам</option><option value="cell"'+(cellMode?' selected':'')+'>По размеру ячейки</option></select></label>';
  const size=(label,key,value)=>cellMode
    ? field(label,key,draft?.[key]??Number(value.toFixed(10)),'мм','',error(key))
    : detailLine(label,number(value)+' мм');
  const stepper='<div class="field-row"><span>Перегородки</span><div class="stepper">'+
    '<button data-step="-1" aria-label="Убрать перегородку"'+(error('dividers')?' aria-describedby="divider-error"':'')+' '+(count<=0?'disabled':'')+'>'+icon('minus')+'</button>'+
    '<output>'+count+'</output>'+
    '<button data-step="1" aria-label="Добавить перегородку"'+(error('dividers')?' aria-describedby="divider-error"':'')+' '+(count>=12?'disabled':'')+'>'+icon('plus')+'</button></div></div>';
  const dividerError=error('dividers');
  return group('Ячейки',controls+
    size('Внутренняя ширина ячейки','cellWidth',cellWidth)+size('Внутренняя глубина ячейки','cellDepth',cellDepth)+stepper+
    (dividerError?'<p id="divider-error" class="field-error" role="status">'+escapeHTML(dividerError)+'</p>':''));
}
function interiorLines(dimensions, count=1, label='Ш × Г × В') {
  const liters=dimensions.reduce((volume,dimension)=>volume*dimension,count)/1e6;
  return detailLine(label,dimensions.map(number).join(' × ')+' мм')+
    detailLine(count>1?'Общий объём':'Расчётный объём',(liters<0.01?'меньше 0,01':number(liters))+' л');
}
function boxInterior(model, invalid) {
  const {templateId,params,parts}=model;
  const groupInterior=body=>group('Внутри корпуса',body);
  if (invalid) {
    return groupInterior('<p class="section-subtle">Исправьте параметры для расчёта.</p>');
  }
  if (templateId==='free') {
    const dimensions=panelInterior(model);
    if (dimensions) return groupInterior(interiorLines(dimensions));
  }
  if (templateId==='drawer-cabinet') {
    return groupInterior([1,2,3].map(i=>{
      const bottom=parts.find(part=>part.id===`drawer-${i}-bottom`);
      const wall=parts.find(part=>part.id===`drawer-${i}-left`);
      const t=bottom.thickness;
      return interiorLines([bottom.width-2*t,bottom.height-2*t,wall.frame.origin[2]+wall.height-bottom.frame.origin[2]-t],1,'Ящик '+i+' · Ш × Г × В');
    }).join(''));
  }
  const {width,depth,height,thickness}=params;
  const bottom=parts.find(part=>part.id==='bottom');
  if (templateId==='gift-bag') {
    const front=parts.find(part=>part.id==='front');
    const side=parts.find(part=>part.id==='left');
    const bodyHeight=side.height-bottom.thickness;
    const innerWidth=width-4*thickness;
    const bottomDepth=depth-thickness-front.frame.origin[1];
    const topDepth=bottomDepth-bodyHeight*front.frame.v[1]/front.frame.v[2];
    const liters=innerWidth*(bottomDepth+topDepth)/2*bodyHeight/1e6;
    return groupInterior(detailLine('Ширина × высота',[innerWidth,bodyHeight].map(number).join(' × ')+' мм')+
      detailLine('Глубина у дна / вверху',[bottomDepth,topDepth].map(number).join(' / ')+' мм')+
      detailLine('Расчётный объём',(liters<0.01?'меньше 0,01':number(liters))+' л'));
  }
  if (!bottom) return groupInterior(detailLine('Ш × Г × В','—')+detailLine('Расчётный объём','—')+
    '<p class="section-subtle">'+(templateId==='free'?'Нужны дно и четыре стенки.':'У макета нет корпуса с внутренним объёмом.')+'</p>');
  const lid=parts.find(part=>part.id==='lid-insert') ??
    parts.find(part=>['lid','leaf-1','pencil-guide'].includes(part.id));
  const innerHeight=(lid?.frame.origin[2] ?? height)-bottom.thickness;
  if (templateId==='organizer') {
    const {cellWidth,cellDepth}=organizerCellSize(model);
    return groupInterior(interiorLines([cellWidth,cellDepth,innerHeight],params.dividers+1,'Ячейка · Ш × Г × В'));
  }
  return groupInterior(interiorLines([width-2*thickness,depth-2*thickness,innerHeight]));
}
export function inspector({project,selected,mode,issues,layout,layoutError,sheet,values,lidOpen,panelLidOpen}){
  const {model}=project, {params}=model;
  const lidWithEars=model.templateId==='hinged-box' && ![LEGACY_HINGED_BOX_ENGINE_VERSION,STRAIGHT_SEAM_ENGINE_VERSION].includes(model.engineVersion) && params.leaves===2
    ? model.parts.find(part=>part.id==='leaf-1') : null;
  const lidWithGrip=model.templateId==='hinged-box' && model.engineVersion===HINGED_BOX_ENGINE_VERSION && params.leaves===1
    ? model.parts.find(part=>part.id==='leaf-1') : null;
  const raw={...params,...project.draft};
  const error=k=>issues.find(i=>i.field===k)?.message || '';
  const part=model.parts.find(p=>p.id===selected);
  const free=model.templateId==='free';
  const kerfField=field('Ширина реза, мм','kerf',raw.kerf??kerfNumber(project.kerf??0),'','',
    error('kerf')||(model.parts.length&&project.kerf>0?layoutError:''),undefined,
    'Введите полную ширину реза, измеренную на пробном образце. 0 отключает компенсацию.');
  let html;
  if (free) {
    const lid=model.source.lid;
    const joined=new Set(model.source.joints.filter(joint=>!Array.isArray(joint)).map(joint=>panelPairKey(...jointPanels(joint))));
    const contacts=jointContacts(model.source.panels);
    const hasJoint=({tab,slot})=>joined.has(panelPairKey(tab,slot));
    const controls='<button class="button primary" data-action="add-panel">Добавить панель</button>'+
      (model.source.panels.some(panel=>panel.id===selected)?'<button class="button" data-action="edit-panel">Изменить панель</button>':'')+
      (contacts.some(pair=>!hasJoint(pair))?'<button class="button" data-action="create-joint">Создать стык</button>':'')+
      (contacts.some(hasJoint)?'<button class="button" data-action="edit-joint">Изменить стык</button>':'')+
      (model.source.panels.length?'<button class="button" data-action="edit-lid">'+(lid?'Изменить крышку':'Добавить крышку')+'</button>':'')+
      (lid && mode==='model'?'<button class="button" data-action="toggle-lid" aria-pressed="'+panelLidOpen+'">'+
        (panelLidOpen?'Закрыть ':'Открыть ')+(lid.count>1?'створки':'крышку')+'</button>':'');
    html=group('Панели',detailLine('Деталей в сборке',model.parts.length)+detailLine('Стыков',model.source.joints.length)+
      (model.parts.length?detailLine('Габариты, мм',[params.width,params.depth,params.height].map(number).join(' × ')):'')+
      '<div class="panel-actions">'+controls+'</div>'+(model.parts.length?'<p class="section-subtle">'+
        (mode==='model'?'Фиолетовые стрелки по краям меняют размер. Стрелки X, Y, Z перемещают панель. Для точного ввода выберите «Изменить панель».':
          'Выберите деталь на чертеже или в дереве для редактирования.')+'</p>':''));
    const thickness=field('Толщина листа','panelThickness',raw.panelThickness??project.panelThickness??params.thickness??4,
      'мм','',error('panelThickness'),undefined,'Толщина по умолчанию для новых панелей.');
    html+=group('Параметры раскроя',thickness+kerfField)+boxInterior(model,false);
  } else {
    const organizer=model.templateId==='organizer';
    const byCell=organizer && project.sizingMode==='cell';
    const sliderValue=key=>{
      const [min,max]=DIMENSION_LIMITS[key];
      const value=values[key];
      return value>=min&&value<=max?value:params[key];
    };
    html=group('Габариты изделия',
      (byCell ? detailLine('Ширина',number(params.width)+' мм')+detailLine('Глубина',number(params.depth)+' мм') :
        field('Ширина','width',raw.width,'мм','X',error('width'),sliderValue('width'))+
        field('Глубина','depth',raw.depth,'мм','Y',error('depth'),sliderValue('depth')))+
      field('Высота','height',raw.height,'мм','Z',error('height'),sliderValue('height'))+
      (lidWithEars?detailLine('Глубина с ушками',number(lidWithEars.height)+' мм'):'')+
      (lidWithGrip?detailLine('Ширина с ушком',number(lidWithGrip.frame.origin[0]+lidWithGrip.width)+' мм'):''),
      lidWithEars||lidWithGrip?'по корпусу':'наружные');
    html+=group('Толщина листа',field('Толщина листа','thickness',raw.thickness,'мм','',error('thickness'))+kerfField);
    html+=(organizer?organizerCells(project,error):'')+boxInterior(model,issues.some(issue=>issue.field!=='kerf'));
  }
  if(mode==='layout'){
    const sheetInfo=layoutError?'<p class="field-error">'+escapeHTML(layoutError)+'</p>':detailLine('Заполнение листов',number(layout.utilization)+' %')+detailLine('Листов на тираж',layout.sheets.length);
    html+=group('Раскладка',detailLine('Формат листа',sheet.sheetWidth+' × '+sheet.sheetHeight+' мм')+detailLine('Количество изделий',sheet.quantity)+sheetInfo+'<button class="textbtn inline-action" data-action="sheet-settings">'+icon('settings')+'Настроить лист</button>');
  } else if (!free) {
    const framedLid=model.engineVersion===FRAMED_LID_ENGINE_VERSION;
    const slottedLid=model.engineVersion===SLOTTED_LID_ENGINE_VERSION;
    const insertedRails=model.engineVersion===INSERTED_RAIL_ENGINE_VERSION;
    const updateLid=model.templateId==='sliding-lid-box'&&!insertedRails
      ? '<button class="textbtn inline-action" data-action="upgrade-lid-frame">Установить вставные направляющие</button>' : '';
    const lidConnection=insertedRails?'Вставные направляющие и рамка на шипах':
      slottedLid?'Шипы рамки, пазы в боковинах':framedLid?'Цельная рамка и внутренняя опора':'Шипы и клеевые направляющие';
    const joinedPhone=model.engineVersion===JOINED_PHONE_ENGINE_VERSION;
    const phoneAssembly=model.templateId==='phone-stand'
      ? joinedPhone
        ? '<p class="section-subtle">Вставьте спинку и поперечину шипами в одну боковину, затем установите вторую боковину.</p>'
        : '<button class="textbtn inline-action" data-action="upgrade-phone-joints">Добавить шиповые соединения</button>'
      : '';
    const oldBag=model.engineVersion===LEGACY_GIFT_BAG_ENGINE_VERSION;
    const bagControl=model.templateId==='gift-bag'
      ? oldBag
        ? '<button class="textbtn inline-action" data-action="upgrade-gift-bag">Обновить крепления и форму</button>'
        : '<p class="section-subtle">Для снятия передней панели прижмите язычки к нижнему краю пазов и потяните панель на себя.</p>'
      : '';
    const connection=({'sliding-lid-box':lidConnection,'phone-stand':joinedPhone?'Шипы в сквозных пазах':'Клеевые стыки',
      'display-shelf':'Шипы в боковинах','drawer-cabinet':'Клеевой корпус, шиповые ящики',
      'hinged-box':'Выступы створок в отверстиях стенок',
      'gift-bag':oldBag?'Съёмная передняя панель на четырёх шипах':'Съёмная передняя панель на четырёх защёлках'})[model.templateId]??'Прямой шип';
    const hingedControl=model.templateId==='hinged-box'
      ? '<label class="field-row"><span>Количество створок</span><select id="leaf-count" class="numberbox">'+
        '<option value="1"'+(params.leaves===1?' selected':'')+'>Одна</option>'+
        '<option value="2"'+(params.leaves===2?' selected':'')+'>Две</option></select></label>'+
        (params.leaves===2 && !lidWithEars
          ? '<button class="textbtn inline-action" data-action="update-hinged-lid">Обновить створки с ушками</button>'
          : params.leaves===1 && model.engineVersion!==HINGED_BOX_ENGINE_VERSION
            ? '<button class="textbtn inline-action" data-action="update-hinged-lid">'+
              'Обновить одностворчатую крышку</button>' : '')+
        (mode==='model'?'<button class="textbtn inline-action" data-action="toggle-lid">'+
          (lidOpen?'Закрыть крышку':'Открыть крышку')+'</button>':'')
      : '';
    const shelfCount=params.shelves ?? (model.engineVersion===FOUR_SHELF_ENGINE_VERSION ? 4 : 3);
    const shelfOptions=Array.from({length:SHELF_COUNT.max-SHELF_COUNT.min+1},(_,i)=>{
      const count=SHELF_COUNT.min+i;
      return '<option value="'+count+'"'+(count===shelfCount?' selected':'')+'>'+count+'</option>';
    }).join('');
    let shelfControl='';
    if(model.templateId==='display-shelf'){
      const {min,max,automatic}=shelfSpacingRange(params,shelfCount);
      const spacing=params.shelfSpacing || Math.round(automatic*10)/10;
      const display=number(spacing)+' мм';
      shelfControl='<label class="field-row"><span>Количество полок</span><select id="shelf-count" class="numberbox">'+shelfOptions+'</select></label>'+
        '<label class="field-row dimension-row shelf-spacing"><span>Расстояние между полками</span>'+
        '<input id="shelf-spacing" type="range" aria-label="Расстояние между полками, мм" aria-valuetext="'+display+'" min="'+min+'" max="'+max+'" step="0.1" value="'+spacing+'"'+(issues.length?' disabled':'')+'>'+
        '<output for="shelf-spacing">'+display+'</output></label>';
    }
    html+=group('Конструкция',detailLine('Соединение',connection)+detailLine('Деталей в сборке',model.parts.length)+updateLid+phoneAssembly+shelfControl+hingedControl+bagControl);
  }
  if(part) html+=group('Выбранная деталь','<strong class="item-title">'+escapeHTML(part.name)+'</strong>'+detailLine('Контур',number(part.width)+' × '+number(part.height)+' мм')+detailLine('Отверстия',part.holes.length));
  const ok=!issues.length;
  html+='<section class="param-group"><button class="validbox'+(ok?'':' invalid')+'" data-action="validate">'+icon('shield')+(ok?'Геометрия проверена':model.parts.length?'Проверьте параметры':'Добавьте первую панель')+icon('chevron')+'</button></section>';
  return html;
}
export function option(action,title,subtitle,symbol='file',extra=''){
  return '<button class="option" '+action+'>'+icon(symbol)+'<span><strong>'+escapeHTML(title)+'</strong><small>'+escapeHTML(subtitle)+'</small></span>'+extra+'</button>';
}
export const CATALOG_TEMPLATES = Object.freeze(TEMPLATES.filter(template => template.id !== 'drawer-cabinet'));
