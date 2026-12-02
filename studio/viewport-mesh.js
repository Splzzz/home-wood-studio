// All coordinates in this module are millimetres in the kernel's right-handed frame.
const EPSILON = 1e-8;
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const average = (a, b) => a.map((value, index) => (value + b[index]) / 2);
const flatGap = 12;
const subtract=(a,b)=>a.map((value,i)=>value-b[i]);
const mix=(a,b,t)=>a.map((value,i)=>value+(b[i]-value)*t);
export const easeMotion=t=>t*t*t*(10+t*(-15+6*t));

function rotation(axis, angle) {
  if (!angle) return p => p;
  const c=Math.cos(angle),s=Math.sin(angle);
  return p=>{
    const tangent=cross(axis,p),along=dot(axis,p)*(1-c);
    return p.map((value,i)=>value*c+tangent[i]*s+axis[i]*along);
  };
}

export function pointInFrame(frame, u, v, thickness = 0) {
  return frame.origin.map((value, axis) => value + frame.u[axis] * u + frame.v[axis] * v + frame.n[axis] * thickness);
}

function area(ring) {
  return ring.reduce((sum, [x, y], index) => {
    const [nx, ny] = ring[(index + 1) % ring.length];
    return sum + x * ny - y * nx;
  }, 0) / 2;
}

/** Even-odd scan conversion partitions any straight-edged cap, including its holes,
 * into trapezoids. Top and bottom vertices lie on the original cut contours. */
export function triangulateContours(rings) {
  const levels = [...new Set(rings.flatMap(ring => ring.map(p => p[1])))].sort((a, b) => a - b);
  const edges = rings.flatMap(ring => ring.map((a, i) => [a, ring[(i + 1) % ring.length]]))
    .filter(([a, b]) => Math.abs(a[1] - b[1]) > EPSILON);
  const triangles = [];
  for (let i = 1; i < levels.length; i++) {
    const y0 = levels[i - 1], y1 = levels[i], middle = (y0 + y1) / 2;
    const cut = edges.filter(([a, b]) => middle > Math.min(a[1], b[1]) && middle < Math.max(a[1], b[1]))
      .map(([a, b]) => {
        const at = y => a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]);
        return [at(y0), at(y1), at(middle)];
      }).sort((a, b) => a[2] - b[2]);
    for (let j = 1; j < cut.length; j += 2) {
      const left = cut[j - 1], right = cut[j];
      const a = [left[0], y0], b = [right[0], y0], c = [right[1], y1], d = [left[1], y1];
      if (b[0] - a[0] > EPSILON) triangles.push([a, b, c]);
      if (c[0] - d[0] > EPSILON) triangles.push([a, c, d]);
    }
  }
  return triangles;
}

const bounds = () => ({min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity]});
function extend(box, p) {
  for (let i = 0; i < 3; i++) {
    box.min[i] = Math.min(box.min[i], p[i]);
    box.max[i] = Math.max(box.max[i], p[i]);
  }
}

