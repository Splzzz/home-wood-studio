import {cuttingModel, layoutParts, partArea, toWorld, validateGeometry, validateLayout} from './engine.js';

const number = value => String(Number(value.toFixed(6)));
const xml = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));

function checked(issues) {
  if (issues.length) throw new RangeError(issues.map(issue => issue.message).join(' '));
}
/** Resolve the sheet to the same explicit rings used by the studio. */
function sheetGeometry(model, layout, sheetIndex) {
  checked(validateGeometry(model));
  checked(validateLayout(model,layout));
  const sheet=layout.sheets[sheetIndex];
  if (!Number.isInteger(sheetIndex) || !sheet) throw new RangeError('Укажите существующий лист.');
  const parts=new Map(cuttingModel(model,layout.kerf).parts.map(part=>[part.id,part]));
  return {width:layout.sheetWidth,height:layout.sheetHeight,items:sheet.placements.map(p=>({part:parts.get(p.partId),x:p.x,y:p.y,copy:p.copy}))};
}
function singlePart(model,id,kerf) {
  checked(validateGeometry(model));
  const part=cuttingModel(model,kerf).parts.find(p=>p.id===id);
  if (!part) throw new RangeError('Выберите существующую деталь.');
  return {width:part.width,height:part.height,items:[{part,x:0,y:0,copy:1}]};
}

function svg({width,height,items}) {
  const rows=[`<svg xmlns="http://www.w3.org/2000/svg" width="${number(width)}mm" height="${number(height)}mm" viewBox="0 0 ${number(width)} ${number(height)}">`,
    '  <g id="CUT" fill="none" stroke="#000000" stroke-width="0.1">'];
  for (const {part,x,y,copy} of items) {
    rows.push(`    <g data-part="${xml(part.id)}" data-copy="${copy}">`);
    for (const [index,ring] of [part.outline,...part.holes].entries()) {
      const d=ring.map(([px,py],i)=>`${i===0?'M':'L'}${number(x+px)} ${number(y+py)}`).join(' ')+' Z';
      rows.push(`      <path data-contour="${index===0?'outer':'hole'}" d="${d}"/>`);
    }
    rows.push('    </g>');
  }
  rows.push('  </g>','</svg>');
  return rows.join('\n');
}

/** One true-size sheet, without borders, labels or a repeated closure segment. */
export function exportSVG(model,layout=layoutParts(model),sheetIndex=0) {
  return svg(sheetGeometry(model,layout,sheetIndex));
}
export function exportPartSVG(model,id,kerf=0) {
  return svg(singlePart(model,id,kerf));
}

