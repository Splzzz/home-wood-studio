/** Nominal geometry in millimetres. Local rings close from last to first. */
export const LEGACY_ENGINE_VERSION = '1.0.0';
export const BOTTOM_JOINT_ENGINE_VERSION = '1.1.0';
export const ENGINE_VERSION = '1.2.0';
export const FRAMED_LID_ENGINE_VERSION = '1.3.0';
export const SLOTTED_LID_ENGINE_VERSION = '1.4.0';
export const JOINED_PHONE_ENGINE_VERSION = '1.5.0';
export const FOUR_SHELF_ENGINE_VERSION = '1.6.0';
export const VARIABLE_SHELF_ENGINE_VERSION = '1.7.0';
export const SHELF_SPACING_ENGINE_VERSION = '1.8.0';
export const LEGACY_HINGED_BOX_ENGINE_VERSION = '1.9.0';
export const STRAIGHT_SEAM_ENGINE_VERSION = '1.10.0';
export const LID_EARS_ENGINE_VERSION = '1.11.0';
export const SINGLE_LID_OVERLAP_ENGINE_VERSION = '1.12.0';
export const LARGER_GRIP_ENGINE_VERSION = '1.13.0';
export const HINGED_BOX_ENGINE_VERSION = '1.14.0';
export const INSERTED_RAIL_ENGINE_VERSION = '1.15.0';
export const LEGACY_GIFT_BAG_ENGINE_VERSION = '1.16.0';
export const GIFT_BAG_ENGINE_VERSION = '1.17.0';
export const HINGED_BOX_ENGINE_VERSIONS = Object.freeze([LEGACY_HINGED_BOX_ENGINE_VERSION,STRAIGHT_SEAM_ENGINE_VERSION,LID_EARS_ENGINE_VERSION,SINGLE_LID_OVERLAP_ENGINE_VERSION,LARGER_GRIP_ENGINE_VERSION,HINGED_BOX_ENGINE_VERSION]);
export const SHELF_COUNT = Object.freeze({min:2,max:6,default:4});
export const SUPPORTED_ENGINE_VERSIONS = Object.freeze([LEGACY_ENGINE_VERSION,BOTTOM_JOINT_ENGINE_VERSION,ENGINE_VERSION,FRAMED_LID_ENGINE_VERSION,SLOTTED_LID_ENGINE_VERSION,JOINED_PHONE_ENGINE_VERSION,FOUR_SHELF_ENGINE_VERSION,VARIABLE_SHELF_ENGINE_VERSION,SHELF_SPACING_ENGINE_VERSION,...HINGED_BOX_ENGINE_VERSIONS,INSERTED_RAIL_ENGINE_VERSION,LEGACY_GIFT_BAG_ENGINE_VERSION,GIFT_BAG_ENGINE_VERSION]);
export const PROJECT_VERSION = 1;
const EPSILON = 1e-7;

/** @typedef {[number, number]} Point */
/** @typedef {[number, number, number]} Vector */
/** @typedef {{origin:Vector, u:Vector, v:Vector, n:Vector}} Frame */
/** @typedef {{id:string,name:string,outline:Point[],holes:Point[][],width:number,height:number,thickness:number,frame:Frame}} Part */

export const DEFAULT_PARAMS = Object.freeze({width:240, depth:160, height:90, thickness:4, dividers:2});
function template(id, name, description, defaults) {
  return Object.freeze({id, name, description, defaults:Object.freeze({...DEFAULT_PARAMS, dividers:0, ...defaults})});
}
export const TEMPLATES = Object.freeze([
  template('organizer', 'Настольный органайзер', 'Отделения с перестраиваемыми поперечными перегородками.', {dividers:2}),
  template('open-box', 'Открытый короб', 'Короб с шиповыми углами и дном с вырезами под стенки.', {width:200, depth:150, height:120}),
  template('lidded-box', 'Шкатулка с крышкой', 'Одна съёмная крышка с боковыми упорами и выемкой для пальца.', {width:180, depth:120, height:85}),
  template('hinged-box', 'Шкатулка с откидной крышкой', 'Одна или две створки с поворотными выступами в стенках.', {width:180, depth:120, height:58, leaves:1}),
  template('tray', 'Поднос с ручками', 'Низкий борт и две сквозные овальные ручки.', {width:300, depth:200, height:65}),
  template('pencil-cup', 'Карандашница', 'Панель на девять карандашей закреплена шипами в боковых стенках.', {width:85, depth:85, height:105}),
  template('sliding-lid-box', 'Коробка со сдвижной крышкой', 'Цельная рамка удерживает крышку, выемка даёт доступ к её краю.', {width:180, depth:120, height:65}),
  template('phone-stand', 'Подставка для телефона', 'Две опоры оставляют разъём зарядки открытым.', {width:78, depth:92, height:151}),
  template('display-shelf', 'Витрина с наклонными полками', 'От двух до шести наклонных полок с бортиками.', {width:400, depth:100, height:300}),
  template('gift-bag', 'Подарочная сумка', 'Фанерная сумка с двумя ручками и съёмной передней панелью. Размеры по фото ориентировочные.', {width:250, depth:94, height:265}),
  template('drawer-cabinet', 'Мини-комод с ящиками', 'Два малых ящика сверху и один широкий снизу.', {width:300, depth:250, height:200}),
]);

const round = value => Math.round(value * 1e6) / 1e6;
const issue = (field, message) => ({field, message, severity:'error'});
const within = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const rectangle = (x, y, w, h) => [[x,y], [x+w,y], [x+w,y+h], [x,y+h]];
const distance = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]);

export const DIMENSION_LIMITS = Object.freeze({
  width: Object.freeze([25, 2400]),
  depth: Object.freeze([25, 2400]),
  height: Object.freeze([15, 1200]),
});

export function validateParams(templateId, input = {}, engineVersion = templateVersions[templateId] ?? ENGINE_VERSION) {
  const definition = TEMPLATES.find(item => item.id === templateId);
  if (!definition) return [issue('templateId', 'Выберите шаблон из каталога.')];
  if (!input || typeof input !== 'object' || Array.isArray(input)) return [issue('params', 'Укажите числовые параметры изделия.')];
  const p = {...definition.defaults, ...input};
  const errors = [];
  for (const [key, title, min, max] of [
    ['width', 'Ширина', ...DIMENSION_LIMITS.width], ['depth', 'Глубина', ...DIMENSION_LIMITS.depth],
    ['height', 'Высота', ...DIMENSION_LIMITS.height], ['thickness', 'Толщина материала', 1, 25],
  ]) {
    if (!within(p[key], min, max)) errors.push(issue(key, `${title}: укажите число от ${min} до ${max} мм.`));
  }
  if (errors.length) return errors;
  const t = p.thickness;
  if (p.width <= 4*t) errors.push(issue('width', 'Увеличьте ширину более чем до четырёх толщин материала.'));
  if (p.depth <= 4*t) errors.push(issue('depth', 'Увеличьте глубину более чем до четырёх толщин материала.'));
  const wallHeight = p.height - t * (templateId === 'lidded-box' ? 2 : 1);
  if (wallHeight < 3*t) errors.push(issue('height', 'Для шиповых соединений увеличьте высоту стенки до трёх толщин материала.'));
  if (templateId === 'organizer') {
    if (!Number.isInteger(p.dividers) || !within(p.dividers, 0, 12)) errors.push(issue('dividers', 'Укажите от 0 до 12 перегородок.'));
    else if ((p.width - (p.dividers + 2)*t)/(p.dividers+1) < 2*t) errors.push(issue('dividers', 'Уменьшите число перегородок или увеличьте ширину изделия.'));
  }
  if (templateId === 'tray' && (wallHeight < 8*t || p.depth < 12*t)) {
    errors.push(issue(wallHeight < 8*t ? 'height' : 'depth', 'Для ручки нужны стенка высотой от восьми и глубина от двенадцати толщин материала.'));
  }
  if (templateId === 'pencil-cup' && Math.min(p.width, p.depth)-2*t < 48) {
    errors.push(issue(p.width < p.depth ? 'width' : 'depth', 'Для сетки отверстий нужен внутренний размер не менее 48 мм.'));
  }
  const shelfCount=p.shelves ?? SHELF_COUNT.default;
  const variableShelves=engineVersion===VARIABLE_SHELF_ENGINE_VERSION || engineVersion===SHELF_SPACING_ENGINE_VERSION;
  if (templateId==='display-shelf' && variableShelves &&
      (!Number.isInteger(shelfCount) || !within(shelfCount,SHELF_COUNT.min,SHELF_COUNT.max))) {
    return [...errors,issue('shelves','Укажите от 2 до 6 полок.')];
  }
  const shelfHeightOffset=variableShelves ? 4*t*(shelfCount-3)
    : engineVersion===FOUR_SHELF_ENGINE_VERSION ? 4*t : 0;
  const limits = {
    'hinged-box': [12*t, 6*t, Math.max(6*t,15+1.7*t)],
    'sliding-lid-box': [8*t, 8*t, 8*t],
    'phone-stand': [Math.max(40,6*t), Math.tan(25*Math.PI/180)*(p.height-25)+t+17, Math.max(65,8*t)],
    'gift-bag': [12*t, 8*t, 12*t],
    'display-shelf': [8*t, 8*t+10, p.depth*Math.tan(Math.PI/6)+12*t+25+shelfHeightOffset],
    'drawer-cabinet': [3*t+2*Math.max(26.2,4*t+2), Math.max(26.2+t,5*t+2), 3*t+2*Math.max(16.2,4*t+1.2)],
  }[templateId];
  if (templateId==='hinged-box' && ![1,2].includes(p.leaves)) {
    errors.push(issue('leaves','Выберите одну или две створки.'));
  }
  limits?.forEach((minimum,index) => {
    const key=['width','depth','height'][index];
    if (p[key]<minimum) errors.push(issue(key,`Для этой конструкции нужно не менее ${Math.ceil(minimum)} мм.`));
  });
  if (!errors.length && templateId==='display-shelf' && engineVersion===SHELF_SPACING_ENGINE_VERSION) {
    const spacing=p.shelfSpacing ?? 0;
    const {min,max}=shelfSpacingRange(p,shelfCount);
    if (spacing!==0 && !within(spacing,min,max)) errors.push(issue('shelfSpacing','Расстояние между полками выходит за допустимый диапазон.'));
  }
  return errors;
}