function buildPart(part, index) {
  const {frame, thickness} = part;
  const rings = [part.outline, ...(part.holes || [])];
  const mesh = {id: part.id, name: part.name || part.id, index, thickness, frame,
    vertices: [], triangles: [], lines: [], box: bounds(), faces: [],
    uvBox: [Infinity, Infinity, -Infinity, -Infinity]};
  const vertexMap = new Map();
  function vertex(u, v, h, textureU = u, textureV = v) {
    const key = [u, v, h, textureU, textureV].join('/');
    if (vertexMap.has(key)) return vertexMap.get(key);
    const p = pointInFrame(frame, u, v, h);
    extend(mesh.box, p);
    const n = mesh.vertices.push({p, uv: [textureU, textureV]}) - 1;
    vertexMap.set(key, n);
    return n;
  }
  for (const [x, y] of part.outline) {
    mesh.uvBox[0] = Math.min(x, mesh.uvBox[0]); mesh.uvBox[2] = Math.max(x, mesh.uvBox[2]);
    mesh.uvBox[1] = Math.min(y, mesh.uvBox[1]); mesh.uvBox[3] = Math.max(y, mesh.uvBox[3]);
  }
  const capTriangles = triangulateContours(rings);
  mesh.capTriangles=capTriangles;
  for (const h of [0, thickness]) {
    const sign = h ? 1 : -1;
    const face = {kind: 'cap', normal: frame.n.map(n => n * sign), h, mesh};
    mesh.faces.push(face);
    for (const tri of capTriangles) {
      mesh.triangles.push({corners: tri.map(([u, v]) => vertex(u, v, h)), face});
    }
  }
  rings.forEach((ring, ringIndex) => {
    const sign = (area(ring) >= 0 ? 1 : -1) * (ringIndex ? -1 : 1);
    for (let i = 0; i < ring.length; i++) {
      const [u, v] = ring[i], [x, y] = ring[(i + 1) % ring.length];
      const length = Math.hypot(x - u, y - v);
      if (length < EPSILON) continue;
      const tangent = frame.u.map((a, j) => (a * (x - u) + frame.v[j] * (y - v)) / length);
      const normal = cross(tangent, frame.n).map(n => n * sign);
      const face = {kind: 'edge', normal, mesh};
      const along = (u * (x - u) + v * (y - v)) / length;
      const a = vertex(u, v, 0, along, 0), b = vertex(x, y, 0, along + length, 0);
      const c = vertex(x, y, thickness, along + length, thickness), d = vertex(u, v, thickness, along, thickness);
      mesh.triangles.push({corners: [a, b, c], face}, {corners: [a, c, d], face});
      mesh.lines.push([a,b], [c,d], [a,d]);
    }
  });
  mesh.center = average(mesh.box.min, mesh.box.max);
  const [u0,v0,u1,v1]=mesh.uvBox;
  mesh.pivot=pointInFrame(frame,(u0+u1)/2,(v0+v1)/2,thickness/2);
  const vertical=[0,0,frame.n[2]<0?-1:1];
  const axis=cross(frame.n,vertical), length=Math.hypot(...axis);
  mesh.flatAxis=length?axis.map(value=>value/length):axis;
  mesh.flatAngle=Math.atan2(length,dot(frame.n,vertical));
  const flatten=rotation(mesh.flatAxis,mesh.flatAngle);
  mesh.flatBox=bounds();
  mesh.contourEdges=[];
  for (const [u,v] of part.outline) {
    const point=pointInFrame(frame,u,v,thickness/2);
    extend(mesh.flatBox,flatten(point.map((value,i)=>value-mesh.pivot[i])));
    mesh.contourEdges.push(pointInFrame(frame,u,v),pointInFrame(frame,u,v,thickness));
  }
  mesh.turnRadius=Math.max(...mesh.contourEdges.map(p=>Math.hypot(...subtract(p,mesh.pivot))));
  return mesh;
}

function flatLayout(parts, center) {
  const items=parts.map(part=>{
    const {min,max}=part.flatBox;
    return {part,width:max[0]-min[0],height:max[1]-min[1]};
  }).sort((a,b)=>b.height-a.height || b.width-a.width);
  const minWidth=Math.max(...items.map(item=>item.width));
  const maxWidth=items.reduce((sum,item)=>sum+item.width+flatGap,-flatGap);
  let best;
  // Try shelf widths from a single column to a single row.
  for (let step=0;step<=24;step++) {
    const limit=minWidth+(maxWidth-minWidth)*step/24;
    let x=0,y=0,rowHeight=0,width=0;
    const placements=items.map(item=>{
      if (x && x+item.width>limit+EPSILON) {
        y+=rowHeight+flatGap;
        x=0;rowHeight=0;
      }
      const placement={...item,x,y};
      width=Math.max(width,x+item.width);
      rowHeight=Math.max(rowHeight,item.height);
      x+=item.width+flatGap;
      return placement;
    });
    const height=y+rowHeight;
    const score=Math.max(width,height)*(width+height);
    if (!best || score<best.score) best={placements,width,height,score};
  }
  return new Map(best.placements.map(({part,x,y})=>[part,[
    center[0]+x-best.width/2-part.flatBox.min[0],
    center[1]+y-best.height/2-part.flatBox.min[1],0
  ]]));
}

const interval=(spread,start,end)=>easeMotion(clamp((spread-start)/(end-start),0,1));
const transferEnd=.88, loweringEnd=.92;

