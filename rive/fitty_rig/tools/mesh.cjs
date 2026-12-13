// Computes each image Mesh (vertices, triangles, weights, bind tendons) from the part's alpha and the bone
// positions in rig.json, and puts the result into that one <Mesh> in scene.rml (between its mesh markers).
// It never writes any other markup.   node mesh.cjs [--dry]   (cwd = repo root)
const sharp=require(process.cwd()+'/node_modules/sharp');const fs=require('fs');const path=require('path');
const here=__dirname;const rig=JSON.parse(fs.readFileSync(path.join(here,'rig.json')));const boxes=JSON.parse(fs.readFileSync(path.join(here,'boxes.json')));
const SCENE='rive/fitty_rig/scene.rml';const [OX,OY]=rig.offset;const W=420,H=460;
const B={};for(const b of rig.bones){B[b.id]=b;if(!b.start)b.start=B[b.parent].end;b.ang=Math.atan2(b.end[1]-b.start[1],b.end[0]-b.start[0]);b.len=Math.hypot(b.end[0]-b.start[0],b.end[1]-b.start[1]);}
const f=(n,d=2)=>{const s=(+n).toFixed(d).replace(/\.?0+$/,'');return s==='-0'?'0':s;};
function boneTable(){for(const b of rig.bones){const p=b.parent&&B[b.parent];const chain=p&&!b.root;let s=`${b.id} ${b.name}: `;
  if(chain)s+=`<Bone length="${f(b.len)}" rotation="${f(b.ang-p.ang,4)}"`;
  else if(p){const dx=b.start[0]-p.start[0],dy=b.start[1]-p.start[1],c=Math.cos(-p.ang),sn=Math.sin(-p.ang);s+=`<RootBone x="${f(dx*c-dy*sn)}" y="${f(dx*sn+dy*c)}" length="${f(b.len)}" rotation="${f(b.ang-p.ang,4)}"`;}
  else s+=`<RootBone x="${f(b.start[0])}" y="${f(b.start[1])}" length="${f(b.len)}" rotation="${f(b.ang,4)}"`;
  console.log(s+` name="${b.name}" id="${b.id}">`);}}