function fail(issues) {
  const error = new RangeError(issues.map(item => item.message).join(' '));
  error.issues = issues;
  throw error;
}

function horizontal(x, y, z) {
  return {origin:[x,y,z], u:[1,0,0], v:[0,1,0], n:[0,0,1]};
}
function alongWidth(y,z) {
  return {origin:[0,y,z], u:[1,0,0], v:[0,0,1], n:[0,-1,0]};
}
function alongDepth(x,y,z) {
  return {origin:[x,y,z], u:[0,1,0], v:[0,0,1], n:[1,0,0]};
}

export function organizerCellSize({parts}) {
  const gap = (axis, first, last) => {
    const farFace = first.frame.origin[axis] + first.thickness * first.frame.n[axis];
    const nearFace = last.frame.origin[axis] + last.thickness * last.frame.n[axis];
    return Math.min(last.frame.origin[axis],nearFace)-Math.max(first.frame.origin[axis],farFace);
  };
  const byId = id => parts.find(part => part.id===id);
  return {
    cellWidth:gap(0,byId('left'),byId('divider-1') ?? byId('right')),
    cellDepth:gap(1,byId('front'),byId('back')),
  };
}

export function organizerOuterSize({cellWidth,cellDepth,dividers,thickness}) {
  return {
    width:(dividers+1)*cellWidth+(dividers+2)*thickness,
    depth:cellDepth+2*thickness,
  };
}
function makePart(id,name,width,height,thickness,frame,outline = rectangle(0,0,width,height),holes = []) {
  return {id,name,width,height,thickness,frame,outline,holes};
}

/** Alternating horizontal bands occupy each corner exactly once. */
function fingerWall(span,height,t,bands,fullFirst) {
  const right = [], left = [];
  for (let index = 0; index < bands; index++) {
    const inset = (index % 2 === 0) === fullFirst ? 0 : t;
    const low = height * index / bands, high = height * (index+1) / bands;
    right.push([span-inset,low], [span-inset,high]);
    left.push([inset,low], [inset,high]);
  }
  return [...right,...left.reverse()];
}

/** Edge intervals shared by each wall and the two matching bottom edges. */
function bottomJointIntervals(span,t) {
  const usable = span-2*t;
  // Allow for the 204 vertices of a maximum-band wall in the saved 256-vertex ring.
  const count = Math.min(13,Math.max(1,Math.round(usable/(12*t))));
  const pitch = usable/count;
  return Array.from({length:count},(_,i) => [t+(i+0.25)*pitch,t+(i+0.75)*pitch]);
}

function edgeSteps(intervals,t) {
  return intervals.flatMap(([a,b]) => [[a,0],[a,t],[b,t],[b,0]]);
}

function notchedPanel(width,depth,widthSteps,depthSteps) {
  return [
    [0,0], ...widthSteps, [width,0],
    ...depthSteps.map(([u,v]) => [width-v,u]), [width,depth],
    ...widthSteps.map(([u,v]) => [u,depth-v]).reverse(), [0,depth],
    ...depthSteps.map(([u,v]) => [v,u]).reverse(),
  ];
}

function lidGrip(width,t,wallHeight) {
  const halfWidth = Math.min(16,(width-2*t)*0.325);
  const depth = Math.min(13,wallHeight*0.4);
  const bevel = Math.min(halfWidth/2,depth*0.6);
  const a = width/2-halfWidth, b = width/2+halfWidth;
  return [[a,0],[a+bevel,-depth],[b-bevel,-depth],[b,0]];
}

function centerInterval(span,length) {
  return [(span-length)/2,(span+length)/2];
}

function pencilGuideOutline(width,innerDepth,t,[a,b]) {
  return [[t,0],[width-t,0],[width-t,a],[width,a],[width,b],[width-t,b],[width-t,innerDepth],
    [t,innerDepth],[t,b],[0,b],[0,a],[t,a]];
}

// Polygonal approximations are shared by display and both technical exports.
function capsule(cx,cy,width,height) {
  const radius = height/2, offset = (width-height)/2, points = [];
  for (const [center,start] of [[cx+offset,-Math.PI/2],[cx-offset,Math.PI/2]]) {
    for (let i=0;i<=12;i++) {
      const angle = start + Math.PI*i/12;
      points.push([center + radius*Math.cos(angle), cy + radius*Math.sin(angle)]);
    }
  }
  return points;
}
function circle(cx,cy,r) {
  return Array.from({length:32}, (_,i) => [cx+r*Math.cos(Math.PI*i/16),cy+r*Math.sin(Math.PI*i/16)]);
}

function shortenWall(wall, height) {
  // Keep the original joints below the insertion slot.
  const clipped=[];
  for (let i=0;i<wall.outline.length;i++) {
    const point=wall.outline[i];
    const next=wall.outline[(i+1)%wall.outline.length];
    if (point[1]<height) clipped.push(point);
    if ((point[1]<height)!==(next[1]<height)) clipped.push([point[0],height]);
  }
  wall.outline=clipped;
  wall.height=height;
}

function slidingLidParts(width,depth,height,t,engineVersion) {
  const play=0.4, lidZ=height-2*t-play, railWidth=1.5*t;
  const parts=generateProject('open-box',{width,depth,height,thickness:t},engineVersion).parts;
  shortenWall(parts.find(part=>part.id==='front'),lidZ);
  for (const [side,x] of [['left',t],['right',width-t-railWidth]]) {
    for (const [level,z] of [['lower',lidZ-t],['upper',height-t]]) {
      parts.push(makePart(`rail-${side}-${level}`,`Направляющая · ${side==='left'?'левая':'правая'} ${level==='lower'?'нижняя':'верхняя'}`,
        railWidth,depth-2*t,t,horizontal(x,t,z)));
    }
  }
  const w=width-2*t-2*play, d=depth-t-play;
  parts.push(makePart('lid','Сдвижная крышка',w,d,t,horizontal(t+play,0,lidZ),
    rectangle(0,0,w,d),[circle(w/2,d/4,Math.min(8,w/5,d/7))]));
  return parts;
}

