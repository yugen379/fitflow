// key_parts.cjs: magenta-key the Gemini part renders, crop to content, scale, write art/acting/<name>.webp; prints size + bbox
const sharp = require(process.env.SHARP || 'sharp'); const fs = require('fs'); const path = require('path');
const SRC = 'art_src/gemini_2026-12-15', OUT = 'art/acting';
const scale = n => n.startsWith('head') ? 0.237 : n.startsWith('hand') ? 0.18 : n.startsWith('fore') ? 0.2 : 0.3;
(async () => { for (const f of fs.readdirSync(SRC).filter(f => f.endsWith('.png'))) {
  const n = f.replace('.png',''); const { data, info } = await sharp(path.join(SRC,f)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info; let x0=W,y0=H,x1=0,y1=0;
  for (let i=0;i<W*H;i++){ const p=i*4, r=data[p], g=data[p+1], b=data[p+2]; const k=Math.min(r,b)-g;
    let a = k<=50?1:k>=150?0:1-(k-50)/100; if (a<1){ const s=Math.max(0,k)*(1-a); data[p]=Math.max(0,r-s); data[p+2]=Math.max(0,b-s);
      if (a>0) { data[p]=Math.min(data[p], g+40); data[p+2]=Math.min(data[p+2], g+40); } }
    data[p+3]=Math.round(a*255); if (a>0.05){ const x=i%W, y=(i/W)|0; if(x<x0)x0=x; if(x>x1)x1=x; if(y<y0)y0=y; if(y>y1)y1=y; } }
  const pad=6; x0=Math.max(0,x0-pad); y0=Math.max(0,y0-pad); x1=Math.min(W-1,x1+pad); y1=Math.min(H-1,y1+pad);
  const s=scale(n), w=Math.round((x1-x0+1)*s), h=Math.round((y1-y0+1)*s);
  await sharp(data,{raw:{width:W,height:H,channels:4}}).extract({left:x0,top:y0,width:x1-x0+1,height:y1-y0+1}).resize(w,h).webp({quality:92,alphaQuality:100}).toFile(path.join(OUT,n+'.webp'));
  console.log(n, w+'x'+h, 'crop', x0,y0,x1,y1); } })();