/** ASCII DXF R2000, explicitly in millimetres. The CAD Y axis points upwards. */
function dxf({height,items}) {
  const tags=[];
  const put=(code,value)=>tags.push(String(code),String(value));
  const section=name=>{put(0,'SECTION');put(2,name);};
  const table=(name,handle,count)=>{
    put(0,'TABLE');put(2,name);put(5,handle);put(330,'0');put(100,'AcDbSymbolTable');put(70,count);
  };
  const symbol=(name,handle,owner,subclass)=>{
    put(0,name);put(5,handle);put(330,owner);put(100,'AcDbSymbolTableRecord');put(100,subclass);
  };
  const blockRecords=[['*Model_Space','20','21','22'],['*Paper_Space','23','24','25']];
  section('HEADER');
  put(9,'$ACADVER');put(1,'AC1015');put(9,'$INSUNITS');put(70,4);
  put(9,'$MEASUREMENT');put(70,1);put(9,'$HANDSEED');put(5,'FFFFFF');
  put(0,'ENDSEC');
  section('TABLES');
  table('LTYPE','5',1);
  symbol('LTYPE','10','5','AcDbLinetypeTableRecord');put(2,'CONTINUOUS');put(70,0);put(3,'Solid line');
  put(72,65);put(73,0);put(40,0);put(0,'ENDTAB');
  table('LAYER','2',2);
  for (const [name,handle] of [['0','11'],['CUT','12']]) {
    symbol('LAYER',handle,'2','AcDbLayerTableRecord');put(2,name);put(70,0);put(62,7);put(6,'CONTINUOUS');
  }
  put(0,'ENDTAB');
  table('BLOCK_RECORD','1',2);
  for (const [name,handle] of blockRecords) {
    symbol('BLOCK_RECORD',handle,'1','AcDbBlockTableRecord');put(2,name);
  }
  put(0,'ENDTAB');put(0,'ENDSEC');
  section('BLOCKS');
  for (const [name,record,start,end] of blockRecords) {
    put(0,'BLOCK');put(5,start);put(330,record);put(100,'AcDbEntity');put(8,'0');put(100,'AcDbBlockBegin');
    put(2,name);put(70,0);put(10,0);put(20,0);put(30,0);put(3,name);put(1,'');
    put(0,'ENDBLK');put(5,end);put(330,record);put(100,'AcDbEntity');put(8,'0');put(100,'AcDbBlockEnd');
  }
  put(0,'ENDSEC');
  section('ENTITIES');
  let handle=0x100;
  for (const {part,x,y} of items) {
    for (const ring of [part.outline,...part.holes]) {
      put(0,'LWPOLYLINE');put(5,(handle++).toString(16).toUpperCase());put(330,'20');
      put(100,'AcDbEntity');put(8,'CUT');put(100,'AcDbPolyline');put(90,ring.length);put(70,1);
      for (const [px,py] of ring) {put(10,number(x+px));put(20,number(height-y-py));}
    }
  }
  put(0,'ENDSEC');put(0,'EOF');
  return tags.join('\r\n')+'\r\n';
}

export function exportDXF(model,layout=layoutParts(model),sheetIndex=0) {
  return dxf(sheetGeometry(model,layout,sheetIndex));
}
export function exportPartDXF(model,id,kerf=0) {
  return dxf(singlePart(model,id,kerf));
}

function csvCell(value) {
  const text=String(value);
  const inert=/^[\s]*[=+@-]/.test(text) ? "'"+text : text;
  return '"'+inert.replaceAll('"','""')+'"';
}
export function exportCSV(model, quantity=1) {
  checked(validateGeometry(model));
  if (!Number.isInteger(quantity) || quantity<1 || quantity>100) throw new RangeError('Количество изделий должно быть от 1 до 100.');
  const rows=[['ID','Деталь','Количество','Ширина, мм','Высота, мм','Толщина, мм','Площадь одной детали, мм²']];
  for (const p of model.parts) rows.push([p.id,p.name,quantity,number(p.width),number(p.height),number(p.thickness),number(partArea(p))]);
  return '\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
}

function topFace(part, edgeHeight = part.height) {
  if (part.frame.n[2] === 1) return part.outline.map(point => toWorld(part.frame, point, part.thickness));
  // The top footprint spans the extremities even when a relief divides the rim.
  const positions = part.outline.filter(([,v]) => Math.abs(v-edgeHeight) < 1e-7).map(([u]) => u);
  const edge = [[Math.min(...positions),edgeHeight],[Math.max(...positions),edgeHeight]];
  return [...edge.map(point => toWorld(part.frame, point)),
    ...edge.reverse().map(point => toWorld(part.frame, point, part.thickness))];
}

function bottomRecessEdges(part) {
  const {outline,width,height,frame,thickness} = part;
  const edges = [];
  for (const [i,a] of outline.entries()) {
    const b = outline[(i+1)%outline.length];
    const onSide = a[0] === b[0] && (a[0] === 0 || a[0] === width);
    const onEnd = a[1] === b[1] && (a[1] === 0 || a[1] === height);
    if (!onSide && !onEnd) edges.push([toWorld(frame,a,thickness),toWorld(frame,b,thickness)]);
  }
  return edges;
}