function roundedOpening(x,y,width,depth,radius) {
  const corners=[[x+width-radius,y+radius],[x+width-radius,y+depth-radius],
    [x+radius,y+depth-radius],[x+radius,y+radius]];
  return corners.flatMap(([cx,cy],corner)=>Array.from({length:7},(_,i)=>{
    const angle=(corner-1+i/6)*Math.PI/2;
    return [cx+radius*Math.cos(angle),cy+radius*Math.sin(angle)];
  }));
}

function framedLidParts(width,depth,height,t) {
  const play=0.4, lidZ=height-2*t-play;
  const span=width-2*t, run=depth-2*t, arm=1.5*t;
  const parts=generateProject('open-box',{width,depth,height,thickness:t}).parts;
  for (const wall of parts.slice(1)) {
    shortenWall(wall,wall.id==='front' ? lidZ-0.2 : height-t);
  }

  const support=[[0,0],[arm,0],[arm,run-arm],[span-arm,run-arm],[span-arm,0],
    [span,0],[span,run],[0,run]];
  parts.push(makePart('frame-support','Внутренняя П-образная опора',span,run,t,horizontal(t,t,lidZ-t),support));

  parts.push(lidFrame(width,depth,height,t));
  parts.push(makePart('lid','Сдвижная крышка',span-2*play,depth-t-play,t,horizontal(t+play,0,lidZ)));
  return parts;
}

export function lidFrame(width,depth,height,t,slots=[],inset=t,rim=2.2*t) {
  const frontRim=Math.max(2*t,Math.min(18,depth*0.16));
  const halfGrip=Math.min(16,width*0.2), gripDepth=Math.min(8,frontRim*0.45);
  const grip=Array.from({length:13},(_,i)=>{
    const angle=Math.PI*i/12;
    return [width/2-halfGrip*Math.cos(angle),gripDepth*Math.sin(angle)];
  });
  grip[0][1]=grip[12][1]=0;
  const openingWidth=width-2*rim, openingDepth=depth-frontRim-rim;
  const opening=roundedOpening(rim,frontRim,openingWidth,openingDepth,Math.min(8,openingWidth/5,openingDepth/5));
  const steps=edgeSteps(slots,inset);
  const frame=[[0,0],...grip,[width,0],...steps.map(([y,inset])=>[width-inset,y]),
    [width,depth],[0,depth],...steps.map(([y,inset])=>[inset,y]).reverse()];
  return makePart('lid-frame','Цельная рамка крышки',width,depth,t,horizontal(0,0,height-t),frame,[opening]);
}

export const SLIDING_LID_PLAY = 0.4;
export const slidingLidTabs = (start,run) => [0.2,0.5,0.8].map(center=>
  [start+(center-0.065)*run,start+(center+0.065)*run]);
export const slidingSlotEdges = (upper,lower,stop,floor,ceiling) =>
  [[upper,ceiling],[stop,ceiling],[stop,floor],[lower,floor]];
export const slidingTopTeeth = (tabs,top,t) => edgeSteps(tabs,t).map(([u,v])=>[u,top+v]);

function slotSideWall(wall, floor, ceiling, stop, top, t, tabs) {
  shortenWall(wall,top);
  const outline=wall.outline;
  const topEdge=outline.findIndex(([,z])=>z===top);
  const upper=outline.findIndex(([,z],i)=>i>topEdge && z<=ceiling);
  const lower=outline.findIndex(([,z],i)=>i>=upper && z<floor);
  outline.splice(upper,lower-upper,...slidingSlotEdges(outline[upper-1][0],outline[lower][0],stop,floor,ceiling));
  outline.splice(topEdge+1,0,...slidingTopTeeth(tabs,top,t).reverse());
  wall.height=top+t;
}

function slottedLidParts(width,depth,height,t) {
  const play=SLIDING_LID_PLAY, top=height-t, ceiling=top-t, floor=ceiling-t-play, stop=depth-2*t;
  const parts=generateProject('open-box',{width,depth,height,thickness:t}).parts;
  const run=depth-2*t;
  const tabs=slidingLidTabs(t,run);
  for (const wall of parts.slice(1)) {
    if (wall.id==='left' || wall.id==='right') slotSideWall(wall,floor,ceiling,stop,top,t,tabs);
    else shortenWall(wall,wall.id==='front' ? floor-0.2 : top);
  }
  parts.push(lidFrame(width,depth,height,t,tabs));
  parts.push(makePart('lid','Сдвижная крышка',width-2*play,stop-play,t,horizontal(play,0,floor)));
  return parts;
}

export function insertSlidingRail(wall,tabs,floor,t,right,id) {
  const [x,y,z]=wall.frame.origin;
  const side=wall.thickness, ledge=1.5*t;
  for (const [a,b] of tabs) wall.holes.push(rectangle(a-y,floor-t-z,b-a,t));
  const start=tabs[0][0]-(tabs[1][0]-tabs[0][0])/4;
  const end=tabs.at(-1)[1]+(tabs[1][0]-tabs[0][0])/4;
  const steps=edgeSteps(tabs.map(([a,b])=>[a-start,b-start]),side);
  const width=side+ledge, run=end-start;
  const outline=[[right?0:side,0],[right?ledge:width,0],
    ...(right?steps.map(([u,v])=>[ledge+v,u]):[]),
    [right?ledge:width,run],[right?0:side,run],
    ...(!right?steps.map(([u,v])=>[side-v,u]).reverse():[])];
  return makePart(id,`${right?'Правая':'Левая'} нижняя направляющая`,width,run,t,
    horizontal(right?x-ledge:x,start,floor-t),outline);
}

function insertedRailLidParts(width,depth,height,t) {
  const play=SLIDING_LID_PLAY, top=height-t, floor=top-t-play;
  const parts=generateProject('open-box',{width,depth,height,thickness:t}).parts;
  const [,front,rear,left,right]=parts;
  const tabs=slidingLidTabs(t,depth-2*t);
  shortenWall(front,floor-0.2);
  shortenWall(rear,top);
  for (const wall of [left,right]) {
    shortenWall(wall,top);
    const topEdge=wall.outline.findIndex(([,z])=>z===top);
    wall.outline.splice(topEdge+1,0,...slidingTopTeeth(tabs,top,t).reverse());
    wall.height=height;
    parts.push(insertSlidingRail(wall,tabs,floor,t,wall===right,'rail-'+wall.id+'-lower'));
  }
  parts.push(lidFrame(width,depth,height,t,tabs));
  parts.push(makePart('lid','Сдвижная крышка',width-2*t-2*play,depth-t-play,t,horizontal(t+play,0,floor)));
  return parts;
}

function phoneStandParts(width,depth,height,t) {
  const angle=25*Math.PI/180, s=Math.sin(angle), c=Math.cos(angle);
  const lipHeight=8, cradle=12, supportZ=25;
  const front=[cradle+lipHeight*s+2, supportZ];
  const top=[front[0]+(height-supportZ)*s/c,height];
  const lip=[front[0]-cradle*c, front[1]+cradle*s];
  const side=[[0,0],[depth,0],top,front,lip,[lip[0]-lipHeight*s,lip[1]+lipHeight*c],[0,lip[1]+lipHeight*c]];
  const backrest={origin:[t,front[0],front[1]],u:[1,0,0],v:[0,s,c],n:[0,-c,s]};
  // The usable face meets the side profile, with the thickness behind the face.
  backrest.origin[1]+=t*c;
  backrest.origin[2]-=t*s;
  return [
    makePart('left','Левая опора',depth,height,t,alongDepth(0,0,0),side),
    makePart('right','Правая опора',depth,height,t,alongDepth(width-t,0,0),side),
    makePart('backrest','Наклонная спинка',width-2*t,(height-supportZ)/c,t,backrest),
    makePart('brace','Нижняя поперечина',width-2*t,depth/3,t,horizontal(t,depth/2,0)),
  ];
}

