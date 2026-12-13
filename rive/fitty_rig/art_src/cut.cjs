// node cut.cjs  (cwd = repo root). Cuts the approved keyed figure into overlapping rig parts + makes the ribbons.
// Converts images only; writes art/*.webp, tools/boxes.json and PNG copies in the scratchpad. No markup.
const sharp=require(process.cwd()+'/node_modules/sharp');const fs=require('fs');const path=require('path');
const S=__dirname,OUT='rive/fitty_rig/art/',PARTS=path.join(S,'parts');fs.mkdirSync(PARTS,{recursive:true});
const CX=416,NY=282,K=2.5;const cvx=x=>(x-CX)/K+210,cvy=y=>(y-NY)/K+80;
const sm=(a,b,v)=>{let t=(v-a)/(b-a);t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};
const boxes=JSON.parse(fs.readFileSync('rive/fitty_rig/tools/boxes.json'));
(async()=>{
 const {data:d,info}=await sharp(path.join(S,'gen/fig2_rgba.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true});const W=info.width,H=info.height;
 const armR=(x,y)=>{const lx=524+Math.max(0,y-395)*0.3;return sm(lx-2,lx+2,x)*sm(280,284,y);};const armL=(x,y)=>armR(2*CX-x,y);
 const circ=(x,y,cx,cy,r)=>sm(r+3,r-3,Math.hypot(x-cx,y-cy));
 const vy=x=>672-Math.abs(x-CX)*0.72;
 const M={
  head:(x,y)=>sm(288,272,y)*(y<268?1:sm(50,42,Math.abs(x-CX))),
  arm_r:armR, arm_l:armL,
  torso:(x,y)=>{const body=(1-armR(x,y))*(1-armL(x,y));const stub=Math.max(circ(x,y,566,345,30),circ(x,y,266,345,30),circ(x,y,540,345,32),circ(x,y,292,345,32));
    let w=Math.max(body,stub)*sm(vy(x)+2,vy(x)-2,y)*sm(253,257,y);if(y<274)w*=sm(36,32,Math.abs(x-CX));return w;},
  leg_r:(x,y)=>Math.max(sm(vy(x)-2,vy(x)+2,y),circ(x,y,482,640,52))*sm(CX-2,CX+2,x)*sm(566,570,y)*(1-armR(x,y)),
  leg_l:(x,y)=>Math.max(sm(vy(x)-2,vy(x)+2,y),circ(x,y,350,640,52))*sm(CX+2,CX-2,x)*sm(566,570,y)*(1-armL(x,y)),
 };
 for(const [name,fn] of Object.entries(M)){
  const o=Buffer.alloc(W*H*4);let x0=W,y0=H,x1=0,y1=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4;let a=d[i+3]*fn(x,y);if(a<3)continue;let sh=1;
    if(name==='torso'&&y<276)sh=0.45+0.55*sm(262,276,y);            // neck stub under the chin: shaded
    o[i]=d[i]*sh;o[i+1]=d[i+1]*sh;o[i+2]=d[i+2]*sh;o[i+3]=Math.round(a);if(a>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}}
  x0-=4;y0-=4;x1+=4;y1+=4;x0-=((x0-CX)%5+5)%5;y0-=((y0-NY)%5+5)%5;let w=x1-x0+1,h=y1-y0+1;w=Math.ceil(w/5)*5;h=Math.ceil(h/5)*5;
  boxes[name]={x:+cvx(x0).toFixed(2),y:+cvy(y0).toFixed(2),w:+(w/K).toFixed(2),h:+(h/K).toFixed(2)};
  const img=sharp(o,{raw:{width:W,height:H,channels:4}}).extract({left:x0,top:y0,width:w,height:h});
  await img.clone().webp({quality:92,alphaQuality:100,effort:6}).toFile(OUT+name+'.webp');await img.clone().png().toFile(path.join(PARTS,name+'.png'));
  console.log(name,'px',x0,y0,w,h,'box',JSON.stringify(boxes[name]));
 }
 // eyes
 let ex=[0,0],ey=[0,0],en=[0,0];for(let y=150;y<230;y++)for(let x=340;x<492;x++){const i=(y*W+x)*4;if(d[i+1]>215&&d[i]>120){const s=x<CX?0:1;ex[s]+=x;ey[s]+=y;en[s]++;}}
 for(const s of [0,1])console.log('eye',s,'px',(ex[s]/en[s]).toFixed(1),(ey[s]/en[s]).toFixed(1),'rel neck (canvas)',((ex[s]/en[s]-CX)/K).toFixed(2),((ey[s]/en[s]-NY)/K).toFixed(2),'n',en[s]);
 // ribbons: glow on black -> alpha from luminance, un-premultiplied colour
 const RL=135; // canvas units long
 const r=await sharp(path.join(S,'gen/rib1.jpg')).removeAlpha().raw().toBuffer({resolveWithObject:true});const rw=r.info.width,rh=r.info.height;const ro=Buffer.alloc(rw*rh*4);let a0=rw,b0=rh,a1=0,b1=0;
 for(let p=0;p<rw*rh;p++){const R=r.data[p*3],G=r.data[p*3+1],B=r.data[p*3+2];const m=Math.max(R,G,B);let a=Math.max(0,(m-14)/(255-14));a=Math.min(1,a*1.9);if(a<=0)continue;const u=Math.max(m,1);const g=1.0;
   ro[p*4]=Math.min(255,R/u*255*0.9*g+R*0.1);ro[p*4+1]=Math.min(255,G/u*255*0.9+G*0.1);ro[p*4+2]=Math.min(255,B/u*255*0.9+B*0.1);ro[p*4+3]=Math.round(a*255*0.92);
   if(a>0.06){const x=p%rw,y=(p-x)/rw;if(x<a0)a0=x;if(x>a1)a1=x;if(y<b0)b0=y;if(y>b1)b1=y;}}
 const cw=a1-a0+1,ch=b1-b0+1;const tw=340,th=115;
 // start row: alpha-weighted mean y of the leftmost 6% columns
 let sy=0,sn=0;for(let y=b0;y<=b1;y++)for(let x=a0;x<a0+cw*0.06;x++){const a=ro[(y*rw+x)*4+3];sy+=a*y;sn+=a;}sy=(sy/sn-b0)/ch; console.log('ribbon content',cw,ch,'->',tw,th,'start row frac',sy.toFixed(3));
 const rib=sharp(ro,{raw:{width:rw,height:rh,channels:4}}).extract({left:a0,top:b0,width:cw,height:ch}).resize(tw,th,{kernel:'lanczos3',fit:'fill'});
 const ribBuf=await rib.png().toBuffer();
 await sharp(ribBuf).webp({quality:90,alphaQuality:95,effort:6}).toFile(OUT+'ribbons_r.webp');await sharp(ribBuf).flop().webp({quality:90,alphaQuality:95,effort:6}).toFile(OUT+'ribbons_l.webp');
 await sharp(ribBuf).toFile(path.join(PARTS,'ribbons_r.png'));await sharp(ribBuf).flop().toFile(path.join(PARTS,'ribbons_l.png'));
 const RX=306,RY=180;const bw=tw/K,bh=th/K;
 boxes.ribbons_r={x:RX,y:Math.round(RY-sy*bh),w:+bw.toFixed(2),h:+bh.toFixed(2)};boxes.ribbons_l={x:+(420-RX-bw).toFixed(2),y:boxes.ribbons_r.y,w:boxes.ribbons_r.w,h:boxes.ribbons_r.h};
 console.log('ribbons box',JSON.stringify(boxes.ribbons_r),JSON.stringify(boxes.ribbons_l));
 fs.writeFileSync('rive/fitty_rig/tools/boxes.json',JSON.stringify(boxes,null,1));
 // contact sheet of parts on black
 const names=['head','torso','arm_r','arm_l','leg_r','leg_l','ribbons_r','ribbons_l'];let X=10;const comps=[];for(const n of names){const m=await sharp(path.join(PARTS,n+'.png')).metadata();comps.push({input:path.join(PARTS,n+'.png'),left:X,top:10});X+=m.width+16;}
 await sharp({create:{width:X,height:660,channels:3,background:'#101418'}}).composite(comps).png().toFile(path.join(S,'sheets/parts_sheet.png'));
})();
