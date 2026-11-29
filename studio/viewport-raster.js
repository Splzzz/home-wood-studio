import {clamp, dot, makeOcclusion, transformPoint} from './viewport-mesh.js';

// A software depth buffer also works on workshop computers where WebGL is disabled.
// The material samples use physical millimetres so zooming never stretches the grain.
const materials = {
  birch: {base:[226,199,157], edge:[174,133,89], grain:1, plies:true},
  oak: {base:[194,153,104], edge:[161,119,80], grain:1.6, plies:false},
  walnut: {base:[143,101,76], edge:[116,81,58], grain:1.45, plies:false},
  mdf: {base:[194,159,115], edge:[165,125,83], grain:0, plies:false},
  cardboard: {base:[198,162,115], edge:[158,122,80], grain:.12, plies:false},
  acrylic: {base:[175,210,206], edge:[116,172,167], grain:0, plies:false}
};

export function findMaterial(value) {
  const key = String(value?.id || value?.name || value || '').toLowerCase();
  if (/walnut|орех/.test(key)) return 'walnut';
  if (/oak|wood|дуб|натуральн/.test(key)) return 'oak';
  if (/mdf|мдф/.test(key)) return 'mdf';
  if (/cardboard|картон/.test(key)) return 'cardboard';
  if (/acrylic|акрил/.test(key)) return 'acrylic';
  return 'birch';
}

const TEX = 512, grainTextures = new Map();
function lattice(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 97193)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise(x, y, seed) {
  const i=Math.floor(x), j=Math.floor(y), f=x-i, g=y-j;
  const a=f*f*(3-2*f), b=g*g*(3-2*g);
  const low=lattice(i,j,seed)*(1-a)+lattice(i+1,j,seed)*a;
  const high=lattice(i,j+1,seed)*(1-a)+lattice(i+1,j+1,seed)*a;
  return low*(1-b)+high*b;
}
function grain(seed) {
  if (grainTextures.has(seed)) return grainTextures.get(seed);
  const tex=new Int8Array(TEX*TEX);
  for (let y=0;y<TEX;y++) for (let x=0;x<TEX;x++) {
    const u=x*.7, v=y*.35, k=seed*17;
    const figure=noise(u*.010+k,v*.035,seed);
    const wobble=1.5*Math.sin(u*.026+k)+7*(figure-.5);
    const arch=Math.hypot((u-124-k)*.20, v-38-k*.45);
    const growth=(arch+wobble)*.19 + noise(u*.017,v*.055,seed)*.7;
    const phase=growth-Math.floor(growth);
    const line=Math.exp(-Math.pow((phase-.74)*8,2));
    const fibers=noise(u*.045,(v+wobble*.6)*1.1,seed);
    const band=Math.sin(growth*6.283)*1.5;
    const pores=lattice(x,y,11);
    tex[y*TEX+x]=Math.round((figure-.5)*15+(fibers-.5)*11-line*6+band*.7+(pores-.5)*3);
  }
  grainTextures.set(seed,tex);
  return tex;
}

const light=[-.45,-.45,.77];
const edgeTone=new Float32Array(256);
for (let i=0; i<256; i++) {
  const t=i/256, lamina=t*5, f=lamina-Math.floor(lamina);
  const glue=Math.exp(-Math.pow((f-.05)*9,2));
  edgeTone[i]=(Math.floor(lamina)%2 ? -.025 : .065) - glue*.16;
}

function baseLight(n) {
  return .85 + .21*Math.max(0,dot(n,light)) + .075*n[2] - .02*n[0];
}
function occSample(o,u,v) {
  const x=clamp((u-o.u0)*o.ku,0,o.nu-1.00001), y=clamp((v-o.v0)*o.kv,0,o.nv-1.00001);
  const i=x|0, j=y|0, ix=x-i, iy=y-j, p=i+j*o.nu, data=o.data;
  return (data[p]*(1-ix)+data[p+1]*ix)*(1-iy)+(data[p+o.nu]*(1-ix)+data[p+o.nu+1]*ix)*iy;
}