function joinedPhoneStandParts(width,depth,height,t) {
  const parts=phoneStandParts(width,depth,height,t);
  const [left,right,backrest,brace]=parts;
  const [,ny,nz]=backrest.frame.n;
  backrest.frame.origin=[0,backrest.frame.origin[1]-ny*t/3,backrest.frame.origin[2]-nz*t/3];
  backrest.height-=2*t;
  brace.frame.origin=[0,depth/2,t/2];
  const rearAtBraceTop=depth+(left.outline[2][0]-depth)*1.5*t/height;
  brace.height=Math.min(brace.height,rearAtBraceTop-depth/2);

  for (const [part,intervals] of [
    [backrest,[[0.18,0.33],[0.58,0.73]]],
    [brace,[[0.25,0.75]]],
  ]) {
    const tabs=intervals.map(([a,b])=>[a*part.height,b*part.height]);
    const steps=edgeSteps(tabs,t);
    part.width=width;
    part.outline=[[t,0],[width-t,0],...steps.map(([v,inset])=>[width-t+inset,v]),
      [width-t,part.height],[t,part.height],...steps.map(([v,inset])=>[t-inset,v]).reverse()];
    for (const [a,b] of tabs) {
      const hole=rectangle(0,0,b-a,t).map(([v,n])=>toWorld(part.frame,[0,a+v],n).slice(1));
      left.holes.push(hole);
      right.holes.push(hole);
    }
  }
  return parts;
}

function shelfProfile(depth,t) {
  const s=0.5, c=Math.sqrt(3)/2, lip=20;
  const front=lip*s+2*t, length=(depth-front-2*t)/c;
  return {s,c,lip,front,length};
}

export function shelfSpacingRange({depth,height,thickness:t},shelfCount) {
  const {s,c,lip,length}=shelfProfile(depth,t);
  const heightBudget=height-3*t-length*s-lip*c;
  return {min:Math.ceil(2.5*t*10)/10,max:Math.floor(heightBudget/(shelfCount-1)*10)/10,
    automatic:heightBudget/shelfCount};
}

function displayShelfParts(width,depth,height,t,shelfCount=3,spacing=0) {
  const {s,c,lip,front,length}=shelfProfile(depth,t);
  const span=width-2*t;
  const slots=[], parts=[];
  for (let i=0;i<shelfCount;i++) {
    const z=t+1+(spacing ? i*spacing : i*(height-3*t-length*s-lip*c)/shelfCount);
    const shelf={origin:[0,front,z],u:[1,0,0],v:[0,c,s],n:[0,-s,c]};
    const edge={origin:[0,front,z],u:[1,0,0],v:[0,-s,c],n:[0,-c,-s]};
    for (const [key,name,size,frame] of [['shelf','Полка',length,shelf],['lip','Бортик',lip,edge]]) {
      const [a,b]=centerInterval(size,size/2);
      const outline=pencilGuideOutline(width,size,t,[a,b]);
      slots.push(rectangle(0,0,b-a,t).map(([u,v])=>toWorld(frame,[0,a+u],v).slice(1)));
      parts.push(makePart(`${key}-${i+1}`,`${name} ${i+1}`,width,size,t,frame,outline));
    }
  }
  return [
    makePart('left','Левая боковина',depth,height,t,alongDepth(0,0,0),rectangle(0,0,depth,height),slots),
    makePart('right','Правая боковина',depth,height,t,alongDepth(span+t,0,0),rectangle(0,0,depth,height),slots),
    ...parts,
  ];
}

function drawerCabinetParts(width,depth,height,t,engineVersion) {
  const play=0.6, w=width-2*t, d=depth-t, opening=(height-3*t)/2;
  const mid=t+opening, upper=mid+t, half=(w-t)/2;
  const parts=[
    makePart('base','Основание корпуса',w,d,t,horizontal(t,0,0)),
    makePart('top','Верх корпуса',w,d,t,horizontal(t,0,height-t)),
    makePart('shelf','Полка корпуса',w,d,t,horizontal(t,0,mid)),
    makePart('left','Левая боковина',d,height,t,alongDepth(0,0,0)),
    makePart('right','Правая боковина',d,height,t,alongDepth(width-t,0,0)),
    makePart('back','Задняя панель корпуса',width,height,t,alongWidth(depth,0)),
    makePart('partition','Верхняя перегородка',d,opening,t,alongDepth(t+half,0,upper)),
  ];
  for (const [i,x,z,available] of [[1,t,t,w],[2,t,upper,half],[3,t+half+t,upper,half]]) {
    const drawerWidth=available-2*play;
    const drawerHeight=opening-2*play;
    const drawer=generateProject('open-box',{width:drawerWidth,depth:d-2*play,height:drawerHeight,thickness:t},engineVersion);
    const pullWidth=Math.min(38,drawerWidth-2.5*t);
    const pullHeight=Math.min(10,drawerHeight/4,pullWidth/2);
    for (const part of drawer.parts) {
      part.id=`drawer-${i}-${part.id}`;
      part.name=`Ящик ${i} · ${part.name.toLowerCase()}`;
      const [px,py,pz]=part.frame.origin;
      part.frame.origin=[x+play+px,play+py,z+pz];
      if (part.id.endsWith('-front')) part.holes.push(capsule(drawerWidth/2,drawerHeight*0.63,pullWidth,pullHeight));
      parts.push(part);
    }
  }
  return parts;
}

function hingedBoxParts({width,depth,height,thickness:t,leaves},engineVersion) {
  const earRadius=1.2*t, axisOffset=2.5*t;
  const wallTop=Math.max(15,height-1.7*t), axisZ=height-earRadius;
  const parts=generateProject('open-box',{width,depth,height:wallTop,thickness:t}).parts;
  const axes=leaves===1 ? [axisOffset] : [axisOffset,width-axisOffset];
  const earTops=axes.flatMap(x=>[
    [x-earRadius,wallTop],
    ...Array.from({length:13},(_,i)=>{
      const angle=Math.PI*(1-i/12);
      return [x+earRadius*Math.cos(angle),axisZ+earRadius*Math.sin(angle)];
    }),
    [x+earRadius,wallTop],
  ]);
  for(const wall of parts.filter(part=>part.id==='front'||part.id==='back')){
    const topCorner=wall.outline.findIndex(([x,z])=>x===width && Math.abs(z-wallTop)<EPSILON);
    wall.outline.splice(topCorner+1,0,...earTops.slice().reverse());
    wall.height=height;
    wall.holes=axes.map(x=>circle(x,axisZ,0.69*t));
  }

  const start=1.2*t, pivot=axisOffset-start;
  const straightSeam=leaves===2 && engineVersion!==LEGACY_HINGED_BOX_ENGINE_VERSION;
  const fullCorners=leaves===1 && engineVersion===HINGED_BOX_ENGINE_VERSION;
  const largerGrip=leaves===1 && (fullCorners || engineVersion===LARGER_GRIP_ENGINE_VERSION);
  const overhang=fullCorners ? Math.max(3,Math.min(8,t)) : 0;
  const span=straightSeam ? width/2-start : (leaves===1 ? width : width/2)-start-(largerGrip?0:0.15*t)+overhang;
  const run=depth-0.2*t, inset=t, halfTab=0.35*t;
  const grip=fullCorners ? overhang : largerGrip ? 0.75*t
    : leaves===1 && engineVersion===SINGLE_LID_OVERLAP_ENGINE_VERSION ? 0.6*t : Math.min(1.3*t,span/5);
  const shoulder=span-grip;
  const gripHalf=Math.min((run-2*inset)/4,largerGrip?13:11);
  const gripRadius=Math.min(grip,(run-2*inset)/8);
  const first=run/2-gripHalf, last=run/2+gripHalf;
  const gripEdge=[...Array.from({length:5},(_,i)=>{
    const angle=(i/4-1)*Math.PI/2;
    return [shoulder+grip*Math.cos(angle),first+gripRadius*Math.sin(angle)];
  }),...Array.from({length:5},(_,i)=>{
    const angle=i/4*Math.PI/2;
    return [shoulder+grip*Math.cos(angle),last+gripRadius*Math.sin(angle)];
  })];
  const withEars=leaves===2 && engineVersion!==LEGACY_HINGED_BOX_ENGINE_VERSION && engineVersion!==STRAIGHT_SEAM_ENGINE_VERSION;
  const extension=withEars ? 0.1*t+Math.max(3,Math.min(8,t)) : fullCorners ? 0.1*t : 0;
  const earHalfWidth=Math.min(11,span/3);
  const frontEar=withEars ? [...Array.from({length:8},(_,i)=>{
    const angle=i*Math.PI/16;
    return [span-earHalfWidth*Math.cos(angle),inset-(inset+extension)*Math.sin(angle)];
  }),[span,-extension]] : [[span,inset]];
  const seam=[...frontEar,...frontEar.slice().reverse().map(([x,y])=>[x,run-y])];
  // Widen the lid beyond the hinge ears so the free corners cover both wall ends.
  const freeEdge=fullCorners
    ? [[3*t,inset],[4*t,-extension],[shoulder,-extension],...gripEdge,
      [shoulder,run+extension],[4*t,run+extension],[3*t,run-inset]]
    : [[shoulder,inset],...gripEdge,[shoulder,run-inset]];
  const outline=[
    [0,inset],[pivot-halfTab,inset],[pivot-halfTab,0],[pivot+halfTab,0],
    [pivot+halfTab,inset],
    ...(straightSeam ? seam : freeEdge),
    [pivot+halfTab,run-inset],[pivot+halfTab,run],
    [pivot-halfTab,run],[pivot-halfTab,run-inset],[0,run-inset],
  ];
  for(const [index,direction] of [1,-1].slice(0,leaves).entries()){
    const frame={
      origin:[direction===1 ? start : width-start,(direction===1 ? 0.1*t : depth-0.1*t)-direction*extension,wallTop],
      u:[direction,0,0],v:[0,direction,0],n:[0,0,1],
    };
    const name=leaves===1 ? 'Створка' : index===0 ? 'Левая створка' : 'Правая створка';
    parts.push(makePart(`leaf-${index+1}`,name,span,run+2*extension,t,frame,outline.map(([x,y])=>[x,y+extension])));
  }
  return parts;
}

