import {COST_FIELDS,defaultCostInputs} from './cost.js';

function sheetRateKey(project,options) {
  return 'hws.sheet-rates.v1:'+[
    project.material,project.model.params.thickness,options.sheetWidth,options.sheetHeight
  ].join(':');
}

export function readCostRates(project,options,storage) {
  const values=defaultCostInputs();
  if (Number.isInteger(options.quantity)) values.quantity=String(options.quantity);
  try {
    storage??=globalThis.localStorage;
    const price=storage.getItem(sheetRateKey(project,options));
    if (price && price.length<=18) values.sheetPrice=price;
    const record=storage.getItem('hws.cost.v1:'+project.id);
    if (record && record.length<3000) {
      const fields=JSON.parse(record);
      let saved=Boolean(values.sheetPrice);
      for (const [id] of COST_FIELDS) {
        if (id==='sheetPrice') continue;
        if (typeof fields?.[id]==='string' && fields[id].length<=18) values[id]=fields[id];
        else saved=false;
      }
      return {values,saved};
    }
  } catch { /* The form remains usable when storage is unavailable or damaged. */ }
  return {values,saved:false};
}

export function saveCostRates(project,options,values,storage=globalThis.localStorage) {
  const key=sheetRateKey(project,options);
  const previous=storage.getItem(key);
  storage.setItem(key,values.sheetPrice);
  try {
    storage.setItem('hws.cost.v1:'+project.id,JSON.stringify(values));
  } catch (error) {
    if (previous!==values.sheetPrice && storage.getItem(key)===values.sheetPrice) {
      if (previous===null) storage.removeItem(key);
      else storage.setItem(key,previous);
    }
    throw error;
  }
}
