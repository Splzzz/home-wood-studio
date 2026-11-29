import assert from 'node:assert/strict';

// Independent readers for the path and polyline subsets emitted by the studio.
export function readDxf(text) {
  const lines=text.trimEnd().split(/\r?\n/);
  assert.equal(lines.length%2,0);
  const polygons=[];
  let active=null, x, millimetres=false;
  for (let i=0;i<lines.length;i+=2) {
    const [code,value]=[Number(lines[i]),lines[i+1]];
    if (code===9 && value==='$INSUNITS') millimetres=lines[i+2]==='70' && lines[i+3]==='4';
    if (code===0) {
      active=value==='LWPOLYLINE' ? {points:[]} : null;
      if (active) polygons.push(active);
    }
    if (!active) continue;
    if (code===8) active.layer=value;
    if (code===70) active.closed=Boolean(Number(value)&1);
    if (code===90) active.count=Number(value);
    if (code===10) x=Number(value);
    if (code===20) active.points.push([x,Number(value)]);
  }
  return {polygons,millimetres};
}

export function readSvg(text) {
  return [...text.matchAll(/<path[^>]*\bd="([^"]+)"\/>/g)].map(([,d])=>{
    assert.match(d,/^M[-\d.]+ [-\d.]+(?: L[-\d.]+ [-\d.]+){2,} Z$/);
    return [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(m=>[Number(m[1]),Number(m[2])]);
  });
}

export function checkSheet(model,layout,sheet,svg,dxfText) {
  const {sheetWidth:w,sheetHeight:h}=layout;
  assert.ok(svg.includes(`width="${w}mm" height="${h}mm" viewBox="0 0 ${w} ${h}"`));
  const paths=readSvg(svg), dxf=readDxf(dxfText);
  assert.ok(dxf.millimetres);
  const expected=sheet.placements.flatMap(({partId,x,y})=>{
    const part=model.parts.find(p=>p.id===partId);
    return [part.outline,...part.holes].map(ring=>ring.map(([u,v])=>[u+x,v+y]));
  });
  assert.equal(paths.length,expected.length);
  assert.equal(dxf.polygons.length,expected.length);
  const close=(a,b)=>assert.ok(Math.abs(a-b)<=1e-6,`${a} ≠ ${b}`);
  for(const [i,points] of paths.entries()){
    const poly=dxf.polygons[i];
    assert.ok(poly.closed);
    assert.equal(poly.layer,'CUT');
    assert.equal(points.length,expected[i].length);
    assert.equal(poly.count,points.length);
    assert.equal(poly.points.length,points.length);
    points.forEach(([x,y],j)=>{
      close(x,expected[i][j][0]);close(y,expected[i][j][1]);
      close(x,poly.points[j][0]);close(y,h-poly.points[j][1]);
    });
  }
  return paths.length;
}
