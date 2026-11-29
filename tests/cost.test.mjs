import test from 'node:test';
import assert from 'node:assert/strict';
import {generateProject,layoutParts} from '../geometry/engine.js';
import {calculateCost,defaultCostInputs,exportCostReport,productionPlan} from '../studio/cost.js';
import {readCostRates,saveCostRates} from '../studio/cost-rates.js';

const model=generateProject('organizer');
const rates=overrides=>({...defaultCostInputs(),sheetPrice:'100,01',labor:'10.22',...overrides});

test('charges full sheets and explains each kopeck from rates supplied by the user',()=>{
  const result=calculateCost(model,rates({components:'1.03',packaging:'2.04',overhead:'3.05',markup:'50',discount:'10',commission:'5'}));
  assert.equal(result.sheets,1);
  assert.equal(result.materials,10001);
  assert.equal(result.cost,11635);
  assert.equal(result.listUnit,17453);
  assert.equal(result.saleUnit,15708);
  assert.equal(result.savings,1745);
  assert.equal(result.revenue,15708);
  assert.equal(result.fee,785);
  assert.equal(result.profit,3288);
  assert.equal(result.margin,20.93);
});

test('planned rejects increase production and whole sheets, packaging follows units sold',()=>{
  const result=calculateCost(model,rates({quantity:'8',reject:'10',components:'1',packaging:'2',overhead:'5'}));
  assert.equal(result.planned,9);
  assert.equal(result.sheets,layoutParts(model,{quantity:9}).sheets.length);
  assert.equal(result.materials,result.sheets*10001);
  assert.equal(result.work,1022*9);
  assert.equal(result.components,900);
  assert.equal(result.packaging,1600);
  assert.equal(result.overhead,500);
  assert.equal(result.revenue,result.saleUnit*8);
  assert.ok(result.revenue>=result.cost && result.revenue<result.cost+8);
});

test('sheet size, margins and quantity use the actual geometric layout',()=>{
  const small={sheetWidth:255,sheetHeight:175,margin:5,gap:5};
  const result=calculateCost(model,rates({quantity:3}),small);
  assert.equal(result.sheets,layoutParts(model,{...small,quantity:3}).sheets.length);
  assert.ok(result.sheets>1);
  assert.throws(()=>calculateCost(model,rates({}),{sheetWidth:20}),/не помещается/);
});

test('integer decimal parser rejects executable strings, exponents, excess digits and missing rates',()=>{
  for (const value of ['',null,'1+2','1e3','NaN','Infinity','-2','0,001','0x10','9'.repeat(20)]) {
    assert.throws(()=>calculateCost(model,rates({sheetPrice:value})),err=>err.field==='sheetPrice');
  }
  assert.throws(()=>calculateCost(model,rates({labor:''})),err=>err.field==='labor');
  assert.throws(()=>calculateCost(model,rates({discount:101})),err=>err.field==='discount');
  assert.throws(()=>calculateCost(model,rates({commission:101})),err=>err.field==='commission');
  assert.throws(()=>calculateCost(model,rates({markup:1001})),err=>err.field==='markup');
  for (const input of [{quantity:0},{quantity:'1.1'},{quantity:99,reject:50},{quantity:4,reject:100}]) {
    assert.throws(()=>productionPlan(input),RangeError);
  }
});

test('zero revenue and negative profit are represented accurately',()=>{
  const free=calculateCost(model,rates({discount:'100',commission:'9'}));
  assert.equal(free.revenue,0);assert.equal(free.fee,0);assert.equal(free.margin,null);
  assert.equal(free.profit,-free.cost);
  const loss=calculateCost(model,rates({discount:'50',commission:'100'}));
  assert.equal(loss.fee,loss.revenue);assert.equal(loss.profit,-loss.cost);assert.ok(loss.margin<0);
  assert.equal(calculateCost(model,rates({sheetPrice:0,labor:0})).cost,0);
});