function boxNet(scene) {
  const {parts,box}=scene,byId=new Map(parts.map(part=>[part.id,part]));
  const bottom=byId.get('bottom');
  if (!bottom || bottom.box.min[2]!==box.min[2] || Math.abs(bottom.frame.n[2])<1-EPSILON) return null;
  const walls=new Map();
  for (const [id,axis,sign] of [['left',0,-1],['right',0,1],['front',1,-1],['back',1,1]]) {
    const part=byId.get(id);
    if (!part || Math.abs(part.frame.n[axis])<1-EPSILON) return null;
    const outward=[0,0,0];outward[axis]=sign;
    const pivot=[...part.pivot];pivot[2]=part.box.min[2];
    const displacement=(sign<0?bottom.box.min[axis]:bottom.box.max[axis])+sign*flatGap-pivot[axis];
    walls.set(part,{axis,sign,pivot,displacement,rotationAxis:cross([0,0,1],outward)});
  }
  const extras=parts.filter(part=>part!==bottom && !walls.has(part));
  const lid=extras.find(part=>part.id==='lid' && Math.abs(part.frame.n[2])>1-EPSILON);
  const dividers=extras.filter(part=>part!==lid).sort((a,b)=>a.pivot[0]-b.pivot[0]);
  if (dividers.some(part=>!part.id.startsWith('divider-') || Math.abs(part.frame.n[0])<1-EPSILON)) return null;
  const floor=bottom.box.min[2];
  const lift=Math.max(...[...walls.keys(),...dividers].map(part=>bottom.box.max[2]-part.box.min[2]))+1;
  const lifting=[...walls.keys(),...dividers];
  if (lifting.some(part=>translationHits(part,bottom,[0,0,lift]))) return null;
  if (lid && lifting.some(part=>translationHits(lid,part,[0,0,lift],{allowExisting:true}))) return null;
  const wallExtents=[...walls.entries()].map(([part,{axis,sign,pivot,displacement}])=>
    pivot[axis]+displacement+sign*(part.box.max[2]-part.box.min[2]));
  const targets=new Map();
  let left=wallExtents[0]-flatGap,right=wallExtents[1]+flatGap;
  // Preserve the order of the parallel dividers during their sideways travel.
  const split=Math.ceil(dividers.length/2);
  for (const part of dividers.slice(0,split).reverse()) {
    const x=left-part.flatBox.max[0];
    targets.set(part,x);left=x+part.flatBox.min[0]-flatGap;
  }
  for (const part of dividers.slice(split)) {
    const x=right-part.flatBox.min[0];
    targets.set(part,x);right=x+part.flatBox.max[0]+flatGap;
  }
  const lidY=lid?wallExtents[3]+flatGap-lid.flatBox.min[1]:0;
  return {bottom,walls,floor,lift,targets,lid,lidY,top:box.max[2]};
}

function boxNetPose(net,part,spread) {
  const {bottom,walls,floor,lift,targets,lid,lidY,top}=net;
  if (part===bottom) return {point:p=>p,normal:p=>p,opacity:1};
  if (part===lid) {
    const height=lift+Math.max(0,top-lid.box.min[2])+flatGap;
    const y=(lidY-part.pivot[1])*interval(spread,.18,.76);
    const z=height*interval(spread,0,.17)+(floor+part.thickness/2-part.pivot[2]-height)*interval(spread,.76,1);
    return {point:p=>[p[0],p[1]+y,p[2]+z],normal:p=>p,opacity:1};
  }
  const rise=interval(spread,lid ? .18 : 0,lid ? .36 : .12);
  const wall=walls.get(part);
  if (wall) {
    const {axis,pivot,displacement,rotationAxis}=wall;
    const out=interval(spread,lid ? .36 : .12,lid ? .57 : .40);
    const turn=interval(spread,lid ? .57 : .40,lid ? 1 : .82);
    const normal=rotation(rotationAxis,Math.PI/2*turn);
    const center=[...pivot];
    center[axis]+=displacement*out;
    center[2]+=(lift*rise)*(1-turn)+(floor+part.thickness/2-pivot[2])*turn;
    return {point:p=>normal(subtract(p,pivot)).map((v,i)=>center[i]+v),normal,opacity:1};
  }
  const liftUp=interval(spread,.17,.42),slide=interval(spread,.42,.68),turn=interval(spread,.68,1);
  const above=top+lift+flatGap+part.pivot[2]-part.box.min[2];
  const raised=part.pivot[2]+lift*rise+(above-part.pivot[2]-lift)*liftUp;
  const normal=rotation(part.flatAxis,part.flatAngle*turn);
  const angle=part.flatAngle*turn,halfHeight=part.pivot[2]-part.box.min[2];
  const support=floor+halfHeight*Math.cos(angle)+part.thickness/2*Math.sin(angle);
  const center=[part.pivot[0]+(targets.get(part)-part.pivot[0])*slide,part.pivot[1],
    support+(raised-floor-halfHeight)*(1-turn)];
  return {point:p=>normal(subtract(p,part.pivot)).map((v,i)=>center[i]+v),normal,opacity:1};
}