/** Open the leaves for display while retaining the saved contours and closed assembly. */
export function openHingedBox(model) {
  if(model.templateId!=='hinged-box')return model;
  const angle=125*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
  const parts=model.parts.map(part=>{
    if(!part.id.startsWith('leaf-'))return part;
    const direction=part.frame.u[0], t=part.thickness, pivot=1.3*t;
    const axis=toWorld(part.frame,[pivot,0],t/2);
    const u=[direction*c,0,s], n=[-direction*s,0,c];
    const origin=axis.map((value,i)=>value-pivot*u[i]-t/2*n[i]);
    return {...part,frame:{origin,u,v:part.frame.v,n}};
  });
  return {...model,parts};
}

function giftBagParts(width,depth,height,t,withClips) {
  const body = (height-t)*0.74;
  const taper = Math.min(depth*(withClips?0.52:0.32),body*(withClips?0.37:0.28));
  const angle = Math.atan2(taper,body);
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const frontFrame = {origin:[0,t*cos,t],u:[1,0,0],v:[0,sin,cos],n:[0,-cos,sin]};
  const backFrame = alongWidth(depth,t);
  const sideXs = [t,width-2*t];
  const intervals = [[0.19,0.29],[0.70,0.80]];
  const frontSpan = body/cos;
  const clips = [0.27,0.78].map(center=>[center*frontSpan-0.45*t,center*frontSpan+0.45*t]);
  const panel = (id,name,frame,span,total) => {
    const rise = total-span;
    const left = width*0.17, right = width-left;
    const radius = Math.min(rise*0.85,width*0.14);
    const shoulder = total-radius;
    const corner = (x,start) => Array.from({length:9},(_,i)=>{
      const a = start+i*Math.PI/16;
      return [round(x+radius*Math.cos(a)),round(shoulder+radius*Math.sin(a))];
    });
    const outline = [[0,0],[width,0],[width,span],[right,span],
      ...corner(right-radius,0),...corner(left+radius,Math.PI/2),[left,span],[0,span]];
    const grip = capsule(width/2,span+rise*0.40,width*(withClips?0.53:0.49),Math.min(rise*0.50,width*0.20))
      .map(point=>point.map(round));
    const slots = sideXs.flatMap(x=>withClips && id==='front'
      ? clips.map(([a,b])=>rectangle(x-0.04*t,a-0.25*t,1.08*t,b-a+0.29*t))
      : intervals.map(([a,b])=>rectangle(x,a*span,t,(b-a)*span)));
    return makePart(id,name,width,round(total),t,frame,outline,[grip,...slots]);
  };
  const floorIntervals = (withClips?[[0.20,0.29],[0.45,0.55],[0.71,0.80]]:[[0.34,0.67]])
    .map(([a,b])=>[depth*a,depth*b]);
  const bottom = makePart('bottom','Дно',width,depth,t,horizontal(0,0,0),undefined,
    sideXs.flatMap(x=>floorIntervals.map(([a,b])=>rectangle(x,a,t,b-a))));
  const frontEdge = (f,offset=0) => [t*cos+f*taper-offset*cos,f*body+offset*sin];
  const frontClips = clips.slice().reverse().flatMap(([a,b])=>{
    // Slits above and below the tongue let its free end move down along the panel.
    const gap = 0.30*t;
    const beam = Math.min(5*t,(depth-t-frontEdge(b/frontSpan)[0])*0.55,(a-gap)*cos/sin*0.8);
    return [[b+gap,0],[b+gap,-beam],[b,-beam],[b,1.07*t],
      [b+0.22*t,1.07*t],[b,1.55*t],[a+0.13*t,1.55*t],[a,-0.02*t],
      [a,-beam],[a-gap,-beam],[a-gap,0]].map(([v,n])=>frontEdge(v/frontSpan,n));
  });
  const side = [[t*cos,0],...floorIntervals.flatMap(([a,b])=>[[a,0],[a,-t],[b,-t],[b,0]]),[depth-t,0],
    ...intervals.flatMap(([a,b])=>[[depth-t,a*body],[depth,a*body],[depth,b*body],[depth-t,b*body]]),
    [depth-t,body],frontEdge(1),
    ...(withClips?frontClips:intervals.slice().reverse().flatMap(([a,b])=>[frontEdge(b),frontEdge(b,t),frontEdge(a,t),frontEdge(a)])),
  ];
  const sideMin = Math.min(...side.map(([y])=>y));
  return [
    bottom,
    panel('back','Задняя панель с ручкой',backFrame,body,height-t),
    panel('front','Съёмная панель с ручкой',frontFrame,frontSpan,(height-t-t*sin)/cos),
    ...sideXs.map((x,i)=>makePart(i===0?'left':'right',i===0?'Левая боковина':'Правая боковина',
      depth-sideMin,body+t,t,alongDepth(x,sideMin,0),side.map(([y,z])=>[y-sideMin,z+t]))),
  ];
}

const addedTemplates={
  'sliding-lid-box':slidingLidParts,
  'phone-stand':phoneStandParts,
  'display-shelf':displayShelfParts,
  'drawer-cabinet':drawerCabinetParts,
};

