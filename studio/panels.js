import {DIMENSION_LIMITS, FOUR_SHELF_ENGINE_VERSION, FRAMED_LID_ENGINE_VERSION, JOINED_PHONE_ENGINE_VERSION, HINGED_BOX_ENGINE_VERSION, LEGACY_HINGED_BOX_ENGINE_VERSION, STRAIGHT_SEAM_ENGINE_VERSION, SLOTTED_LID_ENGINE_VERSION, SHELF_COUNT, organizerCellSize, shelfSpacingRange, TEMPLATES, generateProject} from '../geometry/engine.js';
import {icon} from './icons.js';
import {renderThumbnail} from './viewport.js';

export const $ = (selector, root=document) => root.querySelector(selector);
export const escapeHTML = value => String(value).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const number = value => Number(value).toLocaleString('ru-RU',{maximumFractionDigits:2});
export const materials = {
  birch:['Берёзовая фанера','Слоистая древесина'], oak:['Дуб','Массив древесины'],
  walnut:['Орех','Массив древесины'], mdf:['МДФ','Древесная плита'],
  cardboard:['Картон','Листовой картон'], acrylic:['Акрил','Листовой пластик'],
};
const shortNames = {'organizer':'Органайзер','open-box':'Открытый короб','lidded-box':'Шкатулка','hinged-box':'Откидная шкатулка','tray':'Поднос','pencil-cup':'Карандашница',
  'sliding-lid-box':'Сдвижная крышка','phone-stand':'Подставка','display-shelf':'Витрина','drawer-cabinet':'Мини-комод'};