function collisionPrisms(part) {
  return part.capTriangles.map(triangle=>{
    const points=triangle.flatMap(([u,v])=>[pointInFrame(part.frame,u,v),pointInFrame(part.frame,u,v,part.thickness)]);
    const box=bounds();
    for (const p of points) extend(box,p);
    const edges=triangle.map((_,i)=>subtract(points[(i+1)%3*2],points[i*2]));
    return {points,box,edges:[...edges,part.frame.n],normals:[part.frame.n,...edges.map(edge=>cross(edge,part.frame.n))]};
  });
}

// Intersect the time intervals during which the interiors overlap on each SAT axis.
function sweepIntervals(axes,interval,delta) {
  let enter=0,leave=1;
  for (const axis of axes) {
    const [[a,b],[c,d]]=interval(axis);
    const speed=dot(axis,delta),low=c-b+1e-6,high=d-a-1e-6;
    if (Math.abs(speed)<EPSILON) {
      if (low>=0 || high<=0) return false;
      continue;
    }
    const first=low/speed,last=high/speed;
    enter=Math.max(enter,Math.min(first,last));
    leave=Math.min(leave,Math.max(first,last));
    if (enter>=leave) return false;
  }
  return true;
}

const worldAxes=[[1,0,0],[0,1,0],[0,0,1]];
function sweepBoxes(a,b,delta) {
  return sweepIntervals(worldAxes,axis=>{
    const i=axis.indexOf(1);
    return [[a.min[i],a.max[i]],[b.min[i],b.max[i]]];
  },delta);
}

function sweepPrisms(a,b,delta,allowExisting) {
  if (!sweepBoxes(a.box,b.box,delta)) return false;
  const axes=[...a.normals,...b.normals,...a.edges.flatMap(edge=>b.edges.map(other=>cross(edge,other)))]
    .map(axis=>[axis,Math.hypot(...axis)]).filter(([,size])=>size>EPSILON)
    .map(([axis,size])=>axis.map(value=>value/size));
  const intervals=axes.map(axis=>[a,b].map(({points})=>{
    const values=points.map(point=>dot(point,axis));
    return [Math.min(...values),Math.max(...values)];
  }));
  if (allowExisting && intervals.every(([[lo,hi],[otherLo,otherHi]])=>
    Math.min(hi,otherHi)-Math.max(lo,otherLo)>1e-6)) return false;
  const byAxis=new Map(axes.map((axis,i)=>[axis,intervals[i]]));
  return sweepIntervals(axes,axis=>byAxis.get(axis),delta);
}

export function translationHits(part,other,delta,{allowExisting=false}={}) {
  if (!sweepBoxes(part.box,other.box,delta)) return false;
  part.prisms??=collisionPrisms(part);
  other.prisms??=collisionPrisms(other);
  return part.prisms.some(a=>other.prisms.some(b=>sweepPrisms(a,b,delta,allowExisting)));
}

const exitDirections=[[0,0,1],[-1,0,0],[1,0,0],[0,-1,0],[0,1,0],[0,0,-1]];
for (const x of [-1,0,1]) for (const y of [-1,0,1]) for (const z of [-1,0,1]) {
  if (Math.abs(x)+Math.abs(y)+Math.abs(z)>1) exitDirections.push([x,y,z]);
}