function drawTriangle(a,b,c,face,ctx,tex,selection) {
  const {width,height,depth,data,owner,mat,lighting}=ctx;
  const ax=a.x, ay=a.y;
  const bx=b.x-ax, by=b.y-ay, cx=c.x-ax, cy=c.y-ay;
  const den=bx*cy-by*cx;
  if (Math.abs(den)<.00001) return;
  const inv=1/den;
  const minx=clamp(Math.floor(Math.min(ax,b.x,c.x)),0,width);
  const maxx=clamp(Math.ceil(Math.max(ax,b.x,c.x)),0,width);
  const miny=clamp(Math.floor(Math.min(ay,b.y,c.y)),0,height);
  const maxy=clamp(Math.ceil(Math.max(ay,b.y,c.y)),0,height);
  const db=cy*inv, dc=-by*inv, eb=-cx*inv, ec=bx*inv;
  const ob=(cy*(minx+.5-ax)-cx*(miny+.5-ay))*inv;
  const oc=(bx*(miny+.5-ay)-by*(minx+.5-ax))*inv;
  const du=b.u-a.u, eu=c.u-a.u, dv=b.v-a.v, ev=c.v-a.v;
  const dz=b.z-a.z, ez=c.z-a.z, dq=b.q-a.q, eq=c.q-a.q;
  const isEdge=face.kind==='edge', material=isEdge?mat.edge:mat.base;
  const intensity=1+(baseLight(face.normal)-1)*lighting;
  const occlusion=face.occlusion, ti=face.mesh.thickness;
  const idx=face.mesh.index+1, delta=idx%4*37;
  const highlight=selection?.12:0;
  for (let y=miny; y<maxy; y++) {
    let wb=ob+(y-miny)*eb, wc=oc+(y-miny)*ec, p=y*width+minx;
    for (let x=minx; x<maxx; x++,p++,wb+=db,wc+=dc) {
      if (wb<-.00001 || wc<-.00001 || wb+wc>1.00001) continue;
      const q=1/(a.q+dq*wb+eq*wc);
      const z=(a.z+dz*wb+ez*wc)*q;
      if (z<depth[p]) continue;
      depth[p]=z; owner[p]=idx;
      const u=(a.u+du*wb+eu*wc)*q, v=(a.v+dv*wb+ev*wc)*q;
      let lum=intensity, g;
      if (isEdge) {
        const level=clamp(Math.floor(v*255/ti),0,255);
        lum+=mat.plies ? edgeTone[level] : .025;
        g=tex[((((v*9)|0)+delta)&511)*TEX+(((u*2.12)|0)&511)]*.4;
      } else {
        lum*=occSample(occlusion,u,v);
        g=tex[((((v/.35)|0)+delta)&511)*TEX+((((u/.7)|0)+delta)&511)]*mat.grain;
      }
      const j=p*4;
      data[j]=(material[0]+g)*lum*(1-highlight)+highlight*43;
      data[j+1]=(material[1]+g*.84)*lum*(1-highlight)+highlight*124;
      data[j+2]=(material[2]+g*.65)*lum*(1-highlight)+highlight*94;
      data[j+3]=255;
    }
  }
}