/** @returns {{templateId:string,engineVersion:string,units:string,params:object,parts:Part[]}} */
const templateVersions={'sliding-lid-box':INSERTED_RAIL_ENGINE_VERSION,'phone-stand':JOINED_PHONE_ENGINE_VERSION,'display-shelf':SHELF_SPACING_ENGINE_VERSION,'hinged-box':HINGED_BOX_ENGINE_VERSION,'gift-bag':GIFT_BAG_ENGINE_VERSION};
export function generateProject(templateId = 'organizer', input = {}, engineVersion = templateVersions[templateId] ?? ENGINE_VERSION) {
  if (!SUPPORTED_ENGINE_VERSIONS.includes(engineVersion)) {
    fail([issue('engineVersion','Версия геометрического ядра проекта не поддерживается.')]);
  }
  const errors = validateParams(templateId, input, engineVersion);
  if (errors.length) fail(errors);
  const definition = TEMPLATES.find(item => item.id === templateId);
  const {width,depth,height,thickness:t,dividers} = {...definition.defaults, ...input};
  const params = {width,depth,height,thickness:t,dividers:templateId === 'organizer' ? dividers : 0};
  const bagVersion=[LEGACY_GIFT_BAG_ENGINE_VERSION,GIFT_BAG_ENGINE_VERSION].includes(engineVersion);
  if (templateId==='gift-bag' || bagVersion) {
    if (templateId!=='gift-bag' || !bagVersion) {
      fail([issue('engineVersion','Версия ядра несовместима с подарочной сумкой.')]);
    }
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts:giftBagParts(width,depth,height,t,engineVersion===GIFT_BAG_ENGINE_VERSION)};
  }
  const hingedVersion=HINGED_BOX_ENGINE_VERSIONS.includes(engineVersion);
  if (templateId==='hinged-box' || hingedVersion) {
    if (templateId!=='hinged-box' || !hingedVersion) {
      fail([issue('engineVersion','Версия ядра несовместима со шкатулкой с откидной крышкой.')]);
    }
    params.leaves=input.leaves ?? (engineVersion===HINGED_BOX_ENGINE_VERSION || engineVersion===LARGER_GRIP_ENGINE_VERSION ? definition.defaults.leaves : 2);
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts:hingedBoxParts(params,engineVersion)};
  }
  if ([FOUR_SHELF_ENGINE_VERSION,VARIABLE_SHELF_ENGINE_VERSION,SHELF_SPACING_ENGINE_VERSION].includes(engineVersion)) {
    if (templateId!=='display-shelf') fail([issue('engineVersion','Эта версия ядра предназначена для витрины.')]);
    const shelfCount=engineVersion===FOUR_SHELF_ENGINE_VERSION ? 4 : input.shelves ?? SHELF_COUNT.default;
    if (engineVersion!==FOUR_SHELF_ENGINE_VERSION) params.shelves=shelfCount;
    if (engineVersion===SHELF_SPACING_ENGINE_VERSION) params.shelfSpacing=input.shelfSpacing ?? 0;
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts:displayShelfParts(width,depth,height,t,shelfCount,params.shelfSpacing)};
  }
  if (engineVersion===JOINED_PHONE_ENGINE_VERSION) {
    if (templateId!=='phone-stand') fail([issue('engineVersion','Эта версия ядра предназначена для подставки с шипами.')]);
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts:joinedPhoneStandParts(width,depth,height,t)};
  }
  if ([FRAMED_LID_ENGINE_VERSION,SLOTTED_LID_ENGINE_VERSION,INSERTED_RAIL_ENGINE_VERSION].includes(engineVersion)) {
    if (templateId!=='sliding-lid-box') fail([issue('engineVersion','Эта версия ядра предназначена для коробки с рамкой.')]);
    const build=engineVersion===INSERTED_RAIL_ENGINE_VERSION ? insertedRailLidParts :
      engineVersion===SLOTTED_LID_ENGINE_VERSION ? slottedLidParts : framedLidParts;
    const parts=build(width,depth,height,t);
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts};
  }
  if (Object.hasOwn(addedTemplates,templateId)) {
    if (engineVersion!==ENGINE_VERSION) fail([issue('engineVersion','Этот шаблон требует актуальную версию ядра.')]);
    const parts=addedTemplates[templateId](width,depth,height,t);
    return {engineVersion,projectVersion:PROJECT_VERSION,units:'mm',templateId,params,parts};
  }
  const hasLid = templateId === 'lidded-box';
  const hasLidStops = hasLid && engineVersion === ENGINE_VERSION;
  const hasGuideTenons = templateId === 'pencil-cup' && engineVersion === ENGINE_VERSION;
  const innerWidth = width-2*t, innerDepth = depth-2*t;
  const wallHeight = height-t*(hasLid ? 2 : 1);
  const bands = Math.min(51, Math.max(3, 2*Math.floor(wallHeight/(6*t))+1));
  const joinedBottom = engineVersion !== LEGACY_ENGINE_VERSION;
  const widthSteps = joinedBottom ? edgeSteps(bottomJointIntervals(width,t),t) : [];
  const depthSteps = joinedBottom ? edgeSteps(bottomJointIntervals(depth,t),t) : [];
  const bottom = makePart('bottom','Дно',width,depth,t,horizontal(0,0,0),notchedPanel(width,depth,widthSteps,depthSteps));
  const parts = [bottom];
  const handleWidth = Math.min(90,depth*0.48);
  const handles = templateId === 'tray'
    ? [capsule(depth/2,wallHeight*0.62,handleWidth,Math.min(24,wallHeight*0.33,handleWidth/2))]
    : [];
  const wallOriginZ = joinedBottom ? 0 : t;
  const lidStops = centerInterval(depth,innerDepth/2);
  const guideTabs = centerInterval(innerDepth,innerDepth/3);
  const guideLevel = height-2*t;
  const sideTop = hasLidStops ? edgeSteps([lidStops],t) : [];
  const frontTop = hasLidStops ? lidGrip(width,t,wallHeight) : [];
  for (const [id,name,span,frame,fullFirst,holes,steps,top] of [
    ['front','Передняя стенка',width,alongWidth(t,wallOriginZ),true,[],widthSteps,frontTop],
    ['back','Задняя стенка',width,alongWidth(depth,wallOriginZ),true,[],widthSteps,[]],
    ['left','Левая стенка',depth,alongDepth(0,0,wallOriginZ),false,handles,depthSteps,sideTop],
    ['right','Правая стенка',depth,alongDepth(width-t,0,wallOriginZ),false,handles,depthSteps,sideTop],
  ]) {
    const cornerOutline = fingerWall(span,wallHeight,t,bands,fullFirst);
    cornerOutline.splice(2*bands,0,...top.map(([u,v]) => [u,wallHeight+v]).reverse());
    const outline = joinedBottom
      ? [...cornerOutline.map(([u,v]) => [u,v+t]), ...steps.map(([u,v]) => [u,t-v])]
      : cornerOutline;
    const wallHoles = joinedBottom ? holes.map(ring => ring.map(([u,v]) => [u,v+t])) : holes;
    if (hasGuideTenons && !fullFirst) {
      const [a,b] = guideTabs;
      wallHoles.push(rectangle(t+a,guideLevel,b-a,t));
    }
    const blankHeight = (joinedBottom ? wallHeight+t : wallHeight) + (hasLidStops && !fullFirst ? t : 0);
    parts.push(makePart(id,name,span,blankHeight,t,frame,outline,wallHoles));
  }
  if (templateId === 'organizer') {
    const gap = (innerWidth-dividers*t)/(dividers+1);
    const tabs = [0.18,0.65].map(ratio => [ratio*innerDepth,(ratio+0.17)*innerDepth]);
    for (let i=0;i<dividers;i++) {
      const x = t+(i+1)*gap+i*t, dividerHeight = t+wallHeight*0.86;
      const outline = [[0,t]];
      for (const [a,b] of tabs) {
        outline.push([a,t],[a,0],[b,0],[b,t]);
        bottom.holes.push(rectangle(x,t+a,t,b-a));
      }
      outline.push([innerDepth,t],[innerDepth,dividerHeight],[0,dividerHeight]);
      parts.push(makePart(`divider-${i+1}`,`Перегородка ${i+1}`,innerDepth,dividerHeight,t,alongDepth(x,t,0),outline));
    }
  }
  if (hasLid) {
    const clearance = 0.35;
    const [a,b] = lidStops;
    const stops = hasLidStops ? edgeSteps([[a-clearance,b+clearance]],t+clearance) : [];
    parts.push(makePart('lid','Крышка',width,depth,t,horizontal(0,0,height-t),notchedPanel(width,depth,[],stops)));
    if (!hasLidStops) {
      parts.push(makePart('lid-insert','Вставка крышки',innerWidth-2*clearance,innerDepth-2*clearance,t,horizontal(t+clearance,t+clearance,height-2*t)));
    }
  }
  if (templateId === 'pencil-cup') {
    const holes = [];
    for (let row=0;row<3;row++) {
      for (let col=0;col<3;col++) holes.push(circle((hasGuideTenons?t:0)+innerWidth*(col+0.5)/3,innerDepth*(row+0.5)/3,5));
    }
    const guide = hasGuideTenons
      ? makePart('pencil-guide','Панель для карандашей',width,innerDepth,t,horizontal(0,t,guideLevel),pencilGuideOutline(width,innerDepth,t,guideTabs),holes)
      : makePart('pencil-guide','Вставка для карандашей',innerWidth,innerDepth,t,horizontal(t,t,height-t),rectangle(0,0,innerWidth,innerDepth),holes);
    parts.push(guide);
  }
  return {engineVersion, projectVersion:PROJECT_VERSION, units:'mm', templateId, params, parts};
}