function planDisassembly(scene) {
  const parts=[...scene.parts].sort((a,b)=>b.pivot[2]-a.pivot[2]);
  const {box}=scene;
  const routes=new Map();
  const lift=box.max[2]-box.min[2]+Math.max(...parts.map(part=>part.box.max[2]-part.box.min[2]))+2*flatGap;
  const stagingTop=box.min[2]+lift+Math.max(...parts.map(part=>part.thickness));
  const staged=[];
  const candidates=new Map(parts.map(part=>[part,[...exitDirections,part.frame.n,part.frame.n.map(value=>-value)].map(direction=>{
    const reach=direction.map((sign,i)=>sign?
      ((sign>0?box.max[i]-part.box.min[i]:part.box.max[i]-box.min[i])+flatGap)/Math.abs(sign):Infinity);
    const distance=Math.min(...reach),axis=reach.indexOf(distance);
    const delta=direction.map(sign=>sign*distance);
    const end=delta.map((value,i)=>value+part.pivot[i]);
    return {axis,sign:Math.sign(direction[axis]),end,delta,blocked:new Map()};
  })]));
  let fallback=0,total=0;
  while (parts.length) {
    let departure;
    for (const part of parts) {
      departure=candidates.get(part).find(candidate=>parts.every(other=>{
        if (part===other) return true;
        if (!candidate.blocked.has(other)) {
          candidate.blocked.set(other,translationHits(part,other,candidate.delta,{allowExisting:true}));
        }
        return !candidate.blocked.get(other);
      }));
      if (departure) {
        departure={...departure,part};
        break;
      }
    }
    // A captured joint has no free exit among the tested directions.
    // Cross the obstruction only while the part is fully transparent.
    if (!departure) {
      const part=parts[0];
      const exit=candidates.get(part).reduce((a,b)=>Math.hypot(...a.delta)<Math.hypot(...b.delta)?a:b);
      departure={...exit,part,fade:true};
      fallback++;
    }
    const {part,axis,sign,end,fade=false,delta}=departure;
    const exit=[...end];
    if (axis===2 && sign<0) exit[0]=part.pivot[0]+box.min[0]-part.box.max[0]-flatGap;
    const coversExit=([min,max])=>[0,1].every(i=>
      max[i]>part.box.min[i]+exit[i]-part.pivot[i] && min[i]<part.box.max[i]+exit[i]-part.pivot[i]);
    if (staged.some(coversExit)) {
      // Rise beside the deposited panels when they cover the exit.
      const sides=axis<2?[[axis,sign]]:sign<0?[[0,-1]]:[[0,-1],[0,1],[1,-1],[1,1]];
      const clear=sides.map(([i,direction])=>{
        const edge=direction<0?Math.min(...staged.map(([min])=>min[i])):Math.max(...staged.map(([,max])=>max[i]));
        const position=edge+direction*flatGap+part.pivot[i]-(direction<0?part.box.max[i]:part.box.min[i]);
        return {axis:i,position,distance:Math.abs(position-exit[i])};
      }).reduce((a,b)=>a.distance<=b.distance?a:b);
      exit[clear.axis]=clear.position;
    }
    const flightZ=Math.max(exit[2],stagingTop+part.turnRadius+flatGap);
    const above=[exit[0],exit[1],flightZ];
    const [x,y,z]=scene.flatLayout.get(part);
    // Keep deposited parts in their final XY slots. The elevated layer leaves
    // room for parts still in the assembly and for subsequent exits.
    const points=[{p:part.pivot,turn:0},{p:end,turn:0},{p:exit,turn:0},
      {p:above,turn:0},{p:[x,y,flightZ],turn:1},{p:[x,y,z+lift],turn:1}];
    const segments=[];
    let length=0;
    for (let i=1;i<points.length;i++) {
      const from=points[i-1],to=points[i];
      const distance=Math.hypot(...subtract(to.p,from.p))+(to.turn-from.turn)*part.flatAngle*part.turnRadius;
      if (distance<=EPSILON) continue;
      segments.push({from,to,start:length,distance});
      length+=distance;
    }
    routes.set(part,{segments,length,start:total,fade,delta});
    staged.push([[x+part.flatBox.min[0],y+part.flatBox.min[1]],[x+part.flatBox.max[0],y+part.flatBox.max[1]]]);
    total+=length;
    parts.splice(parts.indexOf(part),1);
  }
  return {routes,lift,fallback,total};
}

export function prepareDisassembly(scene) {
  return scene.disassembly??=boxNet(scene)??planDisassembly(scene);
}

export function classicPartPose(part,spread) {
  const offset=part.explosion.map(value=>value*spread);
  return {point:p=>p.map((value,i)=>value+offset[i]),normal:p=>p,opacity:1};
}

export function partPose(scene,part,spread) {
  if (!spread || (scene.parts.length===1 && part.flatAngle===0)) {
    return {point:p=>p,normal:p=>p,opacity:1};
  }
  const plan=prepareDisassembly(scene);
  if (plan.bottom) return boxNetPose(plan,part,spread);
  const {routes,lift,total}=plan;
  const target=scene.flatLayout.get(part);
  const route=routes.get(part);
  const step=clamp(spread/transferEnd*total-route.start,0,route.length);
  const segment=route.segments.find(item=>step<item.start+item.distance);
  const t=segment?easeMotion(clamp((step-segment.start)/segment.distance,0,1)):1;
  const fade=route.fade && segment===route.segments[0];
  const turn=segment?segment.from.turn+(segment.to.turn-segment.from.turn)*t:1;
  const center=segment?mix(segment.from.p,segment.to.p,fade?Number(t>=.5):t):
    [target[0],target[1],target[2]+lift*(1-interval(spread,transferEnd,loweringEnd))];
  const normal=rotation(part.flatAxis,part.flatAngle*turn);
  return {point:p=>normal(subtract(p,part.pivot)).map((value,i)=>value+center[i]),normal,
    opacity:fade?easeMotion(Math.abs(2*t-1)):1};
}