export function exportOrganizerAssembly(model) {
  if (model?.templateId !== 'organizer') throw new RangeError('Выберите модель органайзера.');
  return exportAssembly(model);
}

const fittedAssemblies = {
  'lidded-box': {
    title:'Схема сборки шкатулки с крышкой',
    view:'Вид сверху со снятой крышкой',
    details:[['front','Вырез для пальца'],['left','Боковой упор'],['lid','Крышка с вырезами']],
    steps:[
      'Соедините стенки в рамку. Вклейте нижние шипы стенок в вырезы дна.',
      'Опустите крышку на борта, совместив боковые вырезы с упорами стенок.',
      'Подхватите крышку через вырез передней стенки и поднимите её вертикально.',
    ],
  },
  'pencil-cup': {
    title:'Схема сборки карандашницы',
    view:'Вид сверху',
    details:[['left','Боковая стенка с пазом'],['pencil-guide','Вставка с боковыми шипами']],
    steps:[
      'Вставьте боковые шипы вставки в сквозные пазы левой и правой стенок.',
      'Соедините боковины с передней и задней стенками.',
      'Вклейте нижние шипы собранной рамки в вырезы по краям дна.',
    ],
  },
};

function fittedAssembly(model) {
  if (model.templateId==='hinged-box') {
    const details=[['front','Стенка с отверстиями'],['leaf-1','Створка с выступами']];
    if(model.params.leaves===2)details.push(['leaf-2','Вторая створка']);
    return {
      title:'Схема сборки шкатулки с откидной крышкой',
      view:'Вид сверху с закрытой крышкой',
      details,
      steps:[
        'Установите выступы створок в отверстия передней и задней стенок.',
        'Соедините стенки и установите нижние шипы в вырезы дна.',
        'Проверьте свободный ход створок до фиксации корпуса.',
      ],
    };
  }
  if (model.engineVersion === '1.2.0' && Object.hasOwn(fittedAssemblies,model.templateId)) {
    return fittedAssemblies[model.templateId];
  }
}

function detailViews(details, parts, points) {
  const column = 800/details.length;
  return details.map(([id,label],i) => {
    const {part,position} = parts.find(item => item.part.id === id);
    const scale = Math.min((column-32)/part.width,105/part.height);
    const x = 40+column*(i+0.5)-part.width*scale/2;
    const y = 524+(105+part.height*scale)/2;
    return `<g data-detail="${id}">
      <text x="${40+column*i}" y="510" font-size="16">${position}. ${label}</text>
      <g transform="translate(${number(x)} ${number(y)}) scale(${number(scale)} ${number(-scale)})" stroke="#315546" stroke-linejoin="round">
        <polygon data-detail-outline="${id}" points="${points(part.outline)}" fill="#d0ad76" vector-effect="non-scaling-stroke"/>
        ${part.holes.map(ring => `<polygon data-detail-hole="${id}" points="${points(ring)}" fill="white" vector-effect="non-scaling-stroke"/>`).join('')}
      </g>
    </g>`;
  });
}

export function hasAssemblyDiagram(model) {
  return model.templateId === 'organizer' || model.templateId === 'open-box' || Boolean(fittedAssembly(model));
}