export function detailCount(n) {
  const last=n%10, teen=n%100;
  const unit=teen>=11 && teen<=14 ? 'деталей' : last===1 ? 'деталь' : last>=2 && last<=4 ? 'детали' : 'деталей';
  return n+' '+unit;
}
const previews = new Map();
export function templateCards(host, templates, active, descriptions=false) {
  host.replaceChildren();
  for(const item of templates){
    const button=document.createElement('button');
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

export function field(label,key,value,unit='мм',axis='',issue='',dimensionValue){
  const hasSlider=dimensionValue!==undefined;
  const title='<span>'+(axis?'<span class="axis-tag">'+axis+'</span>':'')+label+'</span>';
  const errorId='field-error-'+key;
  const description=issue?' aria-describedby="'+errorId+'"':'';
  const input='<span class="numberbox'+(issue?' invalid':'')+'"><input inputmode="decimal" autocomplete="off" maxlength="32" data-field="'+key+'" aria-label="'+label+'" aria-invalid="'+!!issue+'"'+description+' value="'+escapeHTML(value??'')+'"><small>'+unit+'</small></span>';
  const slider=hasSlider
    ? '<input type="range" data-dimension="'+key+'" aria-label="'+label+', мм — ползунок" title="Размер свыше '+DIMENSION_SLIDER_MAX[key]+' мм можно ввести в поле" min="'+DIMENSION_LIMITS[key][0]+'" max="'+DIMENSION_SLIDER_MAX[key]+'" step="1" value="'+escapeHTML(dimensionValue)+'">'
    : '';
  return (hasSlider
    ? '<div class="field-row dimension-row">'+title+slider+'<label>'+input+'</label></div>'
    : '<label class="field-row">'+title+input+'</label>')+
    (issue?'<p id="'+errorId+'" class="field-error" role="status">'+escapeHTML(issue)+'</p>':'');
}
export function materialRow(id){
  const [label,description]=materials[id];
  return '<button class="material-select" data-action="materials"><span class="swatch '+id+'"></span><span><strong>'+label+'</strong><small>'+description+'</small></span>'+icon('chevronDown')+'</button>';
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
function boxInterior(model, invalid) {
  const {templateId,params,parts}=model;
  if (!['open-box','lidded-box','hinged-box','sliding-lid-box'].includes(templateId)) return '';
  if (invalid) {
    return group('Внутри корпуса','<p class="section-subtle">Исправьте параметры для расчёта.</p>');
  }
  const {width,depth,height,thickness}=params;
  const bottom=parts.find(part=>part.id==='bottom');
  const lid=parts.find(part=>part.id==='lid-insert') ??
    parts.find(part=>part.id==='lid' || part.id==='leaf-1');
  const dimensions=[width-2*thickness,depth-2*thickness,(lid?.frame.origin[2] ?? height)-bottom.thickness];
  const liters=dimensions.reduce((volume,dimension)=>volume*dimension,1)/1e6;
  return group('Внутри корпуса',
    detailLine('Ш × Г × В',dimensions.map(number).join(' × ')+' мм')+
    detailLine('Расчётный объём',(liters<0.01?'меньше 0,01':number(liters))+' л'));
}
export function inspector({project,selected,mode,issues,layout,layoutError,sheet,values,lidOpen}){
  const {model,material}=project, {params}=model;
  const lidWithEars=model.templateId==='hinged-box' && ![LEGACY_HINGED_BOX_ENGINE_VERSION,STRAIGHT_SEAM_ENGINE_VERSION].includes(model.engineVersion) && params.leaves===2
    ? model.parts.find(part=>part.id==='leaf-1') : null;
  const lidWithGrip=model.templateId==='hinged-box' && model.engineVersion===HINGED_BOX_ENGINE_VERSION && params.leaves===1
    ? model.parts.find(part=>part.id==='leaf-1') : null;
  const raw={...params,...project.draft};
  const error=k=>issues.find(i=>i.field===k)?.message || '';
  const part=model.parts.find(p=>p.id===selected);
  const free=model.templateId==='free';
  let html;
  if (free) {
    const controls='<button class="button primary" data-action="add-panel">Добавить панель</button>'+
      (part?'<button class="button" data-action="edit-panel">Изменить панель</button>':'');
    html=group('Панели',detailLine('Деталей в сборке',model.parts.length)+detailLine('Стыков',model.source.joints.length)+
      (model.parts.length?detailLine('Габариты, мм',[params.width,params.depth,params.height].map(number).join(' × ')):'')+
      '<div class="panel-actions">'+controls+'</div>'+(model.parts.length&&!part?'<p class="section-subtle">Выберите деталь в дереве, на модели или чертеже для редактирования.</p>':''));
    html+=group('Материал',materialRow(material));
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
    html+=organizer?organizerCells(project,error):boxInterior(model,issues.length>0);
    html+=group('Материал',materialRow(material)+field('Толщина листа','thickness',raw.thickness,'мм','',error('thickness')));
  }
  if(mode==='layout'){
    const sheetInfo=layoutError?'<p class="field-error">'+escapeHTML(layoutError)+'</p>':detailLine('Заполнение листов',number(layout.utilization)+' %')+detailLine('Листов на тираж',layout.sheets.length);
    html+=group('Раскладка',detailLine('Формат листа',sheet.sheetWidth+' × '+sheet.sheetHeight+' мм')+detailLine('Количество изделий',sheet.quantity)+sheetInfo+'<button class="textbtn inline-action" data-action="sheet-settings">'+icon('settings')+'Настроить лист</button>');
  } else if (!free) {
    const framedLid=model.engineVersion===FRAMED_LID_ENGINE_VERSION;
    const slottedLid=model.engineVersion===SLOTTED_LID_ENGINE_VERSION;
    const updateLid=model.templateId==='sliding-lid-box'&&!slottedLid
      ? '<button class="textbtn inline-action" data-action="upgrade-lid-frame">Обновить крепление рамки</button>' : '';
    const lidConnection=slottedLid?'Шипы рамки, пазы в боковинах':framedLid?'Цельная рамка и внутренняя опора':'Шипы и клеевые направляющие';
    const joinedPhone=model.engineVersion===JOINED_PHONE_ENGINE_VERSION;
    const phoneAssembly=model.templateId==='phone-stand'
      ? joinedPhone
        ? '<p class="section-subtle">Вставьте спинку и поперечину шипами в одну боковину, затем установите вторую боковину.</p>'
        : '<button class="textbtn inline-action" data-action="upgrade-phone-joints">Добавить шиповые соединения</button>'
      : '';
    const connection=({'sliding-lid-box':lidConnection,'phone-stand':joinedPhone?'Шипы в сквозных пазах':'Клеевые стыки',
      'display-shelf':'Шипы в боковинах','drawer-cabinet':'Клеевой корпус, шиповые ящики',
      'hinged-box':'Выступы створок в отверстиях стенок'})[model.templateId]??'Прямой шип';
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
    html+=group('Конструкция',detailLine('Соединение',connection)+detailLine('Деталей в сборке',model.parts.length)+updateLid+phoneAssembly+shelfControl+hingedControl);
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
