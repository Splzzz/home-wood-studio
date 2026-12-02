// Ортографическая проекция с буфером глубины. Общая для PDF и автономной модели.
function paint(model,W,H,opt={}) {
  const {az=33,el=15,step=23,gap=0,highlight=0,min=-10,max=250,zoom=1,arrow=null,omit=[]}=opt;
  const rad=Math.PI/180, A=az*rad,B=el*rad, c=Math.cos,s=Math.sin;
  const basis=[[c(A),s(A),0],[s(A)*s(B),-c(A)*s(B),-c(B)],[s(A)*c(B),-c(A)*c(B),s(B)]];
  const add=(u,v,t=1)=>u.map((x,k)=>x+t*v[k]);
  const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const project=p=>basis.map(ax=>dot(p,ax));
  const panels=model.items.filter(p=>p.i<=step&&!omit.includes(p.i)&&(!gap||p.i<step||p.id.endsWith('.1')||(step===12&&['12.2','12.3'].includes(p.id))));
  const target=panels.find(p=>p.i===step);
  const bounds=[Infinity,Infinity,-Infinity,-Infinity];
  function include(p){
    for(let i=0;i<2;i++){bounds[i]=Math.min(bounds[i],p[i]);bounds[i+2]=Math.max(bounds[i+2],p[i])}
  }
  function pos(p,x,y,z) {
    const [u,v,n]=p.axes;
    return p.o.map((t,j)=>t+u[j]*x+v[j]*y+n[j]*z+(p.i===step?gap*p.d[j]:0));
  }
  for(let p of panels) for(let xy of model.shapes[p.i].rings[0])for(let z of [0,3]){
    let t=pos(p,...xy,z);
    if(t[2]>=min&&t[2]<=max)include(project(t));
    else if(p.i>=5&&p.i<=7) {t[2]=Math.max(min,Math.min(max,t[2]));include(project(t))}
  }
  let tips=arrow?[project(add(arrow,target.d,gap)),project(arrow)]:[];
  tips.forEach(include);
  let [l,t,r,b]=bounds;
  let k=.93*zoom*Math.min(W/(r-l||1),H/(b-t||1));
  let pixel=([x,y,z])=>[W/2+(x-(l+r)/2)*k,H/2+(y-(b+t)/2)*k,z];
  const zbuf=new Float32Array(W*H).fill(-1e6),img=new Uint8ClampedArray(W*H*4).fill(255);
  function tri(a,b,c,color){
    const dx=b[0]-a[0],dy=b[1]-a[1],ex=c[0]-a[0],ey=c[1]-a[1],det=dx*ey-ex*dy;
    if(Math.abs(det)<1e-8)return;
    let x0=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))), x1=Math.min(W-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    let y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))), y1=Math.min(H-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let y=y0;y<=y1;y++) for(let x=x0;x<=x1;x++){
      let u=((x-a[0])*ey-(y-a[1])*ex)/det,v=(dx*(y-a[1])-dy*(x-a[0]))/det;
      if(Math.min(u,v,1-u-v)<-1e-7)continue;
      let z=a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]),h=a[3]+u*(b[3]-a[3])+v*(c[3]-a[3]);
      let i=y*W+x;
      if(z<zbuf[i]||h<min||h>max)continue;
      zbuf[i]=z;
      for(let j=0;j<3;j++)img[4*i+j]=color[j];
    }
  }
  let edges=[];
  for(const p of panels){
    const shape=model.shapes[p.i],hot=p.i===highlight;
    let pt=(xy,z)=>{let pos3=pos(p,...xy,z);return [...pixel(project(pos3)),pos3[2]]};
    let n=project(p.axes[2]);
    let shade=.82+.18*Math.abs(n[2]*.7-n[1]*.58-n[0]*.4);
    const light=(hot?[102,208,192]:[255,229,182]).map(x=>x*shade);
    const side=hot?[32,105,97]:[133,78,45], ink=hot?[13,61,58]:[69,37,24];
    let z=n[2]>0?3:0;
    for(const [a,b,c] of shape.tri)tri(pt(a,z),pt(b,z),pt(c,z),light);
    for(const ring of shape.rings)for(let i=0;i<ring.length;i++){
      let a=ring[i],b=ring[(i+1)%ring.length];
      let u=pt(a,0),v=pt(b,0),w=pt(a,3),x=pt(b,3);
      tri(u,v,w,side);tri(v,w,x,side);
      edges.push([u,v,ink],[w,x,ink]);
    }
    if(z===3)for(const path of shape.etch)for(let j=1;j<path.length;j++)edges.push([pt(path[j-1],z),pt(path[j],z),hot?[27,116,107]:[161,106,56],1]);
  }
  for(let [a,b,col,fine] of edges){
    let count=Math.ceil(Math.max(Math.abs(a[0]-b[0]),Math.abs(a[1]-b[1])));
    let radius=Math.max(fine?.55:.76,k*(fine?.095:.125));
    for(let j=0;j<=count;j++){
      let f=j/(count||1),x=a[0]+(b[0]-a[0])*f,y=a[1]+(b[1]-a[1])*f,z=a[2]+(b[2]-a[2])*f,h=a[3]+(b[3]-a[3])*f;
      if(h<min||h>max)continue;
      for(let i=Math.ceil(x-radius);i<=x+radius;i++)for(let v=Math.ceil(y-radius);v<=y+radius;v++){
        let g=v*W+i;
        if(i<0||v<0||v>=H||i>=W||z+Math.max(.34,2/k)<zbuf[g])continue;
        for(let n=0;n<3;n++)img[g*4+n]=col[n];
      }
    }
  }
  // Мягкое контактное затемнение и затухание в местах обрезки вида.
  let offsets=[];
  for(let r of [1.4,4])for(let j=0;j<8;j++)offsets.push([Math.round(k*r*c(j*.785))+W*Math.round(k*r*s(j*.785)),r]);
  for(let g=0;g<zbuf.length;g++){
    let z=zbuf[g];if(z<-1e5)continue;
    let shade=1;
    for(let [n,r] of offsets)if(zbuf[g+n]>z+r*1.6)shade-=.023;
    let h=z*s(B)-c(B)*((Math.floor(g/W)-H/2)/k+(t+b)/2);
    let alpha=Math.min(1,(h-min)/4,(max-h)/4);
    for(let j=0;j<3;j++)img[4*g+j]=255+(img[4*g+j]*shade-255)*alpha;
  }
  return {img,tips:tips.map(pixel)};
}
