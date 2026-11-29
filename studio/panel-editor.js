import {buildPanelModel} from '../geometry/panels.js';
import {$,escapeHTML as esc} from './panels.js';

const dimensions=[['width','Ширина панели',1,2400],['height','Вторая сторона',1,2400],['thickness','Толщина',1,25]];
const coordinates=['x','y','z'].map(key=>[key,key.toUpperCase(),-5000,5000]);
const planeNames={XY:'XY · горизонтальная',XZ:'XZ · фронтальная',YZ:'YZ · боковая'};

export function showPanelEditor({ctx,open,close,error},editSelected) {
  const {model}=ctx.project(), {panels,joints}=model.source;
  const current=editSelected?panels.find(p=>p.id===ctx.state().selected):null;
  if (editSelected && !current) throw new Error('Выберите панель в дереве, на чертеже или в 3D.');
  let sequence=panels.length+1;
  while (panels.some(p=>p.id==='panel-'+sequence)) sequence++;
  const endX=Math.max(0,...panels.map(p=>p.x+(p.plane==='YZ'?p.thickness:p.width)));
  const panel=current??{id:'panel-'+sequence,name:'Панель '+sequence,width:120,height:80,thickness:model.params.thickness??4,plane:'XY',x:Math.min(5000,endX),y:0,z:0};
  const others=panels.filter(p=>p!==current);
  const otherJoints=joints.filter(pair=>!pair.includes(panel.id));
  const connected=new Set(joints.filter(pair=>pair.includes(panel.id)).flat());
  function fields(schema) {
    return schema.map(([key,title,min,max])=>'<label class="formlabel">'+title+', мм<input id="panel-'+key+'" type="number" required min="'+min+'" max="'+max+'" step="any" value="'+panel[key]+'"></label>').join('');
  }
  open('panel',current?'Изменить панель':'Добавить панель','<form id="panel-form">'+
    '<label class="formlabel">Название<input id="panel-name" required maxlength="100" value="'+esc(panel.name)+'"></label>'+
    '<div class="panel-measures">'+fields(dimensions)+'</div>'+
    '<label class="formlabel">Плоскость панели<select id="panel-plane">'+Object.entries(planeNames).map(([id,label])=>'<option value="'+id+'" '+(panel.plane===id?'selected':'')+'>'+label+'</option>').join('')+'</select></label>'+
    '<p class="section-subtle">Координаты нижнего угла сборочного габарита панели</p><div class="panel-measures">'+fields(coordinates)+'</div>'+
    (others.length?'<fieldset class="panel-joints"><legend>Соединить встык</legend>'+others.map(p=>'<label><input type="checkbox" name="joint" value="'+p.id+'" '+(connected.has(p.id)?'checked':'')+'> '+esc(p.name)+'</label>').join('')+'</fieldset>':'')+
    '<div class="dialog-actions">'+(current?'<button type="button" class="button" id="panel-remove">Удалить панель</button>':'')+'<button type="submit" class="button primary">Применить</button></div></form>');
  const form=$('#panel-form');
  function apply(panels,joints,selected) {
    try {
      const model=buildPanelModel({panels,joints});
      ctx.edit({model});
      ctx.selectPart(selected);
      close();
    } catch (err) {error(err.message);}
  }
  form.onsubmit=event=>{
    event.preventDefault();
    const next={...panel,name:$('#panel-name').value.trim(),plane:$('#panel-plane').value};
    for (const [key] of [...dimensions,...coordinates]) next[key]=$('#panel-'+key).valueAsNumber;
    const attached=[...form.querySelectorAll('[name="joint"]:checked')].map(el=>[panel.id,el.value]);
    apply(current?panels.map(p=>p===current?next:p):[...panels,next],[...otherJoints,...attached],panel.id);
  };
  if (current) $('#panel-remove').onclick=()=>apply(others,otherJoints,null);
}