test('rounds discount per item and commission once per batch in exact decimal currency',()=>{
  const result=calculateCost(model,rates({quantity:2,sheetPrice:'0',labor:'0.03',discount:'50',commission:'12.5'}));
  assert.equal(result.listUnit,3);assert.equal(result.saleUnit,2);assert.equal(result.revenue,4);
  assert.equal(result.fee,1);assert.equal(result.profit,-3);
  assert.deepEqual(productionPlan({quantity:'8',reject:'20'}),{quantity:8,planned:10});
});

test('archive uses the saved order and its reserve even when the cutting batch differs',()=>{
  const project={name:'Органайзер',model};
  const layout=layoutParts(model,{sheetWidth:350,sheetHeight:250,quantity:1,margin:7,gap:3});
  const inputs=rates({quantity:'2',reject:'20',sheetPrice:'100',labor:'10,51',discount:'100'});
  const report=exportCostReport(project,'Фанера',inputs,layout);
  const plannedSheets=layoutParts(model,{...layout,quantity:3}).sheets.length;
  assert.match(report,/Тираж раскроя в ZIP — 1 шт\./);
  assert.match(report,/Производственный тираж с резервом — 3 шт\./);
  assert.ok(report.includes('Листов в калькуляции — '+plannedSheets+'\r\n'));
  assert.match(report,/Работа — 31,53\s₽/);
  assert.match(report,/Итого за заказ — 0,00\s₽/);
  assert.match(report,/Маржинальность — Нет выручки/);
});

test('archive needs both project rates and a price for this material, thickness and sheet size',()=>{
  const project={id:'original',material:'oak',model};
  const sheet={sheetWidth:350,sheetHeight:250,quantity:2};
  const entries=new Map();
  const storage={getItem:key=>entries.get(key)??null,setItem:(k,v)=>entries.set(k,v)};
  const inputs=rates({quantity:'2',sheetPrice:'0',labor:'0'});
  const projectKey='hws.cost.v1:original',sheetKey='hws.sheet-rates.v1:oak:'+model.params.thickness+':350:250';
  // These two records are also written by the original v1 calculator.
  storage.setItem(projectKey,JSON.stringify(inputs));
  storage.setItem(sheetKey,'0');
  assert.deepEqual(readCostRates(project,sheet,storage),{values:inputs,saved:true});
  for(const options of [{...sheet,sheetWidth:351},{...sheet,sheetHeight:251}]){
    assert.equal(readCostRates(project,options,storage).saved,false);
  }
  for(const other of [{...project,material:'birch'},{...project,model:generateProject('organizer',{thickness:model.params.thickness+1})}]){
    assert.equal(readCostRates(other,sheet,storage).saved,false);
  }
  const copy=readCostRates({...project,id:'copy'},sheet,storage);
  assert.equal(copy.saved,false);
  assert.equal(copy.values.sheetPrice,'0');
  assert.equal(copy.values.quantity,'2');
  for(const damaged of ['{','null',JSON.stringify({labor:'20'})]){
    storage.setItem(projectKey,damaged);
    assert.equal(readCostRates(project,sheet,storage).saved,false);
  }
  assert.equal(readCostRates(project,sheet,{getItem(){throw new Error('Storage disabled');}}).saved,false);
});

test('a failed project-rate save preserves the previous shared sheet price',()=>{
  const project={id:'original',material:'oak',model};
  const sheet={sheetWidth:350,sheetHeight:250};
  const entries=new Map();
  const storage={
    getItem:key=>entries.get(key)??null,
    removeItem:key=>entries.delete(key),
    setItem(key,value){
      if(key==='hws.cost.v1:original')throw new Error('Quota');
      entries.set(key,value);
    }
  };
  const inputs=rates({});
  assert.throws(()=>saveCostRates(project,sheet,inputs,storage),/Quota/);
  assert.equal(entries.size,0);
  saveCostRates({...project,id:'other'},sheet,{...inputs,sheetPrice:'0'},storage);
  assert.throws(()=>saveCostRates(project,sheet,inputs,storage),/Quota/);
  assert.equal(readCostRates({...project,id:'other'},sheet,storage).values.sheetPrice,'0');
});
