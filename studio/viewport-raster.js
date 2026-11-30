import {clamp, dot, makeOcclusion, partPose, transformPoint} from './viewport-mesh.js';

// A software depth buffer also works on workshop computers where WebGL is disabled.
const surfaceColor=[226,199,157], edgeColor=[174,133,89];
const light=[-.45,-.45,.77];

function baseLight(n) {
  return .85 + .21*Math.max(0,dot(n,light)) + .075*n[2] - .02*n[0];
}
function occSample(o,u,v) {
  const x=clamp((u-o.u0)*o.ku,0,o.nu-1.00001), y=clamp((v-o.v0)*o.kv,0,o.nv-1.00001);
  const i=x|0, j=y|0, ix=x-i, iy=y-j, p=i+j*o.nu, data=o.data;
  return (data[p]*(1-ix)+data[p+1]*ix)*(1-iy)+(data[p+o.nu]*(1-ix)+data[p+o.nu+1]*ix)*iy;
}

function drawTriangle(a,b,c,face,ctx,selection,opacity) {
  const {width,height,depth,data,owner,lighting}=ctx;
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
  const isEdge=face.kind==='edge', color=isEdge?edgeColor:surfaceColor;
  const intensity=1+(baseLight(face.normal)-1)*lighting;
  const occlusion=isEdge || !ctx.ambient ? null : face.occlusion;
  const idx=face.mesh.index+1;
  const highlight=selection===1?.12:selection===2?.23:0;
  const [red,green,blue]=color.map(value=>value*intensity*(1-highlight));
  for (let y=miny; y<maxy; y++) {
    let wb=ob+(y-miny)*eb, wc=oc+(y-miny)*ec, p=y*width+minx;
    for (let x=minx; x<maxx; x++,p++,wb+=db,wc+=dc) {
      if (wb<-.00001 || wc<-.00001 || wb+wc>1.00001) continue;
      const q=1/(a.q+dq*wb+eq*wc);
      const z=(a.z+dz*wb+ez*wc)*q;
      if (z<depth[p]) continue;
      depth[p]=z;
      if (opacity>=.5) owner[p]=idx;
      let shade=1;
      if (occlusion) {
        const u=(a.u+du*wb+eu*wc)*q, v=(a.v+dv*wb+ev*wc)*q;
        shade+=(occSample(occlusion,u,v)-1)*ctx.ambient;
      }
      const j=p*4;
      const r=red*shade+highlight*43, g=green*shade+highlight*124, b=blue*shade+highlight*94;
      if (opacity===1) {
        data[j]=r;
        data[j+1]=g;
        data[j+2]=b;
        data[j+3]=255;
      } else {
        const alpha=opacity+data[j+3]/255*(1-opacity), weight=opacity/alpha;
        data[j]=data[j]*(1-weight)+r*weight;
        data[j+1]=data[j+1]*(1-weight)+g*weight;
        data[j+2]=data[j+2]*(1-weight)+b*weight;
        data[j+3]=255*alpha;
      }
    }
  }
}

function drawEdge(a,b,part,ctx,opacity) {
  const {width,height,depth,lines,selected,related,style,scale,dpr}=ctx;
  const dx=b.x-a.x, dy=b.y-a.y, steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy))));
  const wire=style==='wireframe', pick=part.id===selected || related?.has(part.id);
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
      const ink=Math.round(coverage*maxAlpha*opacity*(hidden?.2:1)*127);
      const rank=ink+(ink&&pick?128:0);
      if (rank>lines[p]) lines[p]=rank;
    }
  }
}

export function makeRaster(document) {
  const canvas=document.createElement('canvas'), layers=canvas.getContext('2d');
  let frame=null, previousScene=null, ambientKey='';
  return {
    render(scene,camera,settings) {
      const {width,height,spread,hidden,selected,related,style,lighting,dpr,poses}=settings;
      if (!frame || frame.width!==width || frame.height!==height) {
        canvas.width=width; canvas.height=height;
        const image=layers.createImageData(width,height);
        frame={canvas,image,width,height,data:image.data,depth:new Float32Array(width*height),
          owner:new Uint16Array(width*height),lines:new Uint8Array(width*height)};
      }
      frame.data.fill(0); frame.depth.fill(-Infinity); frame.owner.fill(0); frame.lines.fill(0);
      const key=[...hidden].join('/');
      if (previousScene!==scene || key!==ambientKey) {
        for (const part of scene.parts) for (const face of part.faces)
          face.occlusion=makeOcclusion(face,scene.parts,0,hidden);
        previousScene=scene; ambientKey=key;
      }
      const ctx={...frame,selected,related,style,lighting,dpr,scale:camera.scale,ambient:Math.max(0,1-spread*12)};
      const draw=[];
      const visible=scene.parts.filter(part=>!hidden.has(part.id)).map(part=>[part,poses?.[part.index]??partPose(scene,part,spread)]);
      // Composite an obstruction's dissolving surface after opaque geometry.
      visible.sort((a,b)=>b[1].opacity-a[1].opacity);
      for (const [part,pose] of visible) {
        if (!pose.opacity) continue;
        const verts=part.vertices.map(({p,uv})=>{
          const world=pose.point(p);
          const [x,y,z,q]=transformPoint(world,[0,0,0],camera);
          return {world,x,y,z:z*q,q,u:uv[0]*q,v:uv[1]*q};
        });
        draw.push([part,verts,pose.opacity]);
        const faces=spread?new Map(part.faces.map(face=>[face,{...face,normal:pose.normal(face.normal)}])):null;
        for (const {corners:[a,b,c],face} of part.triangles) {
          const surface=faces?.get(face)??face;
          const eye=camera.perspective ? camera.position.map((n,i)=>n-verts[a].world[i]) : camera.eye;
          if (dot(surface.normal,eye)<=.00001) continue;
          drawTriangle(verts[a],verts[b],verts[c],surface,ctx,part.id===selected?1:related?.has(part.id)?2:0,pose.opacity);
        }
      }
      for (const [part,verts,opacity] of draw) for (const [a,b] of part.lines) drawEdge(verts[a],verts[b],part,ctx,opacity);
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