export function buildScene(model, previous) {
  const reusable = new Map(previous?.parts.map(mesh => [mesh.id,mesh]));
  const parts = (model?.parts || []).map((part,index) => {
    const key = JSON.stringify([part.frame,part.thickness,part.outline,part.holes]);
    const cached = reusable.get(part.id);
    if (cached?.key === key && cached.index === index) return cached;
    const mesh = buildPart(part,index);
    mesh.key = key;
    return mesh;
  });
  if (!parts.length) return null;
  const box = bounds();
  for (const part of parts) { extend(box, part.box.min); extend(box, part.box.max); }
  const center = average(box.min, box.max);
  const size = box.min.map((value, i) => box.max[i] - value);
  const radius = Math.hypot(...size) / 2 || 1;
  const hasLidFrame = parts.some(part => part.id === 'lid-frame');
  for (const part of parts) {
    const direction = part.center.map((v, i) => v - center[i]);
    // Thin vertical dividers also lift clear of the base, including a centred divider.
    if (part.id.startsWith('divider')) direction[2] += radius * .35;
    if (part.id === (hasLidFrame ? 'lid-frame' : 'lid')) direction[2] += radius * .25;
    part.explosion = direction.map(v => v * .65);
  }
  const layout=flatLayout(parts,center);
  for (const [part,target] of layout) target[2]=box.min[2]+part.thickness/2;
  return {parts, box, center, size, radius, flatLayout:layout};
}

export function cameraAxes(yaw, elevation) {
  const s = Math.sin(yaw), c = Math.cos(yaw), h = Math.sin(elevation), d = Math.cos(elevation);
  return {right: [c, s, 0], down: [s*h, -c*h, -d], eye: [s*d, -c*d, h]};
}

export function transformPoint(point, offset, camera) {
  const delta = point.map((v, i) => v + offset[i] - camera.center[i]);
  const z = dot(delta, camera.eye);
  const q = camera.perspective ? camera.distance / Math.max(camera.distance * .05, camera.distance - z) : 1;
  return [camera.cx + dot(delta, camera.right) * camera.scale * q, camera.cy + dot(delta, camera.down) * camera.scale * q, z, q];
}

/** Low-frequency ambient shading is sampled in the physical coordinates of a panel.
 * Only neighbouring boards on the visible side of that panel contribute. */
export function makeOcclusion(face, parts, spread, hidden) {
  const {mesh} = face, [u0, v0, u1, v1] = mesh.uvBox;
  const nu = clamp(Math.ceil((u1-u0)/4)+1, 3, 65), nv = clamp(Math.ceil((v1-v0)/4)+1, 3, 65);
  const dx = (u1-u0)/(nu-1), dy = (v1-v0)/(nv-1), data = new Float32Array(nu*nv);
  const reach = Math.max(8, Math.min(32, Math.min(u1-u0,v1-v0)*.28));
  for (let j=0; j<nv; j++) for (let i=0; i<nu; i++) {
    const p = pointInFrame(mesh.frame, u0+dx*i, v0+dy*j, face.h).map((v,k) => v+mesh.explosion[k]*spread);
    let shade = 0;
    for (const other of parts) {
      if (other === mesh || hidden.has(other.id)) continue;
      let maxFront = 0, squared = 0;
      for (let k=0; k<3; k++) {
        const lo = other.box.min[k] + other.explosion[k]*spread - p[k];
        const hi = other.box.max[k] + other.explosion[k]*spread - p[k];
        maxFront += (face.normal[k] >= 0 ? hi : lo)*face.normal[k];
        const gap = Math.max(0, lo, -hi);
        squared += gap*gap;
      }
      if (maxFront <= .01 || squared >= reach*reach*4) continue;
      const occlusion = Math.exp(-Math.sqrt(squared)*2.2/reach) * Math.min(1,maxFront/reach);
      shade += .21*occlusion;
    }
    data[j*nu+i] = 1 - Math.min(.4,shade);
  }
  return {u0,v0,ku: 1/(dx || 1),kv: 1/(dy || 1),nu,nv,data};
}