export function exportAssembly(model) {
  checked(validateGeometry(model));
  if (!hasAssemblyDiagram(model)) throw new RangeError('Для этого шаблона пока нет схемы сборки.');
  const organizer = model.templateId === 'organizer';
  const fitted = fittedAssembly(model);
  const lidded = fitted && model.templateId === 'lidded-box';
  const title = fitted?.title ?? (organizer ? 'Схема сборки органайзера' : 'Схема сборки открытого короба');
  const view = fitted?.view ?? 'Вид сверху';
  const {width,depth,height,thickness} = model.params;
  const scale = Math.min(650/width, 300/depth);
  const onPage = ([x,y]) => [440 + (x-width/2)*scale, 294 - (y-depth/2)*scale];
  const points = ring => ring.map(([x,y]) => number(x)+','+number(y)).join(' ');
  const parts = model.parts.map((part,i) => {
    const locator = lidded && (part.id === 'left' || part.id === 'right');
    const hingeWall=model.templateId==='hinged-box' && (part.id==='front'||part.id==='back');
    const edgeHeight=hingeWall ? model.parts.find(item=>item.id==='left').height
      : locator ? height-thickness-part.frame.origin[2] : part.height;
    const face = topFace(part,edgeHeight);
    const center = [0,1].map(axis => face.reduce((sum,p) => sum+p[axis],0)/face.length);
    const nameLines = part.name.match(/.{1,19}(?:\s|$)|.{1,20}/gu);
    return {part, face, center, position:i+1, nameLines, locator};
  });
  const plan = parts.filter(({part}) => part.id !== 'lid');
  const base = parts.find(item => item.part.id === 'bottom');
  const guide = parts.find(item => item.part.id === 'pencil-guide');
  const recessEdges = bottomRecessEdges(base.part);
  const dividers = parts.filter(item => item.part.id.startsWith('divider-')).sort((a,b) => a.center[0]-b.center[0]);
  const slots = base.part.holes.map(ring => ring.map(point => toWorld(base.part.frame,point)));
  const hiddenLines = [
    recessEdges.length && 'вырезы по краям дна под шипы стенок',
    slots.length && 'пазы дна под перегородки',
  ].filter(Boolean);
  const detailHeight = fitted ? 172 : 0;
  const pageHeight = 646 + detailHeight + parts.reduce((sum,item) => sum+32+20*(item.nameLines.length-1),0);
  const mm = value => number(value).replace('.',',');
  const rows = [
    `<svg xmlns="http://www.w3.org/2000/svg" xml:lang="ru" role="img" aria-labelledby="title description" width="880" height="${pageHeight}" viewBox="0 0 880 ${pageHeight}" font-family="Arial, sans-serif" fill="#203c32">`,
    `<title id="title">${title}</title>`,
    `<desc id="description">${view}. Номера выносок соответствуют позициям ведомости под схемой.${hiddenLines.length ? ' Штрихом показаны '+hiddenLines.join(' и ')+'.' : ''}</desc>`,
    '<rect width="100%" height="100%" fill="white"/>',
    `<text x="40" y="46" font-size="30" font-weight="bold">${title}</text>`,
    `<text x="40" y="76" font-size="18">${view} · одно изделие · ${[width,depth,height].map(mm).join(' × ')} мм</text>`,
    `<g transform="translate(${onPage([0,0]).map(number).join(' ')}) scale(${scale} ${-scale})" stroke="#315546" stroke-linejoin="round">`
  ];
  for (const {part,face} of [base,...plan.filter(item => item !== base)]) {
    rows.push(`<polygon data-part="${xml(part.id)}" points="${points(face)}" fill="${part.id==='bottom'?'#f5e9cc':'#d0ad76'}" vector-effect="non-scaling-stroke"/>`);
  }
  for (const {part,locator} of plan) {
    if (locator) rows.push(`<polygon data-locator="${part.id}" points="${points(topFace(part))}" fill="#ab7b42" vector-effect="non-scaling-stroke"/>`);
  }
  if (guide) {
    for (const hole of guide.part.holes) {
      const ring = hole.map(point => toWorld(guide.part.frame,point,guide.part.thickness));
      rows.push(`<polygon data-guide-hole="${guide.part.id}" points="${points(ring)}" fill="#f5e9cc" vector-effect="non-scaling-stroke"/>`);
    }
  }
  if (recessEdges.length) {
    const path = recessEdges.map(([a,b]) => 'M'+points([a])+' L'+points([b])).join(' ');
    rows.push(`<path data-bottom-recesses="bottom" d="${path}" fill="none" stroke="#533d21" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`);
  }
  for (const ring of slots) rows.push(`<polygon data-slot="bottom" points="${points(ring)}" fill="#fff8e9" stroke="#533d21" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`);
  rows.push('</g>');

  // Fan out the divider labels above the plan even when the product is narrow.
  const labels = {bottom:[260,483],front:[610,483],back:[815,156],left:[62,294],right:[815,322],'pencil-guide':[440,110]};
  if(model.templateId==='hinged-box'){
    labels['leaf-1']=[285,110];
    labels['leaf-2']=[595,110];
  }
  dividers.forEach((item,i) => { labels[item.part.id] = [120 + (i+1)*640/(dividers.length+1),110]; });
  for (const {part,center,position} of plan) {
    const [x,y] = labels[part.id];
    let target = center;
    if (part.id==='bottom' && dividers.length) target = [dividers[0].center[0]/2, depth*0.38];
    if (part.id==='back') target = [width*0.85,center[1]];
    if (part.id.startsWith('divider-')) target = [center[0],depth*0.88];
    if (part.id==='pencil-guide') target = [width,depth].map(span => thickness+(span-2*thickness)/3);
    const [tx,ty] = onPage(target).map(number);
    rows.push(`<g data-callout="${xml(part.id)}"><line x1="${x}" y1="${y}" x2="${tx}" y2="${ty}" stroke="#315546"/><circle cx="${tx}" cy="${ty}" r="2" fill="#203c32"/><circle cx="${x}" cy="${y}" r="13" fill="#254b3e"/><text x="${x}" y="${y+5}" text-anchor="middle" fill="white" font-size="14">${position}</text></g>`);
  }
  if (fitted) {
    rows.push(...detailViews(fitted.details,parts,points));
    fitted.steps.forEach((step,i) => rows.push(`<text x="40" y="${532+detailHeight+i*20}" font-size="16">${step}</text>`));
  } else if (recessEdges.length) {
    rows.push('<text x="40" y="532" font-size="16">Соедините стенки в рамку. Вклейте её нижние шипы в вырезы по краям дна.</text>',
      dividers.length
        ? '<text x="40" y="554" font-size="16">Вставьте шипы перегородок в парные пазы дна. Вырезы и пазы показаны штрихом.</text>'
        : '<text x="40" y="554" font-size="16">Вырезы показаны штриховой линией.</text>');
  } else if (dividers.length) {
    rows.push('<text x="40" y="532" font-size="16">Соедините шипы стенок. Совместите рамку с краями дна, а выступы перегородок —</text>',
      '<text x="40" y="554" font-size="16">с парами пазов в дне. Пазы показаны штриховой линией.</text>');
  } else {
    rows.push('<text x="40" y="532" font-size="16">Соедините шипы четырёх стенок. Установите рамку на дно и совместите наружные края.</text>');
  }
  rows.push(`<g font-size="15" font-weight="bold" transform="translate(0 ${detailHeight})"><text x="40" y="596">Поз.</text><text x="105" y="596">ID в CSV</text><text x="240" y="596">Деталь</text><text x="568" y="596">Размеры детали, мм</text></g>`);
  let y = 628 + detailHeight;
  for (const {part,position,nameLines} of parts) {
    const name = nameLines.map((line,i) => `<tspan x="240" y="${y+i*20}">${xml(line)}</tspan>`).join('');
    rows.push(`<g data-row="${xml(part.id)}" font-size="16"><path d="M40 ${y-22} H840" stroke="#d7dfda"/><text x="40" y="${y}">${position}</text><text x="105" y="${y}">${xml(part.id)}</text><text>${name}</text><text x="568" y="${y}">${[part.width,part.height,part.thickness].map(mm).join(' × ')}</text></g>`);
    y += 32 + 20*(nameLines.length-1);
  }
  rows.push(`<text x="40" y="${pageHeight-16}" font-size="12">Геометрия ${xml(model.engineVersion)} · размеры номинальные</text></svg>`);
  return rows.join('\n');
}
