// node cut2.cjs (cwd = repo root): ribbons (loop swirl) + shards from the black-background generations. Images + boxes.json only.
const sharp=require(process.cwd()+'/node_modules/sharp');const fs=require('fs');const path=require('path');
const S=__dirname,OUT='rive/fitty_rig/art/',PARTS=path.join(S,'parts');const K=2.5;
const boxes=JSON.parse(fs.readFileSync('rive/fitty_rig/tools/boxes.json'));
async function glow(file,thr,gain,amax){const r=await sharp(file).removeAlpha().raw().toBuffer({resolveWithObject:true});const w=r.info.width,h=r.info.height;const o=Buffer.alloc(w*h*4);
 for(let p=0;p<w*h;p++){const R=r.data[p*3],G=r.data[p*3+1],B=r.data[p*3+2];const m=Math.max(R,G,B);let a=Math.min(1,Math.max(0,(m-thr)/(255-thr))*gain);if(a<=0)continue;const u=Math.max(m,1);
  o[p*4]=Math.min(255,R/u*255*0.85+R*0.15);o[p*4+1]=Math.min(255,G/u*255*0.85+G*0.15);o[p*4+2]=Math.min(255,B/u*255*0.85+B*0.15);o[p*4+3]=Math.round(a*255*amax);}
 return {o,w,h};}
const bbox=(o,w,h,t)=>{let x0=w,y0=h,x1=0,y1=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(o[(y*w+x)*4+3]>t){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}return [x0,y0,x1,y1];};
(async()=>{
 { const {o,w,h}=await glow(path.join(S,'gen/rib2.jpg'),14,1.9,0.9);const [x0,y0,x1,y1]=bbox(o,w,h,16);const cw=x1-x0+1,ch=y1-y0+1;
   const BW=112,BH=Math.round(BW*ch/cw/2)*2;const tw=BW*K,th=BH*K;
   const buf=await sharp(o,{raw:{width:w,height:h,channels:4}}).extract({left:x0,top:y0,width:cw,height:ch}).resize(tw,th,{fit:'fill',kernel:'lanczos3'}).png().toBuffer();
   await sharp(buf).webp({quality:90,alphaQuality:95,effort:6}).toFile(OUT+'ribbons_r.webp');await sharp(buf).flop().webp({quality:90,alphaQuality:95,effort:6}).toFile(OUT+'ribbons_l.webp');
   await sharp(buf).toFile(path.join(PARTS,'ribbons_r.png'));await sharp(buf).flop().toFile(path.join(PARTS,'ribbons_l.png'));
   const X=266,Y=Math.round(186-BH*0.52);boxes.ribbons_r={x:X,y:Y,w:BW,h:BH};boxes.ribbons_l={x:420-X-BW,y:Y,w:BW,h:BH};console.log('ribbons',cw,ch,JSON.stringify(boxes.ribbons_r)); }
 { const {o,w,h}=await glow(path.join(S,'gen/shards1.jpg'),22,2.6,0.8);
   // label connected shards, split alternately into two layers
   const lab=new Int32Array(w*h);let n=0;const st=[];const comp=[];
   for(let p=0;p<w*h;p++){if(o[p*4+3]<=20||lab[p])continue;n++;let cnt=0;st.push(p);lab[p]=n;while(st.length){const q=st.pop();cnt++;const x=q%w,y=(q-x)/w;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=w||yy>=h)continue;const t=yy*w+xx;if(!lab[t]&&o[t*4+3]>20){lab[t]=n;st.push(t);}}}comp[n]=cnt;}
   // dilate labels a little so soft edges follow their shard
   const big=[...comp.keys()].filter(i=>comp[i]>12);const side={};big.forEach((id,i)=>side[id]=i%2);console.log('shards',big.length);
   const sc=0.75;for(const L of [0,1]){const b=Buffer.alloc(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=y*w+x;if(!o[p*4+3])continue;let id=lab[p];if(!id){for(let r=1;r<=4&&!id;r++)for(let dy=-r;dy<=r&&!id;dy++)for(let dx=-r;dx<=r;dx++){const xx=x+dx,yy=y+dy;if(xx>=0&&yy>=0&&xx<w&&yy<h&&lab[yy*w+xx]){id=lab[yy*w+xx];break;}}}
       if(id&&side[id]===L)for(let c=0;c<4;c++)b[p*4+c]=o[p*4+c];}
     const [x0,y0,x1,y1]=bbox(b,w,h,10);const cw=x1-x0+1,ch=y1-y0+1;const name=L?'shards_b':'shards_a';
     const img=sharp(b,{raw:{width:w,height:h,channels:4}}).extract({left:x0,top:y0,width:cw,height:ch}).resize(Math.round(cw*sc));
     await img.clone().webp({quality:88,alphaQuality:95,effort:6}).toFile(OUT+name+'.webp');await img.clone().png().toFile(path.join(PARTS,name+'.png'));
     const u=0.46; // canvas units per source px
     console.log(name,'Image x',(((x0+x1)/2-512)*u).toFixed(1),'y',(((y0+y1)/2-512)*u).toFixed(1),'scale',(u/sc).toFixed(3),'px',Math.round(cw*sc),Math.round(ch*sc));}
 }
 fs.writeFileSync('rive/fitty_rig/tools/boxes.json',JSON.stringify(boxes,null,1));
})();