function drawEdge(a,b,part,ctx) {
  const {width,height,depth,lines,selected,style,scale,dpr}=ctx;
  const dx=b.x-a.x, dy=b.y-a.y, steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
  const wire=style==='wireframe', pick=part.id===selected;
  const maxAlpha=pick ? .92 : wire ? .68 : .28;
  const radius=dpr*(pick ? 1 : .55);
  const frontSlack=.27/Math.max(scale,.01)+.012;
  for (let j=0; j<=steps; j++) {
    const t=j/steps, x=a.x+t*dx, y=a.y+t*dy;
    const z=(a.z+t*(b.z-a.z))/(a.q+t*(b.q-a.q));
    const x0=Math.max(0,Math.floor(x-radius)), y0=Math.max(0,Math.floor(y-radius));
    const x1=Math.min(width-1,Math.ceil(x+radius)), y1=Math.min(height-1,Math.ceil(y+radius));
    for (let sy=y0; sy<=y1; sy++) for (let sx=x0; sx<=x1; sx++) {
      const p=sy*width+sx, hidden=z<depth[p]-frontSlack;
      if (hidden && !(wire || style==='transparent')) continue;
      const distance=Math.hypot(sx+.5-x,sy+.5-y);
      const coverage=clamp(radius+.44-distance,0,1);
      if (!coverage) continue;
      const rank=Math.round(coverage*maxAlpha*(hidden?.2:1)*127)+(pick?128:0);
      if (rank>lines[p]) lines[p]=rank;
    }
  }
}

export function makeRaster(document) {
  const canvas=document.createElement('canvas'), layers=canvas.getContext('2d');
  let frame=null, previousScene=null, ambientKey='';
  return {
    render(scene,camera,settings) {
      const {width,height,material,spread,hidden,selected,style,lighting,dpr}=settings;
      if (!frame || frame.width!==width || frame.height!==height) {
        canvas.width=width; canvas.height=height;
        const image=layers.createImageData(width,height);
        frame={canvas,image,width,height,data:image.data,depth:new Float32Array(width*height),
          owner:new Uint16Array(width*height),lines:new Uint8Array(width*height)};
      }
      frame.data.fill(0); frame.depth.fill(-Infinity); frame.owner.fill(0); frame.lines.fill(0);
      const key=[Math.round(spread*8),...hidden].join('/');
      if (previousScene!==scene || key!==ambientKey) {
        for (const part of scene.parts) for (const face of part.faces)
          face.occlusion=makeOcclusion(face,scene.parts,Math.round(spread*8)/8,hidden);
        previousScene=scene; ambientKey=key;
      }
      const ctx={...frame,mat:materials[material],selected,style,lighting,dpr,scale:camera.scale};
      const draw=[];
      for (const part of scene.parts) {
        if (hidden.has(part.id)) continue;
        const offset=part.explosion.map(n=>n*spread);
        const verts=part.vertices.map(({p,uv})=>{
          const [x,y,z,q]=transformPoint(p,offset,camera);
          return {x,y,z:z*q,q,u:uv[0]*q,v:uv[1]*q};
        });
        draw.push([part,verts]);
        const tex=grain(1+part.index%2);
        for (const {corners:[a,b,c],face} of part.triangles) {
          const eye=camera.perspective ? camera.position.map((n,i)=>n-part.vertices[a].p[i]-offset[i]) : camera.eye;
          if (dot(face.normal,eye)<=.00001) continue;
          drawTriangle(verts[a],verts[b],verts[c],face,ctx,tex,part.id===selected);
        }
      }
      for (const [part,verts] of draw) for (const [a,b] of part.lines) drawEdge(verts[a],verts[b],part,ctx);
      const wire=style==='wireframe', alpha=style==='transparent'?.43:1;
      for (let p=0,j=0;p<frame.lines.length;p++,j+=4) {
        const v=frame.lines[p], pick=v>=128, ink=(v&127)/127;
        const fill=wire ? 0 : frame.data[j+3]*alpha/255, added=ink+fill*(1-ink);
        if (!added) { frame.data[j+3]=0; continue; }
        const w=ink/added;
        frame.data[j]=frame.data[j]*(1-w)+(pick?30:81)*w;
        frame.data[j+1]=frame.data[j+1]*(1-w)+(pick?107:65)*w;
        frame.data[j+2]=frame.data[j+2]*(1-w)+(pick?78:44)*w;
        frame.data[j+3]=added*255;
      }
      layers.putImageData(frame.image,0,0);
      return frame;
    },
    clear(){frame=null; previousScene=null; canvas.width=canvas.height=1;}
  };
}
