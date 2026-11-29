import {layoutParts} from '../geometry/engine.js';

export const COST_FIELDS = Object.freeze([
  ['quantity','Тираж, шт.','1'],
  ['sheetPrice','Цена одного листа, ₽',''],
  ['labor','Работа на изделие, ₽',''],
  ['components','Комплектующие на изделие, ₽','0'],
  ['packaging','Упаковка на продажу, ₽','0'],
  ['overhead','Накладные на всю партию, ₽','0'],
  ['reject','Ожидаемый брак, %','0'],
  ['markup','Наценка к себестоимости, %','0'],
  ['discount','Скидка покупателю, %','0'],
  ['commission','Комиссия с выручки, %','0'],
].map(field=>Object.freeze(field)));

export const defaultCostInputs = () => Object.fromEntries(COST_FIELDS.map(([id,,value])=>[id,value]));
const titles = new Map(COST_FIELDS.map(([id,label])=>[id,label]));
const percentScale=10000n;
const maximumMoney=100000000000n; // ₽1 billion in kopecks per rate.
const safeLimit=BigInt(Number.MAX_SAFE_INTEGER);

function invalid(field,message) {
  const error=new RangeError(message);
  error.field=field;
  throw error;
}
function scaledDecimal(field,input,limit,required=false) {
  if (typeof input!=='string' && typeof input!=='number' && input!==undefined) invalid(field,'Введите число в поле «'+titles.get(field)+'».');
  const raw=String(input??'').trim();
  if (!raw && !required) return 0n;
  if (raw.length>18 || !/^\d+(?:[.,]\d{1,2})?$/.test(raw)) {
    invalid(field,'В поле «'+titles.get(field)+'» введите неотрицательное число с точностью до двух знаков.');
  }
  const [whole,fraction='']=raw.replace(',','.').split('.');
  const value=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  if (value>limit) invalid(field,'Значение поля «'+titles.get(field)+'» превышает допустимый предел '+formatDecimal(Number(limit)) +'.');
  return value;
}
function formatDecimal(hundredths) {
  return (hundredths/100).toLocaleString('ru-RU',{maximumFractionDigits:2});
}
function safeNumber(value) {
  if (value>safeLimit || value < -safeLimit) invalid('quantity','Сумма слишком велика для расчёта. Уменьшите тираж или ставки.');
  return Number(value);
}
const nearest=(numerator,denominator)=>(numerator+denominator/2n)/denominator;
const ceiling=(numerator,denominator)=>(numerator+denominator-1n)/denominator;

export function productionPlan(input) {
  const raw=String(input.quantity??'').trim();
  if (!/^\d{1,3}$/.test(raw) || Number(raw)<1 || Number(raw)>100) invalid('quantity','Укажите целый тираж от 1 до 100 изделий.');
  const quantity=Number(raw);
  const reject=scaledDecimal('reject',input.reject,9999n);
  const planned=Number(ceiling(BigInt(quantity)*percentScale,percentScale-reject));
  if (planned>100) invalid('reject','С учётом брака требуется более 100 изделий. Разделите заказ на партии или пересмотрите оценку брака.');
  return {quantity,planned};
}

/** All amounts returned are integer RUB kopecks; margin is a signed percent. */
export function calculateCost(model, input, layoutOptions={}, cachedLayoutForQuantity) {
  const {quantity,planned}=productionPlan(input);
  const sheetPrice=scaledDecimal('sheetPrice',input.sheetPrice,maximumMoney,true);
  const laborRate=scaledDecimal('labor',input.labor,maximumMoney,true);
  const componentsRate=scaledDecimal('components',input.components,maximumMoney);
  const packagingRate=scaledDecimal('packaging',input.packaging,maximumMoney);
  const overhead=scaledDecimal('overhead',input.overhead,maximumMoney);
  const markup=scaledDecimal('markup',input.markup,100000n);
  const discount=scaledDecimal('discount',input.discount,10000n);
  const commission=scaledDecimal('commission',input.commission,10000n);
  const layout=cachedLayoutForQuantity ? cachedLayoutForQuantity(planned) : layoutParts(model,{...layoutOptions,quantity:planned});
  if (layout.quantity!==planned || !layout.sheets?.length) throw new Error('Раскладка не соответствует производственному тиражу.');
  const sheets=layout.sheets.length, q=BigInt(quantity);
  const materials=sheetPrice*BigInt(sheets);
  const work=laborRate*BigInt(planned);
  const components=componentsRate*BigInt(planned);
  const packaging=packagingRate*q;
  const cost=materials+work+components+packaging+overhead;
  const listUnit=ceiling(cost*(percentScale+markup),percentScale*q);
  const saleUnit=nearest(listUnit*(percentScale-discount),percentScale);
  const revenue=saleUnit*q;
  const fee=nearest(revenue*commission,percentScale);
  const profit=revenue-fee-cost;
  const marginMagnitude=revenue ? nearest((profit<0n?-profit:profit)*percentScale,revenue) : null;
  const amounts={materials,work,components,packaging,overhead,cost,listUnit,saleUnit,revenue,fee,profit,
    savings:(listUnit-saleUnit)*q};
  return {quantity,planned,sheets,sheetWidth:layout.sheetWidth,sheetHeight:layout.sheetHeight,
    ...Object.fromEntries(Object.entries(amounts).map(([key,value])=>[key,safeNumber(value)])),
    margin:marginMagnitude===null ? null : Number(marginMagnitude)/100*(profit<0n?-1:1)};
}

export const formatMoney = value => new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',minimumFractionDigits:2,maximumFractionDigits:2}).format(value/100);

export function exportCostReport(project,materialName,values,layout) {
  const result=calculateCost(project.model,values,layout,planned=>
    planned===layout.quantity ? layout : layoutParts(project.model,{...layout,quantity:planned}));
  const lines=[
    'Калькуляция проекта «'+project.name+'»',
    materialName+' · '+project.model.params.thickness+' мм · лист '+result.sheetWidth+' × '+result.sheetHeight+' мм',
    'Тираж раскроя в ZIP — '+layout.quantity+' шт.',
    'Листов раскроя в ZIP — '+layout.sheets.length,
    '',
    'Ставки и параметры заказа'
  ];
  for (const [id,label] of COST_FIELDS) {
    const value=String(values[id]??'').trim().replace('.',',') || '0';
    lines.push(label+' — '+value);
  }
  lines.push('','Расчёт партии',
    'Производственный тираж с резервом — '+result.planned+' шт.',
    'Листов в калькуляции — '+result.sheets);
  for (const [field,label] of [
    ['materials','Материал'],['work','Работа'],['components','Комплектующие'],
    ['packaging','Упаковка'],['overhead','Накладные'],['cost','Себестоимость партии'],
    ['listUnit','Цена до скидки за единицу'],['savings','Скидка покупателю'],
    ['saleUnit','Цена за единицу со скидкой'],['revenue','Итого за заказ'],
    ['fee','Комиссия с выручки'],['profit','Прибыль после комиссии']
  ]) lines.push(label+' — '+formatMoney(result[field]));
  const margin=result.margin===null ? 'Нет выручки' : result.margin.toLocaleString('ru-RU')+' %';
  lines.push('Маржинальность — '+margin);
  return lines.join('\r\n')+'\r\n';
}