/** Convert local face coordinates and extrusion distance to assembly space. */
export function toWorld(frame, [x,y], z = 0) {
  return frame.origin.map((origin,i) => origin + frame.u[i]*x + frame.v[i]*y + frame.n[i]*z);
}

export function ringArea(ring) {
  let twiceArea = 0;
  for (let i=0;i<ring.length;i++) {
    const a=ring[i], b=ring[(i+1)%ring.length];
    twiceArea += a[0]*b[1]-a[1]*b[0];
  }
  return Math.abs(twiceArea/2);
}

export function partArea(part) {
  return ringArea(part.outline) - part.holes.reduce((sum,hole) => sum+ringArea(hole),0);
}

const orient = (a,b,p) => (b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
const sign = value => Math.abs(value)<=EPSILON ? 0 : Math.sign(value);
function onSegment(a,b,p) {
  return !sign(orient(a,b,p)) && p.every((v,i) => v>=Math.min(a[i],b[i])-EPSILON && v<=Math.max(a[i],b[i])+EPSILON);
}
function intersects(a,b,c,d) {
  // Orthogonal panels have many segments on opposite faces of the bounding box.
  if (Math.max(a[0],b[0])+EPSILON<Math.min(c[0],d[0]) || Math.max(c[0],d[0])+EPSILON<Math.min(a[0],b[0])
    || Math.max(a[1],b[1])+EPSILON<Math.min(c[1],d[1]) || Math.max(c[1],d[1])+EPSILON<Math.min(a[1],b[1])) return false;
  const s1=sign(orient(a,b,c)), s2=sign(orient(a,b,d)), s3=sign(orient(c,d,a)), s4=sign(orient(c,d,b));
  return (s1*s2<0 && s3*s4<0) || onSegment(a,b,c) || onSegment(a,b,d) || onSegment(c,d,a) || onSegment(c,d,b);
}
function inside(ring, [x,y]) {
  let odd = false;
  for (let i=0;i<ring.length;i++) {
    const [ax,ay]=ring[i], [bx,by]=ring[(i+1)%ring.length];
    if ((ay>y)!==(by>y) && x<(bx-ax)*(y-ay)/(by-ay)+ax) odd=!odd;
  }
  return odd;
}
function ringsTouch(a,b) {
  return a.some((p,i) => b.some((q,j) => intersects(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
}
function simpleRing(ring) {
  if (!Array.isArray(ring) || ring.length<3 || ring.length>1000) return false;
  if (ring.some(p => !Array.isArray(p) || p.length!==2 || !p.every(Number.isFinite))) return false;
  const area=ringArea(ring);
  if (!Number.isFinite(area) || area<EPSILON) return false;
  for (let i=0;i<ring.length;i++) {
    const next = (i+1)%ring.length;
    if (distance(ring[i],ring[next])<EPSILON) return false;
    for (let j=i+2;j<ring.length;j++) {
      if ((j+1)%ring.length===i) continue;
      if (intersects(ring[i],ring[next],ring[j],ring[(j+1)%ring.length])) return false;
    }
  }
  return true;
}
function validFrame(frame) {
  if (!frame || ![frame.origin,frame.u,frame.v,frame.n].every(v => Array.isArray(v) && v.length===3 && v.every(Number.isFinite))) return false;
  const {u,v,n} = frame;
  return [u,v,n].every(axis => Math.abs(Math.hypot(...axis)-1)<EPSILON)
    && [0,1,2].every(i => Math.abs(u[(i+1)%3]*v[(i+2)%3]-u[(i+2)%3]*v[(i+1)%3]-n[i])<EPSILON);
}

/** Independent checks on explicit rings and transforms, including imported model data. */
export function validateGeometry(model) {
  const errors=[];
  if (model?.units!=='mm') errors.push(issue('units','Единицы геометрии должны быть миллиметрами.'));
  if (!Array.isArray(model?.parts) || model.parts.length===0 || model.parts.length>100) return [...errors,issue('parts','Некорректный список деталей.')];
  let vertices=0;
  for (const part of model.parts) {
    if (!Array.isArray(part?.holes) || part.holes.length>100) return [...errors,issue('parts','Повреждён список отверстий.')];
    for (const ring of [part.outline,...part.holes]) {
      if (!Array.isArray(ring) || ring.length>1000) return [...errors,issue('parts','Повреждён контур детали.')];
      vertices+=ring.length;
      if (vertices>6000) return [...errors,issue('parts','Для этого ядра превышен лимит в 6000 вершин.')];
    }
  }
  const ids=new Set();
  for (const part of model.parts) {
    if (!part || typeof part!=='object') { errors.push(issue('parts','Повреждена запись детали.')); continue; }
    const id=part.id;
    if (typeof id!=='string' || !id || ids.has(id)) errors.push(issue('parts','Идентификаторы деталей должны быть уникальными.'));
    ids.add(id);
    if (!validFrame(part.frame)) errors.push(issue(id,'Проверьте систему координат детали.'));
    if (![part.width,part.height,part.thickness].every(x => Number.isFinite(x) && x>0)) errors.push(issue(id,'Размеры детали должны быть положительными.'));
    if (!simpleRing(part.outline)) { errors.push(issue(id,'Внешний контур повреждён или пересекает себя.')); continue; }
    const xs=part.outline.map(p=>p[0]), ys=part.outline.map(p=>p[1]);
    if ([Math.min(...xs),Math.min(...ys),Math.max(...xs)-part.width,Math.max(...ys)-part.height].some(v=>Math.abs(v)>EPSILON)) {
      errors.push(issue(id,'Габариты детали расходятся с внешним контуром.'));
    }
    if (!Array.isArray(part.holes) || part.holes.length>100 || !part.holes.every(simpleRing)) {
      errors.push(issue(id,'Проверьте замкнутые контуры отверстий.')); continue;
    }
    for (let i=0;i<part.holes.length;i++) {
      const hole=part.holes[i];
      if (ringsTouch(part.outline,hole) || !inside(part.outline,hole[0])) errors.push(issue(id,'Отверстие выходит за контур детали.'));
      for (let j=0;j<i;j++) {
        const other=part.holes[j];
        if (ringsTouch(hole,other) || inside(hole,other[0]) || inside(other,hole[0])) {
          errors.push(issue(id,'Отверстия пересекаются.'));break;
        }
      }
    }
  }
  return errors;
}

// Leave room for independent rounding of exported coordinates at six decimals.
const MIN_CUT_GAP = 0.000002;
const cutCoordinate = value => Number(value.toFixed(6));

function offsetRing(ring, offset) {
  const winding=Math.sign(ring.reduce((sum,[x,y],i)=>{
    const [nx,ny]=ring[(i+1)%ring.length];
    return sum+x*ny-y*nx;
  },0));
  const edges=ring.map(([x,y],i)=>{
    const [nx,ny]=ring[(i+1)%ring.length];
    const dx=nx-x,dy=ny-y;
    const length=Math.hypot(dx,dy);
    return [dx/length,dy/length];
  });
  const moved=ring.map(([x,y],i)=>{
    const [dx,dy]=edges[i], [px,py]=edges[(i+edges.length-1)%edges.length];
    // Intersect the two shifted edge lines at their shared corner.
    const projection=1+dx*px+dy*py;
    if(projection<=EPSILON)throw new RangeError('Нельзя сместить контур возле острого разворота.');
    const shift=offset*winding/projection;
    return [x+(dy+py)*shift,y-(dx+px)*shift];
  });
  // An inset can pass through a narrow slot and produce a simple polygon with reversed edges.
  if (edges.some(([dx,dy],i)=>{
    const [x,y]=moved[i], [nx,ny]=moved[(i+1)%moved.length];
    return cutCoordinate((nx-x)*dx+(ny-y)*dy)<=EPSILON;
  })) throw new RangeError('После компенсации исчезает участок контура. Уменьшите ширину реза.');
  return moved;
}

/** Derive cutting paths from the nominal snapshot in a local origin at the cut bounds. */
export function cuttingModel(model, kerf=0) {
  if (!Number.isFinite(kerf) || kerf<0) throw new RangeError('Введите неотрицательную ширину реза в миллиметрах.');
  if (kerf===0) return model;
  const issues=validateGeometry(model);
  if (issues.length) fail(issues);
  const parts=model.parts.map(part=>{
    try {
      const outer=offsetRing(part.outline,kerf/2);
      const left=Math.min(...outer.map(p=>p[0])), top=Math.min(...outer.map(p=>p[1]));
      const normalize=ring=>ring.map(([x,y])=>[cutCoordinate(x-left),cutCoordinate(y-top)]);
      const outline=normalize(outer);
      const holes=part.holes.map(ring=>normalize(offsetRing(ring,-kerf/2)));
      return {...part,outline,holes,width:Math.max(...outline.map(p=>p[0])),height:Math.max(...outline.map(p=>p[1]))};
    } catch (error) {
      throw new RangeError('Деталь «'+part.name+'». '+error.message);
    }
  });
  const errors=validateGeometry({...model,parts});
  if (errors.length) {
    const error=errors[0], part=parts.find(p=>p.id===error.field);
    throw new RangeError('Компенсация реза'+(part?' · деталь «'+part.name+'»':'')+'. '+error.message+' Уменьшите ширину реза.');
  }
  return {...model,parts};
}

/** Place bounding rectangles on shelves, largest height first. Grain direction is preserved. */
export function layoutParts(model, options = {}) {
  const {sheetWidth=600,sheetHeight=400,gap=4,margin=5,quantity=1,kerf=0}=options;
  if (![sheetWidth,sheetHeight].every(v=>within(v,1,20000)) || ![gap,margin].every(v=>within(v,0,2000))
    || !Number.isInteger(quantity) || !within(quantity,1,100)) fail([issue('layout','Проверьте размеры листа, отступы и количество изделий (1–100).')]);
  const cut=cuttingModel(model,kerf);
  if (cut===model) {
    const errors=validateGeometry(model);
    if (errors.length) fail(errors);
  }
  const usableWidth=sheetWidth-2*margin, usableHeight=sheetHeight-2*margin;
  const clearance=kerf>0?Math.max(gap,MIN_CUT_GAP):gap;
  const parts=[...cut.parts].sort((a,b) => b.height-a.height || b.width-a.width || (a.id<b.id ? -1 : 1));
  const sheets=[];
  for (const part of parts) {
    if (part.width>usableWidth+EPSILON || part.height>usableHeight+EPSILON) fail([issue(part.id,`Деталь «${part.name}» не помещается на лист. Увеличьте размер листа или уменьшите отступ.`)]);
    for (let copy=1;copy<=quantity;copy++) {
      let targetSheet, targetShelf;
      for (const sheet of sheets) {
        if (sheet.thickness!==part.thickness) continue;
        const shelf=sheet.shelves.find(s=>part.height<=s.height+EPSILON && s.nextX+part.width<=sheetWidth-margin+EPSILON);
        if (shelf) { targetSheet=sheet; targetShelf=shelf; break; }
        if (sheet.nextY+part.height<=sheetHeight-margin+EPSILON) { targetSheet=sheet; break; }
      }
      if (!targetSheet) {
        targetSheet={index:sheets.length,thickness:part.thickness,placements:[],shelves:[],nextY:margin};
        sheets.push(targetSheet);
      }
      if (!targetShelf) {
        targetShelf={y:targetSheet.nextY,height:part.height,nextX:margin};
        targetSheet.shelves.push(targetShelf);
        targetSheet.nextY+=part.height+clearance;
      }
      targetSheet.placements.push({partId:part.id,x:targetShelf.nextX,y:targetShelf.y,width:part.width,height:part.height,copy,rotation:0});
      targetShelf.nextX+=part.width+clearance;
    }
  }
  const area=model.parts.reduce((sum,part)=>sum+partArea(part),0)*quantity;
  const available=sheets.length*sheetWidth*sheetHeight;
  return {sheets:sheets.map(({index,placements})=>({index,placements})),sheetWidth,sheetHeight,gap,margin,quantity,area,...(kerf>0?{kerf}:{}),
    utilization:round(100*area/available),remainingArea:available-area};
}

export function validateLayout(model,layout) {
  if (!Array.isArray(layout?.sheets) || !layout.sheets.length) return [issue('layout','Раскладка не содержит листов.')];
  const {margin,gap,quantity,sheetWidth,sheetHeight}=layout;
  if (![sheetWidth,sheetHeight].every(v=>within(v,1,20000)) || ![gap,margin].every(v=>within(v,0,2000))
    || !Number.isInteger(quantity) || !within(quantity,1,100)) return [issue('layout','Некорректные параметры листа.')];
  if (!Array.isArray(model?.parts) || model.parts.length>100 || !model.parts.every(p=>p && typeof p.id==='string')) return [issue('layout','Повреждён список деталей проекта.')];
  let cut;
  try { cut=cuttingModel(model,layout.kerf); }
  catch (error) { return [issue('kerf',error.message)]; }
  const errors=[], seen=new Set(), parts=new Map(cut.parts.map(p=>[p.id,p]));
  const expected=parts.size*quantity;
  if (layout.sheets.length>expected) return [issue('layout','В раскладке лишние листы.')];
  let total=0;
  for (const [index,sheet] of layout.sheets.entries()) {
    if (sheet?.index!==index || !Array.isArray(sheet.placements) || !sheet.placements.length) return [issue('layout','Повреждён список размещений.')];
    total+=sheet.placements.length;
    if (new Set(sheet.placements.map(p=>parts.get(p?.partId)?.thickness)).size>1) errors.push(issue('layout','На одном листе размещены детали разной толщины.'));
    if (total>expected) return [issue('layout','В раскладке лишние размещения.')];
    for (const [i,p] of sheet.placements.entries()) {
      const part=parts.get(p?.partId);
      if (!part || !Number.isInteger(p.copy) || !within(p.copy,1,quantity) || p.rotation!==0 || ![p.x,p.y,p.width,p.height].every(Number.isFinite)) {
        errors.push(issue('layout','Повреждено размещение детали.')); continue;
      }
      const key=JSON.stringify([p.partId,p.copy]);
      if (seen.has(key)) errors.push(issue(p.partId,'Деталь размещена повторно.'));
      seen.add(key);
      if (Math.abs(p.width-part.width)>EPSILON || Math.abs(p.height-part.height)>EPSILON) errors.push(issue(p.partId,'Неверные габариты размещения.'));
      if (p.x<margin-EPSILON || p.y<margin-EPSILON || p.x+p.width>sheetWidth-margin+EPSILON || p.y+p.height>sheetHeight-margin+EPSILON) {
        errors.push(issue(p.partId,'Лист '+(index+1)+' · деталь «'+part.name+'» выходит за рабочую область листа.'));
      }
      for (let j=0;j<i;j++) {
        const other=sheet.placements[j];
        if (!other) continue;
        const separated = p.x+p.width+gap<=other.x+EPSILON || other.x+other.width+gap<=p.x+EPSILON
          || p.y+p.height+gap<=other.y+EPSILON || other.y+other.height+gap<=p.y+EPSILON;
        const separatedAfterRounding=!layout.kerf
          || cutCoordinate(p.x+p.width)<cutCoordinate(other.x) || cutCoordinate(other.x+other.width)<cutCoordinate(p.x)
          || cutCoordinate(p.y+p.height)<cutCoordinate(other.y) || cutCoordinate(other.y+other.height)<cutCoordinate(p.y);
        if (!separated || !separatedAfterRounding) {
          errors.push(issue(p.partId,'Лист '+(index+1)+' · между деталью «'+part.name+'» и соседней траекторией недостаточно места.'));
          break;
        }
      }
    }
  }
  if (seen.size!==parts.size*quantity) errors.push(issue('layout','Раскладка содержит неполный комплект деталей.'));
  return errors;
}

/** Adapter for future versioned generators backed by other geometric kernels. */
export const geometryEngine = Object.freeze({version:ENGINE_VERSION, templates:TEMPLATES, generate:generateProject, validate:validateGeometry});