const ss=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
async function build(part){
  const box=boxes[part.name];const {data:img,info}=await sharp('rive/fitty_rig/art/'+part.name+'.webp').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  // the art may be a k-times texture of its box (boxes.json stays in canvas units): k = image pixels per canvas unit
  const iw=info.width,ih=info.height,kx=iw/box.w,ky=ih/box.h;
  const alpha=(x,y)=>{x=(x-box.x)*kx+(kx-1)/2;y=(y-box.y)*ky+(ky-1)/2;const x0=Math.floor(x),y0=Math.floor(y);const g=(i,j)=>(i<0||j<0||i>=iw||j>=ih)?0:img[(j*iw+i)*4+3];const fx=x-x0,fy=y-y0;
    return g(x0,y0)*(1-fx)*(1-fy)+g(x0+1,y0)*fx*(1-fy)+g(x0,y0+1)*(1-fx)*fy+g(x0+1,y0+1)*fx*fy;};
  const bs=part.bones.map(i=>B[i]);const J=[bs[0].start,...bs.map(b=>b.end)];const segL=bs.map(b=>b.len);const cum=[0];for(const l of segL)cum.push(cum[cum.length-1]+l);const L=cum[cum.length-1];
  const pos=s=>{let k=0;while(k<bs.length-1&&s>cum[k+1])k++;const t=(s-cum[k])/segL[k];return [J[k][0]+(J[k+1][0]-J[k][0])*t,J[k][1]+(J[k+1][1]-J[k][1])*t];};
  const dirAng=s=>{let k=0;while(k<bs.length-1&&s>cum[k+1])k++;let a=bs[k].ang;
    for(let j=1;j<bs.length;j++){const b=part.jw[j-1]*0.9;const d=s-cum[j];if(Math.abs(d)<b){let a0=bs[j-1].ang,a1=bs[j].ang;let da=a1-a0;while(da>Math.PI)da-=2*Math.PI;while(da<-Math.PI)da+=2*Math.PI;a=a0+da*(0.5+0.5*d/b);}}return a;};
  // stations: joint rows (on the joint line and on each side), then fill the straight sections
  let st=new Set([-part.startExt,L+part.endExt]);
  for(let j=1;j<bs.length;j++){const w=part.jw[j-1];for(const k of(part.plainJoints?[0]:[-0.75,-0.32,0,0.32,0.75]))st.add(cum[j]+k*w);}
  st.add(0);
  let arr=[...st].filter(s=>s>=-part.startExt&&s<=L+part.endExt).sort((a,b)=>a-b);const out=[];
  for(let i=0;i<arr.length;i++){out.push(arr[i]);if(i<arr.length-1){const g=arr[i+1]-arr[i];const n=Math.ceil(g/part.gap);for(let k=1;k<n;k++)out.push(arr[i]+g*k/n);}}
  arr=out.filter((s,i)=>i===0||s-out[i-1]>1.5);
  const ext=s=>{const p=pos(s),a=dirAng(s),nx=-Math.sin(a),ny=Math.cos(a);let lo=null,hi=null;for(let t=-part.R;t<=part.R;t+=0.5){if(alpha(p[0]+nx*t,p[1]+ny*t)>12){if(lo===null)lo=t;hi=t;}}return [lo,hi];};
  let rows=arr.map((s,i)=>{const a=i?(arr[i-1]+s)/2:s-3,b=i<arr.length-1?(arr[i+1]+s)/2:s+3;let lo=null,hi=null;for(let k=0;k<=8;k++){const e=ext(a+(b-a)*k/8);if(e[0]!==null){lo=lo===null?e[0]:Math.min(lo,e[0]);hi=hi===null?e[1]:Math.max(hi,e[1]);}}return {s,lo,hi};});
  while(rows.length&&rows[0].lo===null)rows.shift();while(rows.length&&rows[rows.length-1].lo===null)rows.pop();
  for(const r of rows){if(r.lo===null){r.lo=-4;r.hi=4;}r.lo=Math.min(r.lo-5,-4);r.hi=Math.max(r.hi+5,4);}
  const n=part.across;const V=[];const idx=(i,k)=>i*n+k;
  rows.forEach((r,i)=>{const p=pos(r.s),a=dirAng(r.s),nx=-Math.sin(a),ny=Math.cos(a);
    const ts=n===3?[r.lo,0,r.hi]:[r.lo,r.lo*0.5,0,r.hi*0.5,r.hi];
    // weights for this row
    const fj=[1];for(let j=1;j<bs.length;j++)fj.push(ss((r.s-(cum[j]-part.hw[j-1]))/(2*part.hw[j-1])));fj.push(0);
    let w=bs.map((_,k)=>fj[k]*(1-fj[k+1]));const tot=w.reduce((a,b)=>a+b,0);w=w.map(x=>x/tot);
    let q=w.map(x=>Math.round(x*255));q=q.map(x=>x<4?0:x);let d=255-q.reduce((a,b)=>a+b,0);q[q.indexOf(Math.max(...q))]+=d;
    ts.forEach((t,k)=>V.push({x:p[0]+nx*t,y:p[1]+ny*t,q,edge:k===0||k===n-1||i===0||i===rows.length-1,i,k}));});
  const T=[];for(let i=0;i<rows.length-1;i++)for(let k=0;k<n-1;k++){const a=idx(i,k),b=idx(i,k+1),c=idx(i+1,k+1),d=idx(i+1,k);if((i+k)%2===0)T.push([a,b,c],[a,c,d]);else T.push([a,b,d],[b,c,d]);}
  // contour first (perimeter order), then interior
  const order=[];for(let i=0;i<rows.length;i++)order.push(idx(i,0));for(let k=1;k<n;k++)order.push(idx(rows.length-1,k));for(let i=rows.length-2;i>=0;i--)order.push(idx(i,n-1));for(let k=n-2;k>=1;k--)order.push(idx(0,k));
  const nContour=order.length;for(let i=0;i<V.length;i++)if(!order.includes(i))order.push(i);const remap=[];order.forEach((o,ni)=>remap[o]=ni);
  const bytes=[];for(const t of T)for(const v of t){let x=remap[v];do{let b=x&0x7f;x>>>=7;if(x)b|=0x80;bytes.push(b);}while(x);}
  const cx=box.x+box.w/2,cy=box.y+box.h/2;
  let xml=`<Mesh triangleIndexBytes="${Buffer.from(bytes).toString('base64')}" name="${part.name} mesh">\n`;
  order.forEach((o,ni)=>{const v=V[o];let ind=0,val=0,slot=0;v.q.forEach((x,k)=>{if(x>0){ind|=(k+1)<<(8*slot);val|=x<<(8*slot);slot++;}});
    const tag=ni<nContour?'ContourMeshVertex':'MeshVertex';
    xml+=`<${tag} x="${f(v.x-cx)}" y="${f(v.y-cy)}" u="${f((v.x-box.x)/box.w,4)}" v="${f((v.y-box.y)/box.h,4)}"><Weight values="${val}" indices="${ind}"/></${tag}>\n`;});
  xml+=`<Skin xx="1" xy="0" yx="0" yy="1" tx="${f(cx+OX)}" ty="${f(cy+OY)}" name="Skin">\n`;
  for(const b of bs){const c=Math.cos(b.ang),s=Math.sin(b.ang);xml+=`<Tendon boneId="${b.id}" xx="${f(c,5)}" xy="${f(s,5)}" yx="${f(-s,5)}" yy="${f(c,5)}" tx="${f(b.start[0]+OX)}" ty="${f(b.start[1]+OY)}" name="${b.name}"/>\n`;}
  xml+=`</Skin>\n</Mesh>`;
  // audit: art outside the mesh, transparent share
  const mask=new Uint8Array(box.w*box.h);for(const t of T){const p=t.map(i=>V[i]);const x0=Math.floor(Math.min(...p.map(q=>q.x))),x1=Math.ceil(Math.max(...p.map(q=>q.x))),y0=Math.floor(Math.min(...p.map(q=>q.y))),y1=Math.ceil(Math.max(...p.map(q=>q.y)));
    const E=(a,b,x,y)=>(b.x-a.x)*(y-a.y)-(b.y-a.y)*(x-a.x);for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){const w0=E(p[0],p[1],x+.5,y+.5),w1=E(p[1],p[2],x+.5,y+.5),w2=E(p[2],p[0],x+.5,y+.5);if((w0>=0&&w1>=0&&w2>=0)||(w0<=0&&w1<=0&&w2<=0)){const ix=x-box.x,iy=y-box.y;if(ix>=0&&iy>=0&&ix<box.w&&iy<box.h)mask[iy*box.w+ix]=1;}}}
  let outside=0,inArt=0,inAll=0;for(let i=0;i<box.w*box.h;i++){const a=img[(Math.min(ih-1,Math.floor((Math.floor(i/box.w)+.5)*ky))*iw+Math.min(iw-1,Math.floor((i%box.w+.5)*kx)))*4+3];if(mask[i]){inAll++;if(a>26)inArt++;}else if(a>26)outside++;}
  console.log(`${part.name}: ${V.length} verts, ${T.length} tris, ${rows.length} rows; art outside mesh ${outside}px; transparent share ${(100*(1-inArt/inAll)).toFixed(0)}%`);
  return {xml,V,T,bs};
}
(async()=>{
  if(process.argv.includes('--bones')){boneTable();return;}
  let scene=process.argv.includes('--dry')?null:fs.readFileSync(SCENE,'utf8');
  for(const part of rig.parts){const {xml}=await build(part);if(scene===null)continue;
    const a=`<!--mesh:${part.name}-->`,b=`<!--/mesh:${part.name}-->`;const i=scene.indexOf(a),j=scene.indexOf(b);if(i<0||j<0){console.log('  no marker for',part.name);continue;}
    scene=scene.slice(0,i+a.length)+'\n'+xml+'\n'+scene.slice(j);}
  if(scene!==null)fs.writeFileSync(SCENE,scene);
})();
