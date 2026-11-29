// All coordinates in this module are millimetres in the kernel's right-handed frame.
const EPSILON = 1e-8;
export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const average = (a, b) => a.map((value, index) => (value + b[index]) / 2);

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
  return mesh;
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
  return {parts, box, center, size, radius};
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
