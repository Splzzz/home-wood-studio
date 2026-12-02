// Координаты и индексы готовим один раз. Для печати остаётся отдельный paint.js.
function prepare(model){
 return model.items.map(p=>{
  const sh=model.shapes[p.i],points=[],lookup=new Map(),faces=[],edges=[],marks=[];
  function point([x,y],z){
   const key=x+','+y+','+z;
   if(!lookup.has(key)){
    lookup.set(key,points.length);
    for(let j=0;j<3;j++)points.push(p.o[j]+x*p.axes[0][j]+y*p.axes[1][j]+z*p.axes[2][j]);
   }
   return lookup.get(key);
  }
  for(const t of sh.tri)for(const z of [0,3])faces.push(...t.map(v=>point(v,z)),z);
  for(const r of sh.rings)for(let i=0;i<r.length;i++){
   let a=r[i],b=r[(i+1)%r.length],u=point(a,0),v=point(b,0),w=point(b,3),x=point(a,3);
   faces.push(u,v,w,1,u,w,x,1);edges.push(u,v,w,x);
  }
  for(const r of sh.etch)for(let i=1;i<r.length;i++)marks.push(point(r[i-1],3),point(r[i],3));
  return {...p,points:new Float64Array(points),screen:new Float64Array(points.length),faces,edges,marks};
 });
}
function surface(w,h){
 const image=new ImageData(w,h);
 return {image,depth:new Float32Array(w*h),pixels:new Uint32Array(image.data.buffer)};
}
function live(mesh,buf,step,az,el,gap,zoom,fast){
 const {depth,pixels,image:{width:w,height:h}}=buf;
 depth.fill(-1e6);pixels.fill(0xffffffff);
 const a=az*Math.PI/180,b=el*Math.PI/180,C=Math.cos(a),S=Math.sin(a),c=Math.cos(b),s=Math.sin(b);
 const panels=mesh.filter(p=>p.i<=step&&(!gap||p.i<step||p.id.endsWith('.1')||step===12&&['12.2','12.3'].includes(p.id)));
 let l=Infinity,r=-Infinity,t=Infinity,u=-Infinity;
 const rgb=(r,g,b)=>0xff000000|(b<<16)|(g<<8)|r;
 for(const p of panels){
  const off=p.i===step?gap:0,q=p.screen,v=p.points;
  for(let i=0;i<v.length;i+=3){
   const x=v[i]+off*p.d[0],y=v[i+1]+off*p.d[1],z=v[i+2]+off*p.d[2],h=S*x-C*y;
   q[i]=C*x+S*y;q[i+1]=s*h-c*z;q[i+2]=c*h+s*z;
   l=Math.min(l,q[i]);r=Math.max(r,q[i]);t=Math.min(t,q[i+1]);u=Math.max(u,q[i+1]);
  }
 }
 const k=.93*zoom*Math.min(w/(r-l),h/(u-t)),ox=(w-(l+r)*k)/2,oy=(h-(t+u)*k)/2;
 for(const p of panels){
  const q=p.screen,F=p.faces,[nx,ny,nz]=p.axes[2],m=S*nx-C*ny,normal=c*m+s*nz;
  const hot=p.i===step,shade=.82+.18*Math.abs(normal*.7-(s*m-c*nz)*.58-(C*nx+S*ny)*.4);
  p.front=normal>0?3:0;
  const face=hot?rgb(102*shade,208*shade,192*shade):rgb(255*shade,229*shade,182*shade);
  const side=hot?rgb(32,105,97):rgb(133,78,45);
  for(let i=0;i<q.length;i+=3){q[i]=ox+k*q[i];q[i+1]=oy+k*q[i+1]}
  for(let i=0;i<F.length;i+=4){
   const type=F[i+3];if(type!==1&&type!==p.front)continue;
   let a=F[i],b=F[i+1],d=F[i+2],tmp;
   if(q[a+1]>q[b+1]){tmp=a;a=b;b=tmp}
   if(q[b+1]>q[d+1]){tmp=b;b=d;d=tmp}
   if(q[a+1]>q[b+1]){tmp=a;a=b;b=tmp}
   const dy=q[d+1]-q[a+1];if(dy<1e-8)continue;
   const dx=(q[d]-q[a])/dy,dz=(q[d+2]-q[a+2])/dy,mid=q[b+1]-q[a+1],span=q[b]-q[a]-dx*mid;
   if(Math.abs(span)<1e-8)continue;
   const grad=(q[b+2]-q[a+2]-dz*mid)/span,color=type===1?side:face;
   for(let half=0;half<2;half++){
    const f=half?b:a,g=half?d:b;
    const slope=(q[g]-q[f])/(q[g+1]-q[f+1]);
    const end=Math.min(h,Math.ceil(q[g+1]));
    for(let y=Math.max(0,Math.ceil(q[f+1]));y<end;y++){
     const v=y-q[a+1],x=q[a]+dx*v,e=q[f]+slope*(y-q[f+1]);
     const start=Math.max(0,Math.ceil(Math.min(x,e)-1e-7)),stop=y*w+Math.min(w,Math.ceil(Math.max(x,e)+1e-7));
     let z=q[a+2]+dz*v+(start-x)*grad;
     for(let j=y*w+start;j<stop;j++,z+=grad)if(z>=depth[j]){depth[j]=z;pixels[j]=color}
    }
   }
  }
 }
 for(const p of panels){
  const q=p.screen,hot=p.i===step;
  for(let f=0;f<=(p.front?1:0);f++){
   const E=f?p.marks:p.edges,color=f?(hot?rgb(27,116,107):rgb(161,106,56)):(hot?rgb(13,61,58):rgb(69,37,24));
   const thick=k*(f?.19:.25)>1.55;
   for(let i=0;i<E.length;i+=2){
    const a=E[i],b=E[i+1];
    let x=q[a],y=q[a+1],z=q[a+2]+Math.max(.34,2/k);
    const n=Math.ceil(Math.max(Math.abs(q[b]-x),Math.abs(q[b+1]-y)))||1;
    const dx=(q[b]-x)/n,dy=(q[b+1]-y)/n,dz=(q[b+2]-q[a+2])/n,extra=Math.abs(dx)>Math.abs(dy)?w:1;
    for(let j=0;j<=n;j++,x+=dx,y+=dy,z+=dz){
     if(x<0||x>w-2||y<0||y>h-2)continue;
     const pos=Math.round(y)*w+Math.round(x);
     if(z>=depth[pos])pixels[pos]=color;
     if(thick&&z>=depth[pos+extra])pixels[pos+extra]=color;
    }
   }
  }
 }
 if(!fast){
  const data=buf.image.data,dist=Math.max(1,Math.round(k*2)),v=dist*w;
  for(let i=0;i<depth.length;i++){
   const z=depth[i]+3.2;if(z<-1e5)continue;
   const hits=(depth[i-dist]>z)+(depth[i+dist]>z)+(depth[i-v]>z)+(depth[i+v]>z);
   if(hits){const f=1-.065*hits;data[i*4]*=f;data[i*4+1]*=f;data[i*4+2]*=f}
  }
 }
}
