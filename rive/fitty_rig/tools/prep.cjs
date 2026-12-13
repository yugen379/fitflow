// LEGACY (old 1x sliced art). The rig now uses the redrawn 2.5x parts from art_src/ (key.cjs, cut.cjs, cut2.cjs).
// Running this would overwrite art/*.webp and boxes.json with the old art, so it needs --legacy.
if(!process.argv.includes('--legacy')){console.log('prep.cjs is legacy: the art now comes from rive/fitty_rig/art_src (see scene.rml header). Pass --legacy to force.');process.exit(0);}
// Art prep: builds bend-ready part PNGs (420x460 canvas space, cropped) from the app's own Fitty slices.
// Converts images only; writes no markup.  node prep.cjs   (cwd = repo root)
const sharp=require(process.cwd()+'/node_modules/sharp');const fs=require('fs');
const A='src/assets/fitty/',OUT='rive/fitty_rig/art/';const W=420,H=460;
const raw=async f=>(await sharp(A+f).ensureAlpha().raw().toBuffer());
const boxes={};
async function save(name,buf){ // crop to alpha bbox (+3px), record box
  let x0=W,y0=H,x1=0,y1=0;for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(buf[(y*W+x)*4+3]>8){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  x0=Math.max(0,x0-3);y0=Math.max(0,y0-3);x1=Math.min(W-1,x1+3);y1=Math.min(H-1,y1+3);
  const w=x1-x0+1,h=y1-y0+1;boxes[name]={x:x0,y:y0,w,h};
  await sharp(buf,{raw:{width:W,height:H,channels:4}}).extract({left:x0,top:y0,width:w,height:h}).webp({quality:90,alphaQuality:100,effort:6}).toFile(OUT+name+'.webp');
}
// push-pull style fill: grow colour+alpha into `hole` pixels from neighbours, alpha fading with distance
function growInto(buf,hole,iters,fade){
  const a=new Float32Array(W*H),c=new Float32Array(W*H*3);
  for(let i=0;i<W*H;i++){a[i]=buf[i*4+3]/255;c[i*3]=buf[i*4];c[i*3+1]=buf[i*4+1];c[i*3+2]=buf[i*4+2];}
  let filled=new Uint8Array(W*H);for(let i=0;i<W*H;i++)filled[i]=a[i]>0.35&&!hole[i]?1:0;
  for(let it=0;it<iters;it++){const nf=filled.slice();
    for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x;if(filled[i]||!hole[i])continue;
      let n=0,r=0,g=0,b=0,al=0;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const j=i+dy*W+dx;if(filled[j]){n++;r+=c[j*3];g+=c[j*3+1];b+=c[j*3+2];al+=a[j];}}
      if(n>=2){c[i*3]=r/n;c[i*3+1]=g/n;c[i*3+2]=b/n;a[i]=Math.max(a[i],al/n*fade);nf[i]=1;}}
    filled=nf;}
  for(let i=0;i<W*H;i++)if(hole[i]){buf[i*4]=c[i*3];buf[i*4+1]=c[i*3+1];buf[i*4+2]=c[i*3+2];buf[i*4+3]=Math.round(Math.min(1,a[i])*255);}
}
(async()=>{
  const cut=await raw('fitty-cutout-2x.webp');
  const L={};for(const n of ['head','torso','arm-left-upper','arm-left-forearm','arm-right-upper','arm-right-forearm','ribbons-left','ribbons-right','leg-left','leg-right','shards-a','shards-b'])L[n]=await raw('layer-'+n+'.webp');
  // ONE image per arm, spanning shoulder..fingertips: cutout colour, alpha = upper+forearm masks (no seam at the elbow)
  for(const s of ['left','right']){const u=L['arm-'+s+'-upper'],f=L['arm-'+s+'-forearm'];const o=Buffer.alloc(W*H*4);
    for(let i=0;i<W*H;i++){const al=Math.min(cut[i*4+3],u[i*4+3]+f[i*4+3]);o[i*4]=cut[i*4];o[i*4+1]=cut[i*4+1];o[i*4+2]=cut[i*4+2];o[i*4+3]=al;}
    await save('arm_'+s[0],o);
    // ribbons: the slice has a hole where the arm covered them; grow the ribbon paint into it so a bent arm reveals ribbon, not black
    const r=Buffer.from(L['ribbons-'+s]);const hole=new Uint8Array(W*H);
    for(let i=0;i<W*H;i++)hole[i]=(o[i*4+3]>40&&r[i*4+3]<200)?1:0;
    growInto(r,hole,14,0.93);await save('ribbons_'+s[0],r);}
  for(const [n,k] of [['head','head'],['torso','torso'],['leg_l','leg-left'],['leg_r','leg-right'],['shards_a','shards-a'],['shards_b','shards-b']])await save(n,Buffer.from(L[k]));
  fs.writeFileSync(process.argv[2]||'boxes.json',JSON.stringify(boxes,null,1));console.log(boxes);
})();
